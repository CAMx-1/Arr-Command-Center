// Stale-while-revalidate cache. `cachedGet` returns cached data immediately
// (even if stale) and refreshes in the background when older than `ttl`. A single
// ticker also refreshes registered entries behind the scenes, so long-lived data
// (e.g. the Sonarr/Radarr libraries) stays warm without blocking the UI.
import { pageHidden } from './visibility.js';

const store = new Map();     // key -> { data, at, etag }
const inflight = new Map();  // key -> Promise
const jobs = new Map();      // key -> { fetcher, ttl }
// Keys dropped with invalidate() since they were last fetched. Their saved
// copy is out of date and is being deleted, so it's never read back: a read
// right after an add or delete could otherwise get the copy from before it.
// A request already on its way when a key is dropped may answer from before
// the change too: its callers still get that answer, but it isn't kept.
const dropped = new Set();
const drops = new Map(); // key -> times dropped

// ---- Persistent layer (survives relaunches) ----
// Large, slow-changing lists (Sonarr/Radarr libraries, profiles, root folders,
// Seerr server options) are also written to IndexedDB, scoped per server +
// signed-in user. A cold launch serves them instantly and refreshes in the
// background; `acc:cache-fresh` fires when the refreshed data differs, so the
// current view can repaint.
const PERSIST_RE = /^(arr:[^:]+:(series|movie|series-grid|movie-grid|qualityprofile|rootfolder)|seerr:service:.+|bazarr:[^:]+:profiles)$/;
const PERSIST_MAX_AGE = 7 * 86400000;
let persist = null;          // { get(id), set(id, rec), del(id), clear() }
let scope = '';

export function shouldPersist(key) { return PERSIST_RE.test(key); }
export function configurePersistence({ backend = null, scope: sc = '' } = {}) { persist = backend; scope = sc; }
const pid = (key) => `${scope}|${key}`;
const emit = (name, detail) => { try { globalThis.dispatchEvent?.(new CustomEvent(name, { detail })); } catch { /* non-DOM */ } };

// A saved copy also notes when the server last said it was still current
// (a small record beside it), so an unchanged library isn't written again.
const checkedId = (key) => `${pid(key)}#checked`;
async function readPersisted(key) {
  if (!persist || !shouldPersist(key)) return null;
  try {
    const [rec, checked] = await Promise.all([persist.get(pid(key)), Promise.resolve(persist.get(checkedId(key))).catch(() => null)]);
    if (!rec || !Number.isFinite(rec.at)) return null;
    const at = checked && rec.etag && checked.etag === rec.etag && Number.isFinite(checked.at) ? Math.max(rec.at, checked.at) : rec.at;
    if (Date.now() - at > PERSIST_MAX_AGE) return null;
    return { ...rec, at };
  } catch { return null; }
}
function writePersisted(key, data, at, etag = null) {
  if (!persist || !shouldPersist(key) || data == null) return;
  Promise.resolve().then(() => persist.set(pid(key), { data, at, etag })).catch(() => {});
}
function writeChecked(key, at, etag) {
  if (!persist || !shouldPersist(key) || !etag) return;
  Promise.resolve().then(() => persist.set(checkedId(key), { at, etag })).catch(() => {});
}

// A fetcher may answer versioned(data, etag): it's then passed { etag } next
// time, and can answer notModified() when its source says that version is
// still current (lib/arrLibrary.js). Nothing is downloaded or compared then.
// `refreshing`: the source is reading its own copy again, so check once more
// in a few seconds.
const VERSIONED = Symbol('versioned');
export const versioned = (data, etag, { refreshing = false } = {}) => ({ [VERSIONED]: true, data, etag: etag || null, refreshing });
export const notModified = ({ refreshing = false } = {}) => ({ [VERSIONED]: true, notModified: true, refreshing });
const RECHECK_MS = 8000;
const rechecks = new Map(); // key -> checks in a row asked for by "refreshing"
function recheck(key, refreshing) {
  if (!refreshing) { rechecks.delete(key); return; }
  const n = (rechecks.get(key) || 0) + 1;
  if (n > 3) { rechecks.delete(key); return; }
  rechecks.set(key, n);
  const t = setTimeout(() => { if (!inflight.has(key)) run(key, { announce: true }).catch(() => {}); }, RECHECK_MS);
  t?.unref?.();
}

// `announce`: tell the page when the answer differs (data restored from disk
// always does), so the screen showing it can repaint.
function run(key, { announce = false } = {}) {
  const job = jobs.get(key);
  if (!job || inflight.has(key)) return inflight.get(key);
  const before = store.get(key);
  const gen = drops.get(key) || 0;
  const p = Promise.resolve().then(() => job.fetcher({ etag: (before && before.etag) || null }))
    .then((result) => {
      const at = Date.now();
      if (inflight.get(key) === p) inflight.delete(key);
      const v = result && result[VERSIONED];
      if ((drops.get(key) || 0) !== gen) return v ? (result.notModified ? before && before.data : result.data) : result;
      const prev = store.get(key);
      dropped.delete(key);
      const tell = (prev && prev.fromDisk) || announce;
      if (v && result.notModified && prev) {
        store.set(key, { data: prev.data, at, etag: prev.etag });
        writeChecked(key, at, prev.etag);
        if (tell) emit('acc:cache-fresh', { key, changed: false });
        recheck(key, result.refreshing);
        return prev.data;
      }
      if (v && result.notModified) throw new Error('Nothing saved to compare with');
      const data = v ? result.data : result;
      const etag = v ? result.etag : null;
      const same = !!(etag && prev && prev.etag === etag); // the same version again
      store.set(key, { data, at, etag });
      if (same) writeChecked(key, at, etag); else writePersisted(key, data, at, etag);
      if (tell) {
        let changed = !same;
        if (!same && prev && !(etag && prev.etag)) { try { changed = JSON.stringify(prev.data) !== JSON.stringify(data); } catch { /* assume changed */ } }
        emit('acc:cache-fresh', { key, changed });
      }
      if (v) recheck(key, result.refreshing);
      return data;
    })
    .catch((err) => { if (inflight.get(key) === p) inflight.delete(key); emit('acc:cache-fresh', { key, changed: false, error: true }); throw err; });
  inflight.set(key, p);
  return p;
}

export async function cachedGet(key, fetcher, ttl = 300000) {
  jobs.set(key, { fetcher, ttl }); // (re)register for background refresh
  let entry = store.get(key);
  if (!entry && !inflight.has(key) && !dropped.has(key)) {
    const rec = await readPersisted(key);
    if (rec && !store.has(key)) {
      entry = { data: rec.data, at: rec.at, etag: rec.etag || null, fromDisk: true };
      store.set(key, entry);
      emit('acc:cache-stale', { key, at: rec.at });
      run(key).catch(() => {}); // always revalidate data restored from disk
      return entry.data;
    }
    entry = store.get(key);
  }
  if (entry) {
    if (Date.now() - entry.at > ttl && !inflight.has(key)) run(key).catch(() => {}); // refresh in background
    return entry.data; // serve cached immediately (stale-while-revalidate)
  }
  return run(key); // cold: fetch and cache
}

// True while any data restored from disk is still being revalidated.
export function revalidating() {
  for (const [key, e] of store) if (e.fromDisk && inflight.has(key)) return true;
  return false;
}

export async function clearPersistedCache() {
  store.clear();
  try { await persist?.clear(); } catch { /* ignore */ }
}

// IndexedDB backend (one object store, keys are scope|cacheKey).
export function indexedDbBackend(name = 'acc-cache') {
  if (typeof indexedDB === 'undefined') return null;
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  }));
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('kv', mode);
      const r = fn(t.objectStore('kv'));
      t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    get: (id) => tx('readonly', (os) => os.get(id)),
    set: (id, rec) => tx('readwrite', (os) => os.put(rec, id)),
    del: (id) => tx('readwrite', (os) => os.delete(id)),
    clear: () => tx('readwrite', (os) => os.clear()),
  };
}

// Fetch and cache an endpoint that must return a JSON array. A 2xx response
// with an empty/malformed body can parse as null; never retain that value or a
// Retry action will keep replaying the same poisoned cache entry.
export async function cachedList(key, fetcher, ttl = 300000, label = 'Service') {
  const data = await cachedGet(key, fetcher, ttl);
  if (Array.isArray(data)) return data;
  invalidate(key);
  throw new TypeError(`${label} returned an invalid list response`);
}

export function invalidate(key) {
  store.delete(key);
  inflight.delete(key);
  dropped.add(key);
  drops.set(key, (drops.get(key) || 0) + 1);
  if (persist && shouldPersist(key)) Promise.resolve().then(() => Promise.all([persist.del(pid(key)), persist.del(checkedId(key))])).catch(() => {});
}

// Persistent stale-while-revalidate cache for dashboard data that should survive
// reloads. Values are scoped by the caller (for example, by authenticated user)
// and stored as versioned envelopes so the format can evolve safely.
const persistentInflight = new Map();
const PERSISTENT_CACHE_VERSION = 1;

function persistentStorage(storage) { return storage || globalThis.localStorage; }

export function readPersistentCache(key, { storage, maxAge = Infinity, now = Date.now() } = {}) {
  try {
    const target = persistentStorage(storage);
    const parsed = JSON.parse(target?.getItem(key) || 'null');
    if (!parsed || parsed.v !== PERSISTENT_CACHE_VERSION || !Number.isFinite(parsed.at)) return null;
    if (now - parsed.at > maxAge) { target?.removeItem(key); return null; }
    return { data: parsed.data, at: parsed.at };
  } catch { return null; }
}

export function writePersistentCache(key, data, { storage, now = Date.now() } = {}) {
  try {
    persistentStorage(storage)?.setItem(key, JSON.stringify({ v: PERSISTENT_CACHE_VERSION, at: now, data }));
    return true;
  } catch { return false; }
}

function refreshPersistent(key, fetcher, { storage, now, validate } = {}) {
  if (persistentInflight.has(key)) return persistentInflight.get(key);
  const request = Promise.resolve().then(fetcher).then((data) => {
    if (validate && !validate(data)) throw new TypeError('Invalid cache response');
    writePersistentCache(key, data, { storage, now: now() });
    return data;
  }).finally(() => persistentInflight.delete(key));
  persistentInflight.set(key, request);
  return request;
}

// Returns cached data immediately when available. Once `ttl` elapses, `refresh`
// contains a background request that callers may use to patch the live UI. On a
// cold cache (or force=true), this waits for the fetch and returns fresh data.
export async function persistentSWR(key, fetcher, {
  ttl = 60000,
  maxAge = 86400000,
  storage,
  now = Date.now,
  validate,
  force = false,
} = {}) {
  let cached = readPersistentCache(key, { storage, maxAge, now: now() });
  if (cached && validate && !validate(cached.data)) {
    invalidatePersistentCache(key, { storage });
    cached = null;
  }
  if (cached && !force) {
    const refresh = now() - cached.at >= ttl
      ? refreshPersistent(key, fetcher, { storage, now, validate })
      : null;
    return { data: cached.data, cached: true, refresh };
  }
  const data = await refreshPersistent(key, fetcher, { storage, now, validate });
  return { data, cached: false, refresh: null };
}

export function invalidatePersistentCache(key, { storage } = {}) {
  try { persistentStorage(storage)?.removeItem(key); } catch { /* unavailable */ }
}
// Background ticker: refresh any stale registered entry behind the scenes
// (~every ttl) even if the user doesn't revisit the page. Not while the page
// is hidden: the next tick after it's shown again catches up.
if (typeof window !== 'undefined') {
  setInterval(() => {
    if (pageHidden()) return;
    const now = Date.now();
    for (const [key, { ttl }] of jobs) {
      const e = store.get(key);
      if (e && now - e.at >= ttl && !inflight.has(key)) run(key).catch(() => {});
    }
  }, 60000);
}

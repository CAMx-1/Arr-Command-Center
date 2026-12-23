// Every series, movie, artist and author in Sonarr, Radarr, Whisparr, Lidarr
// and Readarr (Chaptarr), kept in memory. Pages get the list at once instead
// of waiting for the app to build it (Sonarr can take seconds), and a page
// that already has the current copy gets "304 Not Modified" instead of the
// list (Radarr sends about 6 KB per movie).
//
// It stays current from what the apps report: their webhooks (an import,
// rename, add or delete reads again, or drops, just that item) and changes
// made through ArrCC's proxy. Edits made in an app's own pages send no event,
// and some fields move with time (next airing, availability), so the whole
// list is read again every 30 minutes while ArrCC is in use, or every 5
// minutes for an app whose webhook isn't set up. After an hour without use it
// isn't read again until someone asks (events still apply); that request gets
// the copy at once and starts a re-read, and says so.
//
// Each item is kept as its JSON text, so memory is about the size of the
// lists. The version (ETag) is a hash of the items, so it's the same after a
// restart when nothing changed. Like everything the proxy passes on, the text
// is scrubbed of the app's own credentials in case the app echoes them.
import { createHash } from 'node:crypto';
import { secretsFor, redactString } from './redact.js';

const KINDS = {
  sonarr: { path: 'api/v3/series', ref: 'series' },
  whisparr: { path: 'api/v3/series', ref: 'series' },
  radarr: { path: 'api/v3/movie', ref: 'movie' },
  lidarr: { path: 'api/v1/artist', ref: 'artist' },
  readarr: { path: 'api/v1/author', ref: 'author' },
};

export const storedListPath = (type) => (KINDS[type] ? KINDS[type].path : null);

// What a webhook says changed: the item to read again, or `full` when it
// names none. Only the item's id is taken from the body. The item itself is
// read from the app, deletes too (the app then says it's gone), so nothing
// in the body is taken on trust.
const NO_CHANGE = /^(test|grab|health|healthrestored|applicationupdate|manualinteractionrequired)$/i;
export function libraryEvent(type, body) {
  const kind = KINDS[type];
  const b = body && typeof body === 'object' ? body : null;
  const name = b && typeof b.eventType === 'string' ? b.eventType.trim() : '';
  if (!kind || !name || NO_CHANGE.test(name)) return null;
  const id = Number(b[kind.ref] && b[kind.ref].id);
  return Number.isSafeInteger(id) && id > 0 ? { refresh: [id] } : { full: true };
}

// What a change made through ArrCC's proxy does to the copy. `wait`: the next
// read waits for it, so a page that just added or deleted something sees it.
const SIDE = /^(episode|episodefile|seasonpass|moviefile|album|track|trackfile|book|bookfile|edition|manualimport)(\/|$)/;
export function writeEffect(type, method, subPath) {
  const kind = KINDS[type];
  const m = String(method || 'GET').toUpperCase();
  if (!kind || m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  const rest = String(subPath || '').replace(/^\/+/, '').split('?')[0].toLowerCase().replace(/^api\/v\d+\//, '');
  const own = new RegExp(`^${kind.ref}(?:/(\\d+))?(/.*)?$`).exec(rest);
  if (own) {
    const id = own[1] ? Number(own[1]) : 0;
    if (id && !own[2]) return m === 'DELETE' ? { remove: [id], wait: true } : { refresh: [id], wait: true };
    return { full: true, wait: true }; // an add, the bulk editor, an import
  }
  // Adding a book or an album can add its author or artist.
  if (m === 'POST' && ((type === 'readarr' && /^book(\/|$)/.test(rest)) || (type === 'lidarr' && /^album(\/|$)/.test(rest)))) return { full: true, wait: true };
  // Files, episodes and monitoring change the counts and flags on each item.
  return SIDE.test(rest) ? { full: true, wait: false } : null;
}

// If-None-Match against our ETag (a list of tags, weak or strong, or *).
export function etagMatches(header, etag) {
  if (!header || !etag) return false;
  const bare = (t) => t.trim().replace(/^W\//i, '');
  return String(header).split(',').some((t) => t.trim() === '*' || bare(t) === bare(etag));
}

const hash = (text) => createHash('sha1').update(text).digest('hex').slice(0, 16);
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });

export function createLibraryStore({
  services = () => [],       // () => [[key, svc], …]
  get,                       // (svc, path, { timeout }) => parsed JSON (proxy.js serviceGet)
  hasWebhook = () => false,  // (key) => the app has called our webhook
  now = () => Date.now(),
  everyMs = 30 * 60000,      // full re-read while in use, webhook set up
  withoutHookMs = 5 * 60000, // … webhook not set up
  idleMs = 60 * 60000,       // "in use": a read in the last hour
  debounceMs = 1000,         // a season pack's imports become one read per item
  waitMs = 20000,            // longest a read waits for a change made through ArrCC
  tickMs = 60000,
  log = () => {},
} = {}) {
  const libs = new Map();
  let ticker = null;

  const supported = (svc) => !!(svc && KINDS[svc.type] && svc.enabled !== false && svc.baseUrl);
  const svcOf = (key) => { const hit = services().find(([k]) => k === key); return hit && supported(hit[1]) ? { ...hit[1], key } : null; };

  function lib(key) {
    let l = libs.get(key);
    if (!l) {
      l = { key, items: new Map(), hashes: new Map(), order: null, version: null, loaded: false, readAt: 0, usedAt: 0, failures: 0, retryAt: 0, chain: Promise.resolve(), full: null, running: null, pending: new Map(), timer: null, urgent: new Set() };
      libs.set(key, l);
    }
    return l;
  }

  // One change at a time per app, in the order they were asked for.
  function enqueue(l, fn) {
    const p = l.chain.then(fn);
    l.chain = p.catch(() => {});
    return p;
  }

  function order(l) {
    if (!l.order) l.order = [...l.items.keys()].sort((a, b) => a - b);
    return l.order;
  }
  function stamp(l) {
    const h = createHash('sha1');
    for (const id of order(l)) h.update(`${id}:${l.hashes.get(id)}\n`);
    const before = l.version;
    l.version = `"lib-${h.digest('hex').slice(0, 20)}"`;
    return before !== l.version;
  }
  function put(l, item, secrets = []) {
    const id = Number(item && item.id);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    const text = redactString(JSON.stringify(item), secrets);
    if (!l.items.has(id)) l.order = null;
    l.items.set(id, text);
    l.hashes.set(id, hash(text));
    return true;
  }
  function drop(l, id) {
    if (!l.items.delete(id)) return false;
    l.hashes.delete(id);
    l.order = null;
    return true;
  }

  // Read the whole list again. A read asked for while another is under way
  // runs after it, so it sees everything changed before it was asked for.
  function readAll(l) {
    if (l.full) return l.full;
    const p = enqueue(l, async () => {
      if (l.full === p) l.full = null; // from here on, a new request queues another read
      l.running = p;
      try {
        const svc = svcOf(l.key);
        if (!svc) throw new Error('Not a library app');
        const list = await get(svc, KINDS[svc.type].path, { timeout: 60000 });
        if (!Array.isArray(list)) throw new Error('The app didn’t send a list');
        const into = { items: new Map(), hashes: new Map(), order: null };
        const secrets = secretsFor(svc);
        for (const item of list) put(into, item, secrets);
        l.items = into.items; l.hashes = into.hashes; l.order = null;
        const changed = stamp(l) || !l.loaded;
        l.loaded = true; l.readAt = now(); l.failures = 0; l.retryAt = 0;
        if (changed) log(`[library] ${l.key}: ${l.items.size} items`);
        return changed;
      } catch (e) {
        l.failures += 1;
        l.retryAt = now() + Math.min(15 * 60000, 30000 * 2 ** (l.failures - 1));
        throw e;
      } finally {
        if (l.running === p) l.running = null;
      }
    });
    l.full = p;
    return p;
  }
  const reading = (l) => !!(l.full || l.running);

  // Apply the items waiting to be read again or dropped. Runs after any read
  // of the whole list that was asked for first.
  function flush(l) {
    clearTimeout(l.timer); l.timer = null;
    return enqueue(l, async () => {
      const batch = [...l.pending]; l.pending.clear();
      const svc = svcOf(l.key);
      if (!batch.length || !l.loaded || !svc) return false; // not read yet: the next full read has it
      const secrets = secretsFor(svc);
      for (const [id, action] of batch) {
        if (action === 'remove') { drop(l, id); continue; }
        try {
          put(l, await get(svc, `${KINDS[svc.type].path}/${id}`, { timeout: 15000 }), secrets);
        } catch (e) {
          if (e && e.status === 404) drop(l, id);
          else readAll(l).catch(() => {}); // couldn't read it: read everything instead
        }
      }
      return stamp(l);
    });
  }
  function queueItems(l, { refresh = [], remove = [] }, soon) {
    for (const id of refresh) l.pending.set(id, 'refresh');
    for (const id of remove) l.pending.set(id, 'remove');
    if (soon) return flush(l);
    if (!l.timer) { l.timer = setTimeout(() => { flush(l).catch(() => {}); }, debounceMs); if (l.timer.unref) l.timer.unref(); }
    return null;
  }
  function track(l, p) {
    l.urgent.add(p);
    p.then(() => l.urgent.delete(p), () => l.urgent.delete(p));
  }

  const interval = (key) => (hasWebhook(key) ? everyMs : withoutHookMs);
  const stale = (l) => now() - l.readAt >= interval(l.key);

  // The copy for a page, or null when there isn't one (the proxy then asks
  // the app as before): { etag, count, readAt, refreshing } plus `body` (the
  // list's JSON), or `notModified` when `ifNoneMatch` names this version.
  async function read(key, { ifNoneMatch = null, body = true } = {}) {
    const svc = svcOf(key);
    if (!svc) return null;
    const l = lib(key);
    l.usedAt = now();
    if (!l.loaded) {
      if (!reading(l) && now() < l.retryAt) return null; // failed a moment ago: ask the app directly
      try { await (l.running || readAll(l)); } catch { return null; }
    }
    if (l.urgent.size) await Promise.race([Promise.allSettled([...l.urgent]), sleep(waitMs)]);
    let refreshing = reading(l);
    if (!refreshing && stale(l) && now() >= l.retryAt) { readAll(l).catch(() => {}); refreshing = true; }
    // Version and body together, with nothing in between that could change them.
    const copy = { etag: l.version, count: l.items.size, readAt: l.readAt, refreshing };
    if (etagMatches(ifNoneMatch, copy.etag)) return { ...copy, notModified: true };
    return body ? { ...copy, body: `[${order(l).map((id) => l.items.get(id)).join(',')}]` } : copy;
  }

  async function count(key) {
    const copy = await read(key, { body: false });
    return copy ? { count: copy.count, at: copy.readAt } : null;
  }

  // A webhook from the app (already checked by webhooks.js).
  function event(key, type, body) {
    const change = libraryEvent(type, body);
    const l = libs.get(key);
    if (!change || !l || (!l.loaded && !reading(l))) return change; // not read yet: the first read has it
    if (change.full) readAll(l).catch(() => {});
    else queueItems(l, change, false);
    return change;
  }

  // A change made through ArrCC's proxy (the app accepted it).
  function wrote(key, type, method, subPath) {
    const effect = writeEffect(type, method, subPath);
    const l = libs.get(key);
    if (!effect || !l || (!l.loaded && !reading(l))) return effect;
    const p = effect.full ? readAll(l) : queueItems(l, effect, true);
    if (effect.wait && p) track(l, p.catch(() => {}));
    return effect;
  }

  // The service was changed or removed in Settings: start again.
  function forget(key) {
    const l = libs.get(key);
    if (l) clearTimeout(l.timer);
    libs.delete(key);
  }

  // Background reads: the first one for every library app, then a re-read of
  // each one in use whose copy is due.
  function tick() {
    const t = now();
    const keys = new Set();
    for (const [key, svc] of services()) {
      if (!supported(svc)) continue;
      keys.add(key);
      const l = lib(key);
      if (reading(l) || t < l.retryAt) continue;
      if (!l.loaded || (t - l.usedAt < idleMs && stale(l))) readAll(l).catch((e) => log(`[library] ${key}: ${e.message}`));
    }
    for (const key of [...libs.keys()]) if (!keys.has(key)) forget(key);
  }

  function start({ firstMs = 1000 } = {}) {
    if (ticker) return;
    const first = setTimeout(tick, firstMs); if (first.unref) first.unref();
    ticker = setInterval(tick, tickMs); if (ticker.unref) ticker.unref();
  }
  function stop() { clearInterval(ticker); ticker = null; for (const l of libs.values()) clearTimeout(l.timer); }

  function stats() {
    return [...libs.values()].filter((l) => l.loaded).map((l) => {
      let jsonChars = 0;
      for (const text of l.items.values()) jsonChars += text.length;
      return { key: l.key, items: l.items.size, jsonChars, version: l.version, readAt: l.readAt || null, usedAt: l.usedAt || null, webhook: hasWebhook(l.key) };
    });
  }

  return { read, count, event, wrote, forget, tick, start, stop, stats, supports: (type) => !!KINDS[type] };
}

// The proxy's GET of a whole list (no query), answered from memory. Returns
// false when it can't, and the proxy forwards the request to the app as before.
export async function serveStoredList(store, req, res, key, svc, subPath) {
  const kind = svc && KINDS[svc.type];
  if (!kind || req.method !== 'GET' || (req.originalUrl || '').includes('?')) return false;
  if (String(subPath || '').replace(/^\/+|\/+$/g, '').toLowerCase() !== kind.path) return false;
  let copy;
  try { copy = await store.read(key, { ifNoneMatch: req.headers['if-none-match'] || null }); } catch { return false; }
  if (!copy) return false;
  res.set({ ETag: copy.etag, 'Cache-Control': 'private, no-store', 'X-ACC-Library': copy.refreshing ? 'memory; refreshing' : 'memory' });
  if (copy.notModified) { res.status(304).end(); return true; }
  res.status(200).type('application/json').send(copy.body);
  return true;
}

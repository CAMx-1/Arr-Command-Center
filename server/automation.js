// Automation: Queue Cleaner + scheduled Hunting across all *arr instances.
//
// - Queue Cleaner: flags stalled/errored downloads, applies a strike each run,
//   and removes items once they reach the strike threshold (optionally from the
//   download client + blocklist). Dry-run previews without changing anything.
// - Hunting: periodically triggers a search for a batch of wanted/missing (and
//   optionally cutoff-unmet) items on each instance.
//
// Runs server-side (via a tick from index.js) so it works even when no browser
// is open. Config + strike state + last-run summaries persist in data/store.json.
import * as store from './store.js';
import { serviceGet, serviceRequest } from './proxy.js';

const CFG_NS = 'automation';
const STRIKES_NS = 'automationStrikes';
const RUN_NS = 'automationRuns';

const ARR_TYPES = ['sonarr', 'radarr', 'lidarr', 'readarr', 'bindery'];
const apiBase = (type) => (type === 'lidarr' || type === 'readarr' || type === 'bindery') ? 'api/v1' : 'api/v3';

const DEFAULT_CONFIG = {
  queueCleaner: { enabled: false, dryRun: true, maxStrikes: 3, removeFromClient: true, blocklist: false, intervalMinutes: 15 },
  hunting: { enabled: false, mode: 'missing', batchSize: 5, intervalMinutes: 360 },
};

const log = []; // recent run summaries (in-memory ring)
function pushLog(entry) { log.unshift(entry); if (log.length > 50) log.pop(); }

export function getConfig() {
  const saved = store.get(CFG_NS, null) || {};
  return {
    queueCleaner: { ...DEFAULT_CONFIG.queueCleaner, ...(saved.queueCleaner || {}) },
    hunting: { ...DEFAULT_CONFIG.hunting, ...(saved.hunting || {}) },
  };
}
// The saved settings with `partial` on top, with every field checked.
export function normalizeConfig(partial, cur = DEFAULT_CONFIG) {
  const next = {
    queueCleaner: { ...cur.queueCleaner, ...((partial && partial.queueCleaner) || {}) },
    hunting: { ...cur.hunting, ...((partial && partial.hunting) || {}) },
  };
  // Coerce numeric/boolean fields defensively.
  next.queueCleaner.maxStrikes = Math.max(1, Math.min(20, Number(next.queueCleaner.maxStrikes) || 3));
  next.queueCleaner.intervalMinutes = Math.max(1, Number(next.queueCleaner.intervalMinutes) || 15);
  next.queueCleaner.enabled = !!next.queueCleaner.enabled;
  next.queueCleaner.dryRun = !!next.queueCleaner.dryRun;
  next.queueCleaner.removeFromClient = !!next.queueCleaner.removeFromClient;
  next.queueCleaner.blocklist = !!next.queueCleaner.blocklist;
  next.hunting.batchSize = Math.max(1, Math.min(50, Number(next.hunting.batchSize) || 5));
  next.hunting.intervalMinutes = Math.max(5, Number(next.hunting.intervalMinutes) || 360);
  next.hunting.enabled = !!next.hunting.enabled;
  next.hunting.mode = ['missing', 'cutoff', 'both'].includes(next.hunting.mode) ? next.hunting.mode : 'missing';
  return next;
}
export function setConfig(partial) {
  const next = normalizeConfig(partial, getConfig());
  store.set(CFG_NS, next);
  return next;
}

function arrInstances(cfg) {
  return Object.entries(cfg.services || {})
    .filter(([, s]) => s.enabled !== false && s.baseUrl && ARR_TYPES.includes(s.type))
    .map(([key, s]) => ({ ...s, key }));
}

// Heuristics for a "problem" download worth cleaning.
// Finished items are never problems: Sonarr/Radarr keep imported torrents in
// the queue while they seed (state "imported", often status "warning"), and
// "ignored" ones were dismissed by the user.
const DONE_STATES = new Set(['imported', 'ignored']);
export function stallReason(item) {
  const state = String(item.trackedDownloadState || '').toLowerCase();
  if (DONE_STATES.has(state)) return null;
  const msgs = [(item.errorMessage || '')]
    .concat((item.statusMessages || []).flatMap((m) => [m.title || '', ...((m.messages) || [])]))
    .join(' ');
  const status = String(item.status || '').toLowerCase();
  const tds = String(item.trackedDownloadStatus || '').toLowerCase();
  if (/stalled|no connections|no files found|not found|failed|error/i.test(msgs)) return msgs.trim().slice(0, 140);
  if (status === 'warning' || status === 'stalled' || status === 'failed') return `status: ${item.status}`;
  // A warning on a completed item that's only waiting to import (or seeding
  // after import) isn't a stall; importBlocked is handled by the arr itself.
  if (tds === 'error') return `tracked status: ${item.trackedDownloadStatus}`;
  if (tds === 'warning' && state === 'downloading') return `tracked status: ${item.trackedDownloadStatus}`;
  return null;
}

// ---- Queue Cleaner --------------------------------------------------------
export async function runQueueCleanerOnce(cfg, opts = {}) {
  const c = getConfig().queueCleaner;
  const dryRun = opts.dryRun != null ? !!opts.dryRun : c.dryRun;
  const strikes = { ...(store.get(STRIKES_NS, {}) || {}) };
  const result = { at: Date.now(), type: 'queueCleaner', dryRun, instances: 0, checked: 0, flagged: 0, removed: 0, items: [] };
  const liveKeys = new Set();

  for (const svc of arrInstances(cfg)) {
    const base = apiBase(svc.type);
    let data;
    try {
      const queuePath = svc.type === 'bindery'
        ? `${base}/queue`
        : `${base}/queue?page=1&pageSize=100&includeUnknownSeriesItems=true&includeUnknownMovieItems=true`;
      data = await serviceGet(svc, queuePath);
    }
    catch (e) { result.items.push({ svc: svc.label, error: e.message }); continue; }
    const records = Array.isArray(data) ? data : (data.records || data.items || []);
    result.instances += 1;
    for (const rec of records) {
      result.checked += 1;
      const key = `${svc.key}:${rec.downloadId || rec.id}`;
      liveKeys.add(key);
      const reason = stallReason(rec);
      if (!reason) { delete strikes[key]; continue; }
      const n = (strikes[key] || 0) + 1;
      strikes[key] = n;
      result.flagged += 1;
      const item = { svc: svc.label, title: rec.title || `#${rec.id}`, strikes: n, max: c.maxStrikes, reason };
      if (n >= c.maxStrikes) {
        if (dryRun) { item.action = 'would remove'; }
        else {
          try {
            const removePath = svc.type === 'bindery'
              ? `${base}/queue/${rec.id}?removeFromClient=${c.removeFromClient}&deleteFiles=false`
              : `${base}/queue/${rec.id}?removeFromClient=${c.removeFromClient}&blocklist=${c.blocklist}`;
            await serviceRequest(svc, removePath, { method: 'DELETE' });
            item.action = 'removed'; result.removed += 1; delete strikes[key];
          } catch (e) { item.action = 'error'; item.error = e.message; }
        }
      } else { item.action = dryRun ? 'would strike' : 'struck'; }
      result.items.push(item);
    }
  }
  // Forget strikes for items no longer in any queue.
  for (const k of Object.keys(strikes)) if (!liveKeys.has(k)) delete strikes[k];
  if (!dryRun) { store.set(STRIKES_NS, strikes); recordRun('queueCleaner', result); }
  pushLog(result);
  return result;
}

// ---- Hunting --------------------------------------------------------------
// Each run continues through each instance's Wanted lists where the last run
// stopped (a cursor per instance and list, kept in the store) and starts over
// at the end, so the whole backlog gets searched in turn. Reading page 1
// every run searched the same items over and over and never reached the
// rest. Items the app searched in the last day (lastSearchTime) and ones that
// aren't out yet are skipped. In "both" mode the batch is shared between
// Missing and Cutoff unmet, and either list takes what the other can't use.
const CURSOR_NS = 'automationHuntCursor';
const HUNT_PAGE = 50; // records read per page, whatever the batch size
const MAX_PAGES = 3; // pages read per list per run, at most
const RECENT_MS = 24 * 3600000;

function huntCommand(type, ids) {
  switch (type) {
    case 'sonarr': return { name: 'EpisodeSearch', episodeIds: ids };
    case 'radarr': return { name: 'MoviesSearch', movieIds: ids };
    case 'lidarr': return { name: 'AlbumSearch', albumIds: ids };
    case 'readarr': return { name: 'BookSearch', bookIds: ids };
    default: return { name: 'MissingSearch' };
  }
}

/** Whether a Wanted record is worth searching now. */
export function huntable(type, r, now = Date.now()) {
  if (!r || r.id == null) return false;
  if (r.lastSearchTime && now - Date.parse(r.lastSearchTime) < RECENT_MS) return false;
  if (type === 'radarr' && r.isAvailable === false) return false;
  const out = type === 'sonarr' ? r.airDateUtc : r.releaseDate;
  if (out && Date.parse(out) > now) return false;
  return true;
}

/**
 * Up to `need` ids from one Wanted list, starting at `cursor.offset`.
 * `read(page)` returns the app's page ({ records, totalRecords }).
 * Returns { ids, skipped, offset } with the offset for the next run.
 */
export async function pickWanted(read, { type, need, offset = 0, taken = new Set(), now = Date.now() }) {
  const ids = []; let skipped = 0; let pos = Math.max(0, Math.floor(Number(offset) || 0)); let wrapped = false;
  for (let reads = 0; ids.length < need && reads < MAX_PAGES; reads++) {
    const pageStart = Math.floor(pos / HUNT_PAGE) * HUNT_PAGE;
    const data = await read(pageStart / HUNT_PAGE + 1);
    const recs = (data && (data.records || data.items)) || [];
    const total = Number(data && (data.totalRecords ?? data.total)) || 0;
    if (!recs.length && pageStart === 0) { pos = 0; break; } // nothing wanted
    for (let i = pos - pageStart; i < recs.length && ids.length < need; i++) {
      pos += 1;
      const r = recs[i];
      if (r && taken.has(r.id)) continue;
      if (!huntable(type, r, now)) { skipped += 1; continue; }
      ids.push(r.id); taken.add(r.id);
    }
    // At the end (or past it, when the list shrank): start over, once a run.
    const end = total ? pos >= total : pos - pageStart >= recs.length && recs.length < HUNT_PAGE;
    if (end) { pos = 0; if (wrapped) break; wrapped = true; }
  }
  return { ids, skipped, offset: pos };
}

export async function runHuntOnce(cfg, opts = {}) {
  const c = getConfig().hunting;
  const mode = opts.mode || c.mode;
  const batch = opts.batchSize || c.batchSize;
  const result = { at: Date.now(), type: 'hunting', mode, instances: 0, searched: 0, items: [] };
  const cursors = { ...(store.get(CURSOR_NS, {}) || {}) };

  for (const svc of arrInstances(cfg)) {
    const base = apiBase(svc.type);
    const lists = (mode === 'both' ? ['missing', 'cutoff'] : [mode]).filter((w) => !(svc.type === 'bindery' && w === 'cutoff'));
    const read = (which) => (page) => serviceGet(svc, `${base}/wanted/${which}?${svc.type === 'bindery' ? `limit=${HUNT_PAGE}&offset=${(page - 1) * HUNT_PAGE}` : `page=${page}&pageSize=${HUNT_PAGE}&monitored=true`}`);
    const taken = new Set(); const ids = []; const errors = []; let skipped = 0;
    const take = async (which, need) => {
      if (need <= 0) return;
      const key = `${svc.key}:${which}`;
      try {
        const got = await pickWanted(read(which), { type: svc.type, need, offset: (cursors[key] || {}).offset, taken });
        cursors[key] = { offset: got.offset, at: Date.now() };
        ids.push(...got.ids); skipped += got.skipped;
      } catch (e) { errors.push(`${which === 'cutoff' ? 'Cutoff unmet' : 'Missing'}: ${e.message}`); }
    };
    // Share the batch; a list with fewer items leaves the rest to the other.
    await take(lists[0], lists.length > 1 ? Math.ceil(batch / 2) : batch);
    if (lists[1]) await take(lists[1], batch - ids.length);
    if (lists[1] && ids.length < batch) await take(lists[0], batch - ids.length);
    result.instances += 1;
    if (!ids.length) {
      result.items.push(errors.length ? { svc: svc.label, count: 0, error: errors.join('; ') } : { svc: svc.label, count: 0, skipped });
      continue;
    }
    try {
      let commandName;
      if (svc.type === 'bindery') {
        for (const id of ids) await serviceRequest(svc, `${base}/book/${id}/search`, { method: 'POST' });
        commandName = 'BookSearch (resource)';
      } else {
        const cmd = huntCommand(svc.type, ids);
        await serviceRequest(svc, `${base}/command`, { method: 'POST', body: cmd });
        commandName = cmd.name;
      }
      result.searched += ids.length;
      result.items.push({ svc: svc.label, count: ids.length, command: commandName, skipped, ...(errors.length ? { error: errors.join('; ') } : {}) });
    } catch (e) { result.items.push({ svc: svc.label, error: e.message }); }
  }
  store.set(CURSOR_NS, cursors);
  recordRun('hunting', result);
  pushLog(result);
  return result;
}

function recordRun(kind, result) {
  const runs = store.get(RUN_NS, {}) || {};
  runs[kind] = { at: result.at, summary: summarize(kind, result) };
  store.set(RUN_NS, runs);
}
function summarize(kind, r) {
  if (kind === 'queueCleaner') return `${r.dryRun ? 'Dry run: ' : ''}${r.checked} checked, ${r.flagged} flagged, ${r.removed} removed`;
  return `${r.searched} item(s) searched across ${r.instances} instance(s)`;
}

export function getStatus() {
  return {
    config: getConfig(),
    runs: store.get(RUN_NS, {}) || {},
    strikes: Object.keys(store.get(STRIKES_NS, {}) || {}).length,
    log: log.slice(0, 25),
  };
}

// ---- Scheduler tick (called periodically by the server) -------------------
const lastTick = { queueCleaner: 0, hunting: 0 };
export async function tick(cfg) {
  const c = getConfig();
  const now = Date.now();
  if (c.queueCleaner.enabled && now - lastTick.queueCleaner >= c.queueCleaner.intervalMinutes * 60000) {
    lastTick.queueCleaner = now;
    try { const r = await runQueueCleanerOnce(cfg); if (r.flagged || r.removed) console.log(`[automation] queue cleaner: ${summarize('queueCleaner', r)}`); }
    catch (e) { console.error('[automation] queue cleaner failed:', e.message); }
  }
  if (c.hunting.enabled && now - lastTick.hunting >= c.hunting.intervalMinutes * 60000) {
    lastTick.hunting = now;
    try { const r = await runHuntOnce(cfg); if (r.searched) console.log(`[automation] hunt: ${summarize('hunting', r)}`); }
    catch (e) { console.error('[automation] hunt failed:', e.message); }
  }
}

// History of settings changed through Configure. Each entry lists the fields
// changed (the browser hides secret values before sending them), so a change
// can be undone later from any device. Admins only (roles.js).
//
// It lives in data/store.json, so it's kept small: the newest 500 entries,
// at most 200 fields each, and about 4 MB in all. A value too large to keep
// is dropped from its entry (marked tooLarge), and that change can't be
// undone from here.
import { randomBytes } from 'node:crypto';

const KEY = 'configHistory';
const CAP = 500;
const MAX_CHANGES = 200;
const MAX_VALUE = 16 * 1024;
const MAX_ENTRY = 96 * 1024;
const MAX_TOTAL = 4 * 1024 * 1024;

const okSeg = (s) => (typeof s === 'string' ? s.length <= 160
  : typeof s === 'number' ? Number.isInteger(s) && s >= 0 && s < 1e6
    : !!s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length === 1
      && ((typeof s.id === 'number' && Number.isFinite(s.id)) || (typeof s.id === 'string' && s.id.length <= 160)));
const okText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const size = (v) => (v === undefined ? 0 : JSON.stringify(v).length);

/** The entry to keep, or { error }. `services` is cfg.services. */
export function checkEntry(body, services) {
  const b = body && typeof body === 'object' ? body : {};
  if (!okText(b.service, 120) || !services || !Object.prototype.hasOwnProperty.call(services, b.service)) return { error: 'Unknown service' };
  if (!okText(b.resource, 200)) return { error: 'Missing setting' };
  if (!okText(b.label, 300)) return { error: 'Missing label' };
  const changes = Array.isArray(b.changes) ? b.changes : null;
  if (!changes || changes.length > MAX_CHANGES) return { error: `Changes must be a list of at most ${MAX_CHANGES}` };
  for (const c of changes) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.path) || c.path.length > 24 || !c.path.every(okSeg)) return { error: 'Bad field path' };
  }
  const target = b.target === undefined ? undefined : b.target;
  if (target !== undefined && (typeof target !== 'object' || target === null || size(target) > 2048)) return { error: 'Bad target' };
  const extra = b.extra === undefined ? undefined : b.extra;
  if (extra !== undefined && (typeof extra !== 'object' || extra === null || size(extra) > MAX_VALUE)) return { error: 'Bad details' };
  if (b.undoOf !== undefined && !okText(b.undoOf, 64)) return { error: 'Bad undo reference' };
  const kept = changes.map((c) => {
    const out = { path: c.path, ...(typeof c.label === 'string' && c.label.length <= 300 ? { label: c.label } : {}), ...(typeof c.name === 'string' && c.name.length <= 300 ? { name: c.name } : {}) };
    if (size(c.before) > MAX_VALUE || size(c.after) > MAX_VALUE) return { ...out, before: null, after: null, tooLarge: true };
    return { ...out, before: c.before, after: c.after, ...(c.secret ? { secret: true } : {}) };
  });
  // Over the entry budget: drop the largest values first.
  let total = size(kept);
  for (const c of [...kept].sort((x, y) => size(y.before) + size(y.after) - size(x.before) - size(x.after))) {
    if (total <= MAX_ENTRY) break;
    if (c.tooLarge) continue;
    total -= size(c.before) + size(c.after);
    c.before = null; c.after = null; c.tooLarge = true; delete c.secret;
  }
  return {
    entry: {
      service: b.service,
      resource: b.resource,
      label: b.label,
      changes: kept,
      ...(target !== undefined ? { target } : {}),
      ...(extra !== undefined ? { extra } : {}),
      ...(b.undoOf ? { undoOf: b.undoOf } : {}),
    },
  };
}

// Newest first, cut to CAP entries and MAX_TOTAL bytes.
function trim(list) {
  const out = [];
  let total = 0;
  for (const e of list.slice(0, CAP)) {
    total += size(e);
    if (total > MAX_TOTAL && out.length) break;
    out.push(e);
  }
  return out;
}

export function createConfigHistory({ store, now = () => Date.now() }) {
  const all = () => { const v = store.get(KEY, []); return Array.isArray(v) ? v : []; };
  return {
    list({ service, limit = 200 } = {}) {
      return all().filter((e) => !service || e.service === service).slice(0, Math.min(CAP, Math.max(1, Number(limit) || 200)));
    },
    get(id) { return all().find((e) => e.id === id) || null; },
    add(body, { services, user, serviceLabel } = {}) {
      const { entry, error } = checkEntry(body, services);
      if (error) return { error };
      const undone = entry.undoOf ? all().find((e) => e.id === entry.undoOf) : null;
      if (undone && undone.service !== entry.service) return { error: 'That change belongs to another app' };
      const at = new Date(now()).toISOString();
      const kept = { id: randomBytes(8).toString('hex'), at, user: user || 'admin', serviceLabel: serviceLabel || entry.service, ...entry };
      store.update(KEY, (list) => {
        const next = Array.isArray(list) ? list : [];
        const marked = entry.undoOf ? next.map((e) => (e.id === entry.undoOf ? { ...e, undoneAt: at, undoneBy: kept.user } : e)) : next;
        return trim([kept, ...marked]);
      }, []);
      return { entry: kept };
    },
  };
}

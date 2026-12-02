// Changing an app's settings safely, shared by every "Configure" form and the
// JSON editor.
//
// A change is a list of fields: { path, before, after }. Paths are arrays of
// object keys, array indexes, or { id } for an item of a list of objects with
// ids (so a list that comes back in another order still lines up).
//
// Applying a change re-reads the setting first and refuses when anything
// changed since it was opened. Undoing one checks that its fields still hold
// the values it set, then puts the old ones back. Secret fields (passwords,
// keys, tokens) are never shown, compared or kept in the history.

export const HIDDEN = '‹hidden›';
// What the server's proxy puts in place of the app's own credentials in
// anything it sends the browser (server/redact.js). The real value is unknown
// here, so a setting holding it is never sent back as it is.
export const REDACTED = '[redacted]';
// Field names that hold secrets: passwords, keys, tokens, webhook addresses
// (they carry their own token) and the like.
const SECRET_KEY = /pass(word|key|phrase)?$|password|api.?key|apikey|token|secret|cookie|private.?key|^salt$|web.?hook|user.?key|^auth(orization)?$|credential/i;

export const isSecretKey = (key) => typeof key === 'string' && SECRET_KEY.test(key);
// An *arr provider field: { name, value, privacy: 'password' | 'apiKey' | … }.
const isSecretField = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v && typeof v.name === 'string'
  && (isSecretKey(v.name) || v.privacy === 'password' || v.privacy === 'apiKey');
export const pathHasSecret = (path) => (path || []).some(isSecretKey);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasId = (v) => isObj(v) && (typeof v.id === 'number' || (typeof v.id === 'string' && v.id !== ''));
const idList = (arr) => arr.length > 0 && arr.every(hasId) && new Set(arr.map((x) => x.id)).size === arr.length;

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a); const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/**
 * Every field that differs between two settings, smallest first: a changed
 * leaf, or a whole value when its type changed. `ignore(path)` skips fields
 * that change by themselves (last run times, progress).
 */
export function diffFields(before, after, { ignore } = {}, path = []) {
  if (ignore && path.length && ignore(path)) return [];
  if (deepEqual(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    if (idList(before) && idList(after)) {
      const out = [];
      const ids = new Set([...before.map((x) => x.id), ...after.map((x) => x.id)]);
      for (const id of ids) {
        const a = before.find((x) => x.id === id); const b = after.find((x) => x.id === id);
        out.push(...diffFields(a, b, { ignore }, [...path, { id }]));
      }
      // Same items in a new order: the order is the change.
      if (!out.length && !deepEqual(before.map((x) => x.id), after.map((x) => x.id))) out.push({ path, before: clone(before), after: clone(after) });
      return out;
    }
    if (before.length === after.length && before.every((x) => typeof x === 'object' && x !== null) && after.every((x) => typeof x === 'object' && x !== null)) {
      return before.flatMap((x, i) => diffFields(x, after[i], { ignore }, [...path, i]));
    }
    return [{ path, before: clone(before), after: clone(after) }];
  }
  if (isObj(before) && isObj(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((k) => diffFields(before[k], after[k], { ignore }, [...path, k]));
  }
  return [{ path, before: clone(before), after: clone(after) }];
}

function step(node, seg) {
  if (node == null) return undefined;
  if (isObj(seg)) return Array.isArray(node) ? node.find((x) => hasId(x) && x.id === seg.id) : undefined;
  return node[seg];
}

export function getAt(obj, path) {
  return (path || []).reduce((node, seg) => step(node, seg), obj);
}

/** A copy of `obj` with the value at `path` set; undefined removes the field (or the list item). */
export function setAt(obj, path, value) {
  if (!path.length) return clone(value);
  const root = clone(obj) ?? (typeof path[0] === 'number' || isObj(path[0]) ? [] : {});
  let node = root;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i];
    let next = step(node, seg);
    if (next == null) {
      next = typeof path[i + 1] === 'number' || isObj(path[i + 1]) ? [] : {};
      if (isObj(seg)) node.push(next); else node[seg] = next;
    }
    node = next;
  }
  const last = path[path.length - 1];
  if (isObj(last)) {
    const i = node.findIndex((x) => hasId(x) && x.id === last.id);
    if (value === undefined) { if (i >= 0) node.splice(i, 1); } else if (i >= 0) node[i] = clone(value); else node.push(clone(value));
  } else if (value === undefined) {
    if (Array.isArray(node)) node.splice(last, 1); else delete node[last];
  } else {
    node[last] = clone(value);
  }
  return root;
}

/** `obj` with each change's `after` (or `before`, to undo) applied. */
export function applyChanges(obj, changes, side = 'after') {
  return (changes || []).reduce((acc, c) => setAt(acc, c.path, c[side]), clone(obj));
}

/** Fields of an earlier change that no longer hold the values it set. */
export function undoConflicts(current, changes) {
  return (changes || []).filter((c) => !deepEqual(getAt(current, c.path), c.after));
}

/** The setting with every secret value replaced by HIDDEN, for showing it. */
export function redactSecrets(value, key = '') {
  if (isSecretKey(key) && value !== null && value !== undefined && value !== '' && typeof value !== 'boolean') return HIDDEN;
  if (value === REDACTED) return HIDDEN;
  if (Array.isArray(value)) {
    // *arr "fields" lists: { name: 'apiKey', value: '…' }, or marked private.
    return value.map((v) => (isSecretField(v)
      ? { ...redactSecrets(v), value: v.value === '' || v.value == null ? v.value : HIDDEN }
      : redactSecrets(v)));
  }
  if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactSecrets(v, k)]));
  return value;
}

/** An edited copy with every HIDDEN value put back from the current setting. */
export function restoreSecrets(edited, current) {
  if (edited === HIDDEN) return clone(current);
  if (Array.isArray(edited)) {
    const byId = Array.isArray(current) && idList(current) ? new Map(current.map((x) => [x.id, x])) : null;
    const byName = Array.isArray(current) && current.every((x) => isObj(x) && typeof x.name === 'string') ? new Map(current.map((x) => [x.name, x])) : null;
    return edited.map((v, i) => {
      const match = hasId(v) && byId ? byId.get(v.id) : isObj(v) && typeof v.name === 'string' && byName ? byName.get(v.name) : Array.isArray(current) ? current[i] : undefined;
      return restoreSecrets(v, match);
    });
  }
  if (isObj(edited)) return Object.fromEntries(Object.entries(edited).map(([k, v]) => [k, restoreSecrets(v, isObj(current) ? current[k] : undefined)]));
  return edited;
}

/** Whether a field is a secret: a secret key on the way, or an *arr field { name: 'apiKey', value }. */
export function pathTouchesSecret(base, path) {
  let node = base;
  for (let i = 0; i < (path || []).length; i++) {
    const seg = path[i];
    if (isSecretKey(seg)) return true;
    if (seg === 'value' && isSecretField(node)) return true;
    node = step(node, seg);
  }
  return false;
}

/** Paths in `value` that hold REDACTED (anywhere in a string). */
export function redactedPaths(value, path = []) {
  if (typeof value === 'string') return value.includes(REDACTED) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => redactedPaths(v, [...path, isObj(v) && hasId(v) ? { id: v.id } : i]));
  if (isObj(value)) return Object.entries(value).flatMap(([k, v]) => redactedPaths(v, [...path, k]));
  return [];
}

/** Changes as kept in the history: secret values never leave the browser. */
export function forHistory(changes, base, names) {
  return (changes || []).map((c) => {
    const label = pathLabel(c.path, names, base);
    if (pathTouchesSecret(base, c.path)) return { path: c.path, label, before: HIDDEN, after: HIDDEN, secret: true };
    const before = redactSecrets(c.before); const after = redactSecrets(c.after);
    const secret = !deepEqual(before, c.before) || !deepEqual(after, c.after);
    return secret ? { path: c.path, label, before, after, secret: true } : { path: c.path, label, before: c.before, after: c.after };
  });
}

const itemName = (v) => (isObj(v) ? (typeof v.name === 'string' && v.name) || (typeof v.title === 'string' && v.title)
  || (isObj(v.quality) && typeof v.quality.name === 'string' && v.quality.name) || (typeof v.Name === 'string' && v.Name)
  || (typeof v.language === 'string' && v.language) || '' : '');

/**
 * "standardEpisodeFormat", "Bluray-1080p › maxSize". List items are named
 * from `base` (their name, title or quality) when it's given; `names` can
 * name { id } segments too.
 */
export function pathLabel(path, names, base) {
  let node = base;
  return (path || []).map((seg) => {
    const item = node === undefined ? undefined : step(node, seg);
    node = item;
    if (isObj(seg)) return (names && names(seg.id)) || itemName(item) || `#${seg.id}`;
    if (typeof seg === 'number') return itemName(item) || `#${seg + 1}`;
    return (names && names(seg)) || seg;
  }).join(' › ') || '(whole setting)';
}

/** A short text for a value in a change list. */
export function valueText(v) {
  if (v === undefined) return '(none)';
  if (v === null) return 'empty';
  if (v === HIDDEN) return HIDDEN;
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'string') return v === '' ? '""' : v.length > 120 ? `${v.slice(0, 117)}…` : v;
  if (typeof v === 'number') return String(v);
  const s = JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}…` : s;
}

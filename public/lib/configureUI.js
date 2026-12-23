// Configure: change an app's settings from Arr Command Center.
//
// Every change is reviewed first as the exact list of fields it changes.
// Applying re-reads the setting and refuses when it changed since it was
// opened, sends only what was edited (on top of the fresh copy), and keeps
// the change in the history so it can be undone the same way.
//
// A resource is one setting of one app:
//   { service, id, label, target?, read(), write(next, current),
//     form?(kit, draft, base), ignore?(path), names?(value) => (id) => label,
//     undo?(entry, ctx), reopen?(ctx, resource), intro?, noJson? }
// App modules register a factory per service type so the history can rebuild
// the resource behind an old entry (registerConfigTypes).
import { h, mount, toast, openModal, closeModal, spinner, empty, timeEl } from './ui.js';
import {
  HIDDEN, clone, diffFields, applyChanges, getAt, setAt, undoConflicts, redactSecrets, restoreSecrets, forHistory, pathLabel, valueText, pathTouchesSecret, redactedPaths,
} from './configure.js';

const factories = new Map();

/** `factory(ctx, serviceKey, resourceId, target, entry)` returns the resource, or null. */
export function registerConfigTypes(types, factory) {
  for (const t of types) factories.set(t, factory);
}

export function serviceOf(ctx, key) {
  return ((ctx.state && ctx.state.services) || []).find((s) => s.key === key) || (ctx.service && ctx.service.key === key ? ctx.service : { key, label: key });
}

export function resolveResource(ctx, entry) {
  const svc = serviceOf(ctx, entry.service);
  const make = factories.get(svc.type);
  try { return make ? make(ctx, entry.service, entry.resource, entry.target, entry) : null; } catch { return null; }
}

// ---------------------------------------------------------------- form kit

/**
 * Fields bound to paths in the draft. A field whose path isn't in the setting
 * is left out. `bare: true` returns just the control, for table layouts.
 */
export function formKit(getDraft, setDraft, repaint = () => {}, labels = new Map()) {
  const remember = (path, label) => { if (label) labels.set(JSON.stringify(path), label); };
  const val = (path) => getAt(getDraft(), path);
  const set = (path, v) => setDraft(setAt(getDraft(), path, v));
  const has = (path) => val(path) !== undefined;
  const wrap = (label, control, hint, bare) => (bare ? control : h('label', { class: 'pw-field' },
    h('span', { class: 'pw-field-label' }, label),
    h('span', { class: 'cfg-control' }, control, hint ? h('span', { class: 'dim cfg-hint' }, hint) : null)));
  return {
    val, set, has, repaint, remember,
    /** Change the draft and draw the form again (adding or removing rows). */
    change(fn) { setDraft(fn(clone(getDraft()))); repaint(); },
    section: (title, ...items) => (items.flat().some(Boolean) ? h('div', { class: 'cfg-section' }, h('div', { class: 'section-title' }, title), ...items.flat()) : null),
    note: (text) => h('p', { class: 'dim cfg-note' }, text),
    text(path, label, { hint, mono, placeholder, bare } = {}) {
      if (!has(path)) return null;
      remember(path, label);
      const input = h('input', { class: `input${mono ? ' mono' : ''}`, value: val(path) ?? '', placeholder: placeholder || '', spellcheck: 'false', autocapitalize: 'off', 'aria-label': bare ? label : null });
      input.addEventListener('input', () => set(path, input.value));
      return wrap(label, input, hint, bare);
    },
    textarea(path, label, { hint, rows = 3, list = false, bare } = {}) {
      if (!has(path)) return null;
      remember(path, label);
      const v = val(path);
      const input = h('textarea', { class: 'input mono', rows: String(rows), spellcheck: 'false', 'aria-label': bare ? label : null });
      input.value = list && Array.isArray(v) ? v.join('\n') : (v ?? '');
      input.addEventListener('input', () => set(path, list ? input.value.split('\n').map((x) => x.trim()).filter(Boolean) : input.value));
      return wrap(label, input, hint, bare);
    },
    number(path, label, { hint, min, max, step = 1, nullable = false, scale = 1, unit, placeholder, bare } = {}) {
      if (!has(path)) return null;
      remember(path, label);
      const v = val(path);
      const input = h('input', {
        class: 'input cfg-number', type: 'number', inputmode: 'decimal', step: String(step), min: min ?? null, max: max ?? null,
        value: v === null || v === undefined ? '' : String(Math.round((Number(v) / scale) * 1000) / 1000), placeholder: placeholder || (nullable ? 'none' : ''), 'aria-label': bare ? label : null,
      });
      input.addEventListener('input', () => {
        if (input.value === '') { if (nullable) set(path, null); return; }
        const n = Number(input.value);
        if (Number.isFinite(n)) set(path, Math.round(n * scale * 1000) / 1000);
      });
      const control = unit ? h('span', { class: 'cfg-unit' }, input, h('span', { class: 'dim' }, unit)) : input;
      return wrap(label, control, hint, bare);
    },
    toggle(path, label, { hint, bare } = {}) {
      if (!has(path)) return null;
      remember(path, label);
      const box = h('input', { type: 'checkbox', role: 'switch', checked: val(path) ? 'checked' : null, 'aria-label': label });
      box.addEventListener('change', () => set(path, box.checked));
      return wrap(label, h('span', { class: 'pw-toggle' }, box), hint, bare);
    },
    /** options: [[value, label]]; values keep their type. A current value that isn't listed is kept as an option. */
    select(path, label, options, { hint, number = false, bare } = {}) {
      if (!has(path)) return null;
      remember(path, label);
      const cur = val(path);
      const known = options.some(([v]) => String(v) === String(cur));
      const sel = h('select', { class: 'input', 'aria-label': bare ? label : null },
        ...(known ? [] : [h('option', { value: String(cur), selected: 'selected' }, String(cur))]),
        ...options.map(([v, l]) => h('option', { value: String(v), selected: String(v) === String(cur) ? 'selected' : null }, l)));
      sel.addEventListener('change', () => {
        const o = options.find(([v]) => String(v) === sel.value);
        set(path, o ? o[0] : !known && sel.value === String(cur) ? cur : number ? Number(sel.value) : sel.value);
      });
      return wrap(label, sel, hint, bare);
    },
    /** A time of day as HH:MM, stored as minutes after midnight (scale 1) or other units. */
    time(path, label, { hint, toMinutes = (v) => v, fromMinutes = (m) => m, bare } = {}) {
      if (!has(path)) return null;
      remember(path, label);
      const mins = Number(toMinutes(val(path))) || 0;
      const input = h('input', { class: 'input cfg-time', type: 'time', value: `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(Math.round(mins % 60)).padStart(2, '0')}`, 'aria-label': bare ? label : null });
      input.addEventListener('input', () => {
        const m = /^(\d{1,2}):(\d{2})/.exec(input.value);
        if (m) set(path, fromMinutes(Number(m[1]) * 60 + Number(m[2])));
      });
      return wrap(label, input, hint, bare);
    },
  };
}

/**
 * A table of fields: column names, then rows whose first cell names the item.
 * On phones the columns stack, so each cell shows its column's name.
 */
export function cfgTable(headers, rows, { cls = '' } = {}) {
  return h('div', { class: `cfg-table ${cls}`.trim() },
    h('div', { class: 'cfg-table-head' }, ...headers.map((t) => h('span', {}, t))),
    ...rows.map((cells) => h('div', { class: 'cfg-table-row' }, ...cells.map((c, i) => (i === 0 ? c : h('span', { class: 'cfg-cell', dataset: { label: headers[i] || '' } }, c))))));
}

// ---------------------------------------------------------------- review list

/** The label a form gave this field (or the field holding it). */
const friendlyLabel = (labels, path) => {
  if (!labels) return '';
  for (let n = path.length; n > 0; n--) { const l = labels.get(JSON.stringify(path.slice(0, n))); if (l) return n === path.length ? l : `${l} › ${path.slice(n).map(String).join(' › ')}`; }
  return '';
};

export function changeList(changes, { names, base, labels } = {}) {
  return h('div', { class: 'list cfg-changes' }, ...changes.map((c) => {
    const secret = c.secret || pathTouchesSecret(base, c.path);
    const exact = c.label || pathLabel(c.path, names, base);
    const friendly = c.name || friendlyLabel(labels, c.path);
    return h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        friendly && friendly !== exact
          ? h('div', { class: 'row-title cfg-change-name' }, friendly, h('span', { class: 'cfg-change-path mono dim' }, exact))
          : h('div', { class: 'row-title cfg-change-path mono' }, exact),
        h('div', { class: 'cfg-change-values' },
          h('span', { class: 'cfg-before' }, secret ? HIDDEN : valueText(c.before)),
          h('span', { class: 'cfg-arrow', 'aria-label': 'becomes' }, '→'),
          h('span', { class: 'cfg-after' }, secret ? HIDDEN : valueText(c.after)))));
  }));
}

/** Keep a change in the history. Failures only warn: the change is already made. */
export async function recordHistory(ctx, body) {
  try { return await ctx.api.sendJson('/api/config-history', body); }
  catch (e) { toast(`Saved, but it isn’t in the history: ${e.message}`, 'warn', 6000); return null; }
}

function record(ctx, resource, changes, base, extra = {}, labels = null) {
  return recordHistory(ctx, {
    service: resource.service, resource: resource.id, label: resource.label,
    ...(resource.target !== undefined ? { target: resource.target } : {}),
    changes: forHistory(changes, base, resource.names ? resource.names(base) : null).map((c) => { const name = friendlyLabel(labels, c.path); return name && name !== c.label ? { ...c, name } : c; }),
    ...extra,
  });
}

/**
 * Apply `changes` (computed against `base`) to a fresh copy of the setting.
 * Returns { ok } or { conflicts } when the setting changed since `base`.
 */
export async function applyResourceChanges(ctx, resource, base, changes, { undoOf, extra, labels } = {}) {
  const current = await resource.read();
  const since = diffFields(base, current, { ignore: resource.ignore });
  if (since.length) return { conflicts: since, current };
  const next = applyChanges(current, changes);
  // The proxy hides the app's own key from the browser. Sending the stand-in
  // back would replace the real value, so refuse unless the app ignores it.
  const unknown = redactedPaths(next).filter((p) => !(resource.redactedOk && resource.redactedOk(p)));
  if (unknown.length) {
    throw new Error(`${pathLabel(unknown[0], null, current)} holds a value Arr Command Center keeps from browsers (the app’s own key), so this setting can’t be saved from here. Change it in ${serviceOf(ctx, resource.service).label || 'the app'} itself.`);
  }
  const result = await resource.write(next, current, changes);
  await record(ctx, resource, changes, base, { ...(undoOf ? { undoOf } : {}), ...(extra ? { extra } : {}) }, labels);
  return { ok: true, result, current };
}

function conflictBox(resource, since, names, base) {
  return h('div', { class: 'cfg-conflict', role: 'alert' },
    h('div', { class: 'row-title' }, `${resource.label} changed since you opened it`),
    h('p', { class: 'dim' }, 'Someone or something else changed these fields, so nothing was saved. Start again from the new settings to make your change.'),
    changeList(since, { names, base }));
}

const countText = (n) => (n === 1 ? 'This field changes' : `These ${n} fields change`);

/**
 * Review, then apply. `onBack` adds a Back button (to the editor, keeping
 * what was typed); without it the button cancels. `thenOpen` opens another
 * dialog in place of this one once it's applied (closing first would race
 * the dialog's history entry).
 */
export function reviewAndApply(ctx, resource, base, next, { onDone, title, undoOf, extra, intro, onBack, thenOpen, labels } = {}) {
  const changes = diffFields(base, next, { ignore: resource.ignore });
  const names = resource.names ? resource.names(base) : null;
  const body = h('div', { class: 'cfg-review' });
  const applyBtn = h('button', { class: 'btn primary', type: 'button' }, undoOf ? 'Undo' : 'Apply');
  const backBtn = h('button', { class: 'btn', type: 'button', onclick: onBack || closeModal }, onBack ? '← Back' : 'Cancel');
  const foot = h('div', { class: 'cfg-foot' }, backBtn, h('span', { class: 'cfg-spacer' }), applyBtn);
  if (!changes.length) {
    mount(body, empty('✓', 'Nothing to change', 'The setting already has these values.'));
    applyBtn.disabled = true;
  } else {
    mount(body,
      intro ? h('p', { class: 'dim cfg-note' }, intro) : null,
      h('p', { class: 'dim cfg-note' }, `${countText(changes.length)}. Nothing else is sent, and nothing is saved if ${serviceOf(ctx, resource.service).label || 'the app'} changed since you opened it.`),
      changeList(changes, { names, base, labels }));
  }
  applyBtn.onclick = async () => {
    applyBtn.disabled = true; backBtn.disabled = true;
    mount(applyBtn, undoOf ? 'Undoing…' : 'Applying…');
    try {
      const out = await applyResourceChanges(ctx, resource, base, changes, { undoOf, extra, labels });
      if (out.conflicts) {
        mount(body, conflictBox(resource, out.conflicts, names, base));
        mount(applyBtn, 'Start again');
        applyBtn.disabled = false; backBtn.disabled = false;
        mount(backBtn, 'Close'); backBtn.onclick = closeModal;
        applyBtn.onclick = () => { (resource.reopen || ((c, r) => openConfigure(c, r, { onDone })))(ctx, resource); };
        return;
      }
      toast(undoOf ? `Undid the change to ${resource.label}` : `Saved ${resource.label}`, 'success');
      if (thenOpen) thenOpen(); else closeModal();
      if (onDone) onDone(out.result);
    } catch (e) {
      toast(e.message, 'error', 8000);
      mount(applyBtn, undoOf ? 'Undo' : 'Apply');
      applyBtn.disabled = false; backBtn.disabled = false;
    }
  };
  openModal({ title: title || `Review: ${resource.label}`, wide: true, body, footer: foot });
}

// ---------------------------------------------------------------- editor

/**
 * Edit a setting with its form, or as JSON, then review and apply.
 * `state` ({ base, draft, mode }) reopens the editor where Back left it.
 */
export async function openConfigure(ctx, resource, { onDone, state } = {}) {
  const body = h('div', { class: 'cfg-editor' }, spinner());
  const svc = serviceOf(ctx, resource.service);
  const reviewBtn = h('button', { class: 'btn primary', type: 'button', disabled: 'disabled' }, 'Review changes');
  const historyBtn = h('button', { class: 'btn', type: 'button', onclick: () => openConfigHistory(ctx, { service: resource.service, resource: resource.id, title: `${resource.label} · history` }) }, 'History');
  openModal({
    title: `${resource.label} · ${svc.label || resource.service}`, wide: true, body,
    footer: h('div', { class: 'cfg-foot' }, historyBtn, h('span', { class: 'cfg-spacer' }), h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'), reviewBtn),
  });
  let base = state && state.base;
  if (!base) {
    try { base = await resource.read(); }
    catch (e) { mount(body, empty('⚠', `Couldn’t read ${resource.label}`, e.message)); return; }
  }
  if (!body.isConnected) return;
  let draft = clone(state && state.draft !== undefined ? state.draft : base);
  let mode = (state && state.mode) || (resource.form ? 'form' : 'json');
  const formSlot = h('div', { class: 'cfg-form' });
  const jsonArea = h('textarea', { class: 'input mono cfg-json', rows: '18', spellcheck: 'false', autocapitalize: 'off', 'aria-label': `${resource.label} as JSON` });
  const jsonError = h('div', { class: 'cfg-json-error', role: 'alert' });
  const jsonSlot = h('div', {},
    h('p', { class: 'dim cfg-note' }, `The whole setting as ${svc.label || 'the app'} stores it. Secret values show as ${HIDDEN} and keep their value unless you replace them. Review shows exactly which fields your edit changes.`),
    jsonArea, jsonError);
  const readJson = () => {
    try { draft = restoreSecrets(JSON.parse(jsonArea.value), base); mount(jsonError); return true; }
    catch (e) { mount(jsonError, `Not valid JSON: ${e.message}`); return false; }
  };
  const labels = new Map();
  const paintForm = () => mount(formSlot, resource.form(formKit(() => draft, (d) => { draft = d; }, paintForm, labels), draft, base));
  const tabs = resource.form && !resource.noJson ? h('div', { class: 'view-toggle cfg-mode', role: 'group', 'aria-label': 'Edit with' },
    ...[['form', 'Form'], ['json', 'JSON']].map(([m, label]) => h('button', {
      class: `view-seg${mode === m ? ' active' : ''}`, type: 'button', dataset: { mode: m }, 'aria-pressed': String(mode === m),
      onclick: (e) => {
        if (mode === m) return;
        if (mode === 'json' && !readJson()) return;
        mode = m;
        for (const b of e.currentTarget.parentElement.children) { b.classList.toggle('active', b.dataset.mode === m); b.setAttribute('aria-pressed', String(b.dataset.mode === m)); }
        paint();
      },
    }, label))) : null;
  function paint() {
    if (mode === 'form') { paintForm(); mount(body, tabs, resource.intro ? h('p', { class: 'dim cfg-note' }, resource.intro) : null, formSlot); }
    else { jsonArea.value = JSON.stringify(redactSecrets(draft), null, 2); mount(body, tabs, jsonSlot); }
  }
  paint();
  reviewBtn.disabled = false;
  reviewBtn.onclick = () => {
    if (mode === 'json' && !readJson()) return;
    const kept = { base, draft: clone(draft), mode };
    if (resource.form && !labels.size) paintForm(); // labels come from the form
    reviewAndApply(ctx, resource, base, draft, { onDone, labels, onBack: () => openConfigure(ctx, resource, { onDone, state: kept }) });
  };
}

// ---------------------------------------------------------------- settings rows

/**
 * Rows of settings for an app's page: [{ title, sub, actions: [[label, fn, { primary }]] }].
 * Admin-only callers decide whether to show it.
 */
export function settingsRows(rows) {
  return h('div', { class: 'list cfg-rows' }, ...rows.filter(Boolean).map((r) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, r.title),
      r.sub ? h('div', { class: 'row-sub dim' }, r.sub) : null),
    h('div', { class: 'row-actions' }, ...(r.actions || []).filter(Boolean).map(([label, fn, o = {}]) => h('button', { class: `btn sm${o.primary ? ' primary' : ''}`, type: 'button', title: o.title || null, onclick: fn }, label))))));
}

// ---------------------------------------------------------------- history

// Each app's Configure support registers its settings when its module loads,
// which happens with that app's screen. The history can list every app, so
// make sure they're all registered before resolving its entries.
const loadConfigTypes = () => Promise.all([import('./configArr.js'), import('./configApps.js'), import('./configMedia.js'), import('./configClients.js')]);

/** Changes made through Configure, newest first, with Undo. */
export async function openConfigHistory(ctx, { service, resource, title } = {}) {
  const body = h('div', { class: 'cfg-history' }, spinner());
  const svc = service ? serviceOf(ctx, service) : null;
  openModal({ title: title || (svc ? `Settings changed · ${svc.label || service}` : 'Settings changed'), wide: true, body, footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close') });
  let list;
  try { [list] = await Promise.all([ctx.api.getJson(`/api/config-history${service ? `?service=${encodeURIComponent(service)}` : ''}`), loadConfigTypes()]); }
  catch (e) { mount(body, empty('⚠', 'Couldn’t load the history', e.message)); return; }
  if (!body.isConnected) return;
  const entries = (Array.isArray(list) ? list : []).filter((e) => !resource || e.resource === resource);
  if (!entries.length) { mount(body, empty('🕘', 'No changes yet', 'Changes made through Configure show up here, and can be undone.')); return; }
  mount(body,
    h('p', { class: 'dim cfg-note' }, 'Undo puts the old values back, but only if nobody changed those fields since.'),
    h('div', { class: 'list' }, ...entries.map((e) => historyRow(ctx, e))));
}

function historyRow(ctx, e) {
  const res = resolveResource(ctx, e);
  const changes = e.changes || [];
  const secret = changes.some((c) => c.secret);
  const tooLarge = changes.some((c) => c.tooLarge);
  const shown = changes.slice(0, 4);
  const more = changes.length - shown.length;
  const canUndo = res && !e.undoneAt && !e.undoOf && (res.undo ? true : changes.length && !secret && !tooLarge);
  const why = e.undoneAt || e.undoOf ? ''
    : !res ? 'This app or setting is no longer set up here.'
      : res.undo ? ''
        : secret ? 'Includes a secret value, which isn’t kept, so it can’t be undone here.'
          : tooLarge ? 'A value was too large to keep, so it can’t be undone here.' : '';
  return h('div', { class: 'row cfg-history-row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, e.undoOf ? `Undo: ${e.label}` : e.label),
      h('div', { class: 'meta-line' },
        h('span', {}, e.serviceLabel || e.service),
        timeEl(e.at),
        h('span', { class: 'dim' }, e.user || 'admin'),
        e.undoneAt ? h('span', { class: 'pill muted' }, 'Undone') : null),
      shown.length ? h('div', { class: 'cfg-history-fields' }, ...shown.map((c) => h('div', { class: 'mono' },
        c.name ? h('span', { class: 'cfg-history-name' }, `${c.name} · `) : null,
        `${c.label || pathLabel(c.path)}: `,
        c.tooLarge ? h('span', { class: 'dim' }, '(too large to keep)') : [h('span', { class: 'cfg-before' }, valueText(c.before)), ' → ', h('span', { class: 'cfg-after' }, valueText(c.after))])),
      more > 0 ? h('div', { class: 'dim' }, `and ${more} more`) : null) : null,
      e.extra && e.extra.summary ? h('div', { class: 'dim cfg-history-summary' }, e.extra.summary) : null,
      why ? h('div', { class: 'dim cfg-history-why' }, why) : null),
    canUndo ? h('div', { class: 'row-actions' }, h('button', { class: 'btn sm', type: 'button', onclick: () => startUndo(ctx, res, e) }, 'Undo')) : null);
}

async function startUndo(ctx, res, entry) {
  if (res.undo) return res.undo(entry, ctx);
  let current;
  try { current = await res.read(); }
  catch (e) { toast(e.message, 'error'); return; }
  const conflicts = undoConflicts(current, entry.changes);
  if (conflicts.length) {
    openModal({
      title: `Can’t undo: ${entry.label}`, wide: true,
      body: h('div', {},
        h('p', { class: 'dim cfg-note' }, 'These fields changed again since, so undoing would overwrite someone else’s change. Nothing was changed.'),
        changeList(conflicts.map((c) => ({ path: c.path, label: c.label, before: c.after, after: getAt(current, c.path) })), { base: current })),
      footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'),
    });
    return;
  }
  const names = new Map(entry.changes.filter((c) => c.name).map((c) => [JSON.stringify(c.path), c.name]));
  reviewAndApply(ctx, res, current, applyChanges(current, entry.changes, 'before'), {
    labels: names,
    undoOf: entry.id, title: `Undo: ${entry.label}`, intro: `Puts back the values from before the change on ${new Date(entry.at).toLocaleString()}.`,
    thenOpen: () => openConfigHistory(ctx, { service: entry.service }),
  });
}

/** Settings → Admin → "Settings changed": every app's Configure history. */
export function configHistoryCard(ctx) {
  return h('div', { class: 'card' },
    h('h3', {}, 'Settings changed'),
    h('p', { class: 'dim settings-copy' }, 'Changes made to your apps’ settings from Arr Command Center: naming, quality sizes, profiles, sync, categories, permissions and anything edited as JSON. Each shows exactly which fields changed, and Undo puts the old values back if nobody changed them since.'),
    h('button', { class: 'btn primary', type: 'button', onclick: () => openConfigHistory(ctx, {}) }, 'Open the history'));
}

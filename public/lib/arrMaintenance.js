// Scheduled tasks and updates for Sonarr, Radarr and Prowlarr (the same
// system/task and update endpoints in each). Tasks: what runs when, how long
// it took, and Run now (admins; some tasks, like Backup, are admin-only on
// the server anyway). Updates: whether a newer version is out and what
// changed. The update list is an admin read (roles.js), so only admins see it.
// ArrCC doesn't install updates: most installs update through Docker.
import { h, mount, toast, timeEl, fmtRelative, openModal, closeModal } from './ui.js';
import { roleAllows } from './roleUi.js';

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "every 15 minutes", "every 6 hours", "every day", "every 7 days". */
export function everyText(minutes) {
  const m = Number(minutes) || 0;
  if (m <= 0) return 'when needed';
  if (m < 60) return `every ${plural(m, 'minute')}`;
  if (m % 1440 === 0) return m === 1440 ? 'every day' : `every ${plural(m / 1440, 'day')}`;
  if (m % 60 === 0) return `every ${plural(m / 60, 'hour')}`;
  return `every ${plural(Math.round(m / 60), 'hour')}`;
}
/** "00:00:03.1234567" → "3 s"; "00:02:10" → "2 min". */
export function durationText(span) {
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(String(span || ''));
  if (!m) return '';
  const secs = (Number(m[1] || 0) * 86400) + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]);
  if (secs < 1) return 'under a second';
  if (secs < 90) return `${Math.round(secs)} s`;
  if (secs < 5400) return `${Math.round(secs / 60)} min`;
  return `${Math.round(secs / 3600)} h`;
}

/** The Scheduled tasks section. */
export function tasksSection(arr, { app = 'The app' } = {}) {
  const wrap = h('div', { class: 'arr-tasks' }, h('div', { class: 'dim' }, 'Loading tasks…'));
  const admin = roleAllows('admin');
  const load = async () => {
    let tasks;
    try { tasks = await arr.get('system/task'); }
    catch (e) { mount(wrap, h('div', { class: 'dim' }, `Couldn’t read the scheduled tasks: ${e.message}`)); return; }
    tasks = (Array.isArray(tasks) ? tasks : []).slice().sort((a, b) => Date.parse(a.nextExecution || 0) - Date.parse(b.nextExecution || 0));
    if (!tasks.length) { mount(wrap, h('div', { class: 'dim' }, `${app} didn’t list any scheduled task.`)); return; }
    const run = async (t, btn) => {
      btn.disabled = true;
      try { await arr.post('command', { name: t.taskName }); toast(`${t.name} started`, 'success'); setTimeout(load, 4000); }
      catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    };
    mount(wrap, h('div', { class: 'list' }, ...tasks.map((t) => {
      const took = durationText(t.lastDuration);
      const btn = admin && t.taskName ? h('button', { class: 'btn sm', type: 'button', title: `Run ${t.name} now` }, 'Run now') : null;
      if (btn) btn.onclick = () => run(t, btn);
      return h('div', { class: 'row arr-task' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title', style: { fontSize: '14px' } }, t.name || t.taskName),
          h('div', { class: 'meta-line', style: { marginTop: '4px' } },
            h('span', { class: 'pill muted' }, everyText(t.interval)),
            t.lastExecution && Date.parse(t.lastExecution) > 86400000 ? h('span', {}, 'Last ', timeEl(t.lastExecution)) : h('span', { class: 'dim' }, 'Not run yet'),
            took ? h('span', { class: 'dim' }, `took ${took}`) : null,
            t.nextExecution ? h('span', {}, 'Next ', h('span', { title: new Date(t.nextExecution).toLocaleString() }, nextText(t.nextExecution))) : null)),
        btn ? h('div', { class: 'row-actions' }, btn) : null);
    })));
  };
  load();
  return wrap;
}
const nextText = (d) => {
  const ms = Date.parse(d) - Date.now();
  if (!Number.isFinite(ms)) return '';
  return ms <= 60000 ? 'any moment' : fmtRelative(d);
};

/** Updates newer than the installed version, newest first, and the installed one. */
export function pendingUpdates(list) {
  const all = Array.isArray(list) ? list : [];
  const installed = all.find((u) => u && u.installed) || null;
  const at = installed ? Date.parse(installed.releaseDate || 0) : 0;
  const newer = all.filter((u) => u && !u.installed && (!installed || Date.parse(u.releaseDate || 0) > at || compareVersions(u.version, installed.version) > 0));
  return { installed, newer: newer.sort((a, b) => compareVersions(b.version, a.version)) };
}
export function compareVersions(a, b) {
  const pa = String(a || '').split('.').map(Number); const pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** A one-line "Updates" status for the System card (admins), with What's new. */
export function updateLine(arr, { app = 'The app', version = '' } = {}) {
  const slot = h('span', { class: 'arr-update' }, h('span', { class: 'dim' }, 'Checking…'));
  if (!roleAllows('admin')) return null;
  arr.get('update').then((list) => {
    const { installed, newer } = pendingUpdates(list);
    if (!newer.length) { mount(slot, h('span', { class: 'pill ok' }, 'Up to date'), installed && installed.releaseDate ? h('span', { class: 'dim' }, ` ${installed.version} · released ${fmtRelative(installed.releaseDate)}`) : null); return; }
    const latest = newer[0];
    mount(slot,
      h('span', { class: 'pill warn' }, `${latest.version} available`),
      latest.releaseDate ? h('span', { class: 'dim' }, ` released ${fmtRelative(latest.releaseDate)}${newer.length > 1 ? ` · ${newer.length} versions newer than ${installed ? installed.version : version}` : ''}`) : null,
      ' ',
      h('button', { class: 'btn sm', type: 'button', onclick: () => openUpdates(app, installed, newer) }, 'What’s new'));
  }).catch((e) => mount(slot, h('span', { class: 'dim' }, e.status === 403 ? 'Only admins can see updates.' : `Couldn’t check: ${e.message}`)));
  return slot;
}

function openUpdates(app, installed, newer) {
  const body = h('div', { class: 'arr-updates' },
    h('p', { class: 'dim cfg-note' }, `You have ${app} ${installed ? installed.version : 'an older version'}. Docker installs update by pulling the new image; others update in ${app} → System → Updates.`),
    ...newer.map((u) => h('div', { class: 'arr-update-version' },
      h('div', { class: 'section-title' }, `${u.version}${u.releaseDate ? ` · ${new Date(u.releaseDate).toLocaleDateString()}` : ''}${u.branch ? ` · ${u.branch}` : ''}`),
      changeList('New', u.changes && u.changes.new),
      changeList('Fixed', u.changes && u.changes.fixed),
      !(u.changes && ((u.changes.new || []).length || (u.changes.fixed || []).length)) ? h('div', { class: 'dim' }, 'No change notes.') : null)));
  openModal({ title: `${app} updates`, wide: true, body, footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close') });
}
const changeList = (label, items) => (items && items.length ? h('div', { class: 'arr-changes' }, h('strong', {}, label), h('ul', {}, ...items.map((c) => h('li', {}, String(c))))) : null);

// Configure for download clients: qBittorrent categories, alternative speed
// schedule, seeding limits and every preference as JSON; SABnzbd categories;
// Transmission's alternative speed schedule and seeding limits.
import { h, mount, spinner, empty } from './ui.js';
import { registerConfigTypes, openConfigure, openConfigHistory, settingsRows, serviceOf, cfgTable } from './configureUI.js';
import { deepEqual } from './configure.js';

const changedKeys = (next, current) => Object.keys(next).filter((k) => !deepEqual(next[k], current[k]));
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj && k in obj).map((k) => [k, obj[k]]));

// ---------------------------------------------------------------- qBittorrent

const QB_SPEED = ['alt_dl_limit', 'alt_up_limit', 'scheduler_enabled', 'schedule_from_hour', 'schedule_from_min', 'schedule_to_hour', 'schedule_to_min', 'scheduler_days'];
const QB_SEED = ['max_ratio_enabled', 'max_ratio', 'max_seeding_time_enabled', 'max_seeding_time', 'max_inactive_seeding_time_enabled', 'max_inactive_seeding_time', 'max_ratio_act'];
const QB_DAYS = [[0, 'Every day'], [1, 'Weekdays'], [2, 'Weekends'], [3, 'Monday'], [4, 'Tuesday'], [5, 'Wednesday'], [6, 'Thursday'], [7, 'Friday'], [8, 'Saturday'], [9, 'Sunday']];
const QB_ACT = [[0, 'Stop (pause) the torrent'], [1, 'Remove the torrent'], [3, 'Remove the torrent and its files'], [2, 'Turn on super seeding']];

// A time set as two fields (hour and minute).
function hourMinute(kit, hourPath, minPath, label) {
  if (!kit.has(hourPath)) return null;
  const hh = Number(kit.val(hourPath)) || 0; const mm = Number(kit.val(minPath)) || 0;
  const input = h('input', { class: 'input cfg-time', type: 'time', value: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` });
  input.addEventListener('input', () => {
    const m = /^(\d{1,2}):(\d{2})/.exec(input.value);
    if (m) { kit.set(hourPath, Number(m[1])); kit.set(minPath, Number(m[2])); }
  });
  return h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, label), h('span', { class: 'cfg-control' }, input));
}

function qbPrefs(ctx, svc, id, keys, label, form, intro) {
  const qb = ctx.api.qbit(svc.key);
  return {
    service: svc.key, id, label, intro,
    read: async () => { const all = await qb.get('app/preferences'); return keys ? pick(all, keys) : all; },
    // qBittorrent takes just the preferences that change.
    write: (next, current) => {
      const keysChanged = changedKeys(next, current);
      return keysChanged.length ? qb.post('app/setPreferences', { json: JSON.stringify(pick(next, keysChanged)) }) : null;
    },
    form,
  };
}

const qbSpeedForm = (kit) => h('div', {},
  kit.section('Alternative speed limits',
    kit.number(['alt_dl_limit'], 'Download', { unit: 'KiB/s', scale: 1024, min: 0, hint: '0 means no limit.' }),
    kit.number(['alt_up_limit'], 'Upload', { unit: 'KiB/s', scale: 1024, min: 0 })),
  kit.section('Schedule',
    kit.toggle(['scheduler_enabled'], 'Use them on a schedule'),
    hourMinute(kit, ['schedule_from_hour'], ['schedule_from_min'], 'From'),
    hourMinute(kit, ['schedule_to_hour'], ['schedule_to_min'], 'To'),
    kit.select(['scheduler_days'], 'On', QB_DAYS)));

const qbSeedForm = (kit) => h('div', {},
  kit.section('When a torrent has seeded enough',
    kit.toggle(['max_ratio_enabled'], 'Stop at a ratio'),
    kit.number(['max_ratio'], 'Ratio', { step: 0.1, min: 0 }),
    kit.toggle(['max_seeding_time_enabled'], 'Stop after seeding for'),
    kit.number(['max_seeding_time'], 'Seeding time', { unit: 'minutes', min: 0 }),
    kit.toggle(['max_inactive_seeding_time_enabled'], 'Stop after inactive for'),
    kit.number(['max_inactive_seeding_time'], 'Inactive time', { unit: 'minutes', min: 0 }),
    kit.select(['max_ratio_act'], 'Then', QB_ACT)),
  kit.note('Sonarr and Radarr can set their own seeding goals per indexer; those are applied per torrent on top of these.'));

// Categories: { name: { name, savePath } }. qBittorrent has no rename, so a
// new name is a new category.
function qbCategories(ctx, svc) {
  const qb = ctx.api.qbit(svc.key);
  return {
    service: svc.key, id: 'categories', label: 'Categories', noJson: true,
    intro: 'Sonarr and Radarr send downloads with their category; a save path puts them in their own folder. Removing a category leaves its torrents without one.',
    read: () => qb.get('torrents/categories'),
    async write(next, current) {
      const removed = Object.keys(current).filter((k) => !(k in next));
      for (const [name, c] of Object.entries(next)) {
        if (!(name in current)) await qb.post('torrents/createCategory', { category: name, savePath: c.savePath || '' });
        else if (!deepEqual(c, current[name])) await qb.post('torrents/editCategory', { category: name, savePath: c.savePath || '' });
      }
      if (removed.length) await qb.post('torrents/removeCategories', { categories: removed.join('\n') });
    },
    form: (kit, draft) => {
      const newName = h('input', { class: 'input', placeholder: 'New category', 'aria-label': 'New category name', spellcheck: 'false', autocapitalize: 'off' });
      const add = () => {
        const name = newName.value.trim();
        if (!name || name in draft) return;
        kit.change((d) => ({ ...d, [name]: { name, savePath: '' } }));
      };
      newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      return h('div', {},
        cfgTable(['Category', 'Save path', ''], Object.keys(draft || {}).sort().map((name) => [
          h('span', { class: 'cfg-table-name' }, name),
          kit.text([name, 'savePath'], `${name}: save path`, { bare: true, mono: true, placeholder: 'default folder' }),
          h('button', { class: 'btn sm', type: 'button', onclick: () => kit.change((d) => { delete d[name]; return d; }) }, 'Remove'),
        ]), { cls: 'cfg-cols-3' }),
        h('div', { class: 'cfg-row-tail' }, newName, h('button', { class: 'btn sm', type: 'button', onclick: add }, '+ Add')));
    },
  };
}

// ---------------------------------------------------------------- SABnzbd

const SAB_PP = [['', 'Default'], ['0', 'Download only'], ['1', '+ Repair'], ['2', '+ Unpack'], ['3', '+ Delete']];
const SAB_PRIORITY = [[-100, 'Default'], [-2, 'Paused'], [-1, 'Low'], [0, 'Normal'], [1, 'High'], [2, 'Force']];
const SAB_FIELDS = ['dir', 'pp', 'script', 'priority', 'newzbin', 'order'];

// SABnzbd's categories as { name: {…} }; the "*" category is the default for all.
function sabCategories(ctx, svc) {
  const call = (params) => ctx.api.sab(svc.key, params);
  const check = (r) => { if (r && r.status === false) throw new Error(r.error || 'SABnzbd refused the change'); return r; };
  return {
    service: svc.key, id: 'categories', label: 'Categories', noJson: true,
    intro: 'Folders are relative to SABnzbd’s completed downloads folder unless they start with /. The * category is the default for everything.',
    async read() {
      const r = await call({ mode: 'get_config', section: 'categories' });
      const list = (r && r.config && r.config.categories) || [];
      return Object.fromEntries(list.map((c) => [c.name, { ...c, priority: Number(c.priority ?? -100), pp: c.pp == null ? '' : String(c.pp) }]));
    },
    async write(next, current) {
      for (const [name, c] of Object.entries(next)) {
        if (name in current && deepEqual(c, current[name])) continue;
        check(await call({ mode: 'set_config', section: 'categories', keyword: name, ...pick(c, SAB_FIELDS.filter((k) => c[k] !== undefined && c[k] !== null)) }));
      }
      for (const name of Object.keys(current)) if (!(name in next) && name !== '*') check(await call({ mode: 'del_config', section: 'categories', keyword: name }));
    },
    form: (kit, draft) => {
      const newName = h('input', { class: 'input', placeholder: 'New category', 'aria-label': 'New category name', spellcheck: 'false', autocapitalize: 'off' });
      const add = () => {
        const name = newName.value.trim().toLowerCase();
        if (!name || name in draft) return;
        kit.change((d) => ({ ...d, [name]: { name, order: Object.keys(d).length, pp: '', script: 'Default', dir: '', newzbin: '', priority: -100 } }));
      };
      newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      return h('div', {},
        cfgTable(['Category', 'Folder', 'Processing', 'Priority', ''], Object.keys(draft || {}).map((name) => [
          h('span', { class: 'cfg-table-name' }, name === '*' ? '* (default)' : name),
          kit.text([name, 'dir'], `${name}: folder`, { bare: true, mono: true }),
          kit.select([name, 'pp'], `${name}: processing`, SAB_PP, { bare: true }),
          kit.select([name, 'priority'], `${name}: priority`, SAB_PRIORITY, { bare: true }),
          name === '*' ? h('span', {}) : h('button', { class: 'btn sm', type: 'button', onclick: () => kit.change((d) => { delete d[name]; return d; }) }, 'Remove'),
        ]), { cls: 'cfg-cols-5 cfg-sab' }),
        h('div', { class: 'cfg-row-tail' }, newName, h('button', { class: 'btn sm', type: 'button', onclick: add }, '+ Add')));
    },
  };
}

// ---------------------------------------------------------------- Transmission

const TR_SPEED = ['alt-speed-down', 'alt-speed-up', 'alt-speed-time-enabled', 'alt-speed-time-begin', 'alt-speed-time-end', 'alt-speed-time-day'];
const TR_SEED = ['seedRatioLimited', 'seedRatioLimit', 'idle-seeding-limit-enabled', 'idle-seeding-limit'];
// Days are a bit mask from Sunday (1) to Saturday (64).
const TR_DAYS = [[127, 'Every day'], [62, 'Weekdays'], [65, 'Weekends'], [2, 'Monday'], [4, 'Tuesday'], [8, 'Wednesday'], [16, 'Thursday'], [32, 'Friday'], [64, 'Saturday'], [1, 'Sunday']];

function trSession(ctx, svc, id, keys, label, form) {
  const rpc = ctx.api.transmission(svc.key);
  return {
    service: svc.key, id, label,
    read: async () => pick(await rpc.call('session-get', { fields: keys }), keys),
    write: (next, current) => {
      const keysChanged = changedKeys(next, current);
      return keysChanged.length ? rpc.call('session-set', pick(next, keysChanged)) : null;
    },
    form,
  };
}

const trSpeedForm = (kit) => h('div', {},
  kit.section('Alternative speed limits',
    kit.number(['alt-speed-down'], 'Download', { unit: 'kB/s', min: 0 }),
    kit.number(['alt-speed-up'], 'Upload', { unit: 'kB/s', min: 0 })),
  kit.section('Schedule',
    kit.toggle(['alt-speed-time-enabled'], 'Use them on a schedule'),
    kit.time(['alt-speed-time-begin'], 'From'),
    kit.time(['alt-speed-time-end'], 'To'),
    kit.select(['alt-speed-time-day'], 'On', TR_DAYS)));

const trSeedForm = (kit) => h('div', {},
  kit.section('When a torrent has seeded enough',
    kit.toggle(['seedRatioLimited'], 'Stop at a ratio'),
    kit.number(['seedRatioLimit'], 'Ratio', { step: 0.1, min: 0 }),
    kit.toggle(['idle-seeding-limit-enabled'], 'Stop when idle for'),
    kit.number(['idle-seeding-limit'], 'Idle time', { unit: 'minutes', min: 0 })));

// ---------------------------------------------------------------- registration + page sections

function clientFactory(ctx, key, id) {
  const svc = serviceOf(ctx, key);
  if (svc.type === 'qbittorrent') {
    if (id === 'categories') return qbCategories(ctx, svc);
    if (id === 'speedschedule') return qbPrefs(ctx, svc, id, QB_SPEED, 'Alternative speed schedule', qbSpeedForm);
    if (id === 'seeding') return qbPrefs(ctx, svc, id, QB_SEED, 'Seeding limits', qbSeedForm);
    if (id === 'preferences') return { ...qbPrefs(ctx, svc, id, null, 'All preferences', null), intro: 'Every qBittorrent preference. Only the ones you change are sent.' };
  }
  if (svc.type === 'sabnzbd' && id === 'categories') return sabCategories(ctx, svc);
  if (svc.type === 'transmission') {
    if (id === 'speedschedule') return trSession(ctx, svc, id, TR_SPEED, 'Alternative speed schedule', trSpeedForm);
    if (id === 'seeding') return trSession(ctx, svc, id, TR_SEED, 'Seeding limits', trSeedForm);
  }
  return null;
}
registerConfigTypes(['qbittorrent', 'sabnzbd', 'transmission'], clientFactory);

const ROWS = {
  qbittorrent: [
    ['categories', 'Categories', 'Save paths for the categories Sonarr and Radarr use'],
    ['speedschedule', 'Alternative speed schedule', 'Slower limits, and when they switch on'],
    ['seeding', 'Seeding limits', 'When torrents stop seeding, and what happens then'],
    ['preferences', 'Anything else', 'Every preference, edited as JSON with the same review and undo', 'Choose…'],
  ],
  sabnzbd: [['categories', 'Categories', 'Folders, processing and priority for each category']],
  transmission: [
    ['speedschedule', 'Alternative speed schedule', 'Slower limits, and when they switch on'],
    ['seeding', 'Seeding limits', 'When torrents stop seeding'],
  ],
};

export const clientHasSettings = (svc) => !!ROWS[svc.type];

/** A download client's Settings tab (admins). */
export function tabClientSettings(root, ctx) {
  const svc = ctx.service;
  const rows = ROWS[svc.type] || [];
  if (!rows.length) { mount(root, empty('', 'Nothing to configure here yet')); return; }
  mount(root, spinner());
  const open = (id) => { const r = clientFactory(ctx, svc.key, id); if (r) openConfigure(ctx, r); };
  mount(root,
    h('div', { class: 'section-title cfg-section-head' }, h('span', {}, 'Settings'), h('span', { class: 'cfg-spacer' }),
      h('button', { class: 'btn sm', type: 'button', onclick: () => openConfigHistory(ctx, { service: svc.key }) }, 'History')),
    settingsRows(rows.map(([id, title, sub, label = 'Edit']) => ({ title, sub, actions: [[label, () => open(id)]] }))));
}

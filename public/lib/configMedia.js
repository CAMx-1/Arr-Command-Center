// Configure for media servers. Jellyfin and Emby: user permissions, library
// options, scheduled task times and the server configuration as JSON. Plex:
// library settings and the maintenance window (through the server, which
// keeps the Plex token).
import { h, mount, spinner, empty, fmtRelative } from './ui.js';
import { registerConfigTypes, openConfigure, openConfigHistory, settingsRows, serviceOf } from './configureUI.js';
import { deepEqual } from './configure.js';

const TICKS_PER_MINUTE = 600000000;
const TICKS_PER_HOUR = 60 * TICKS_PER_MINUTE;

// ---------------------------------------------------------------- Jellyfin / Emby

function userPolicy(ctx, svc, userId) {
  const ms = ctx.api.mediaServer(svc.key);
  let folders = []; let userName = '';
  return {
    service: svc.key, id: `policy:${userId}`, label: 'User permissions', target: { userId },
    async read() {
      const [user, mf] = await Promise.all([ms.get(`Users/${encodeURIComponent(userId)}`), ms.get('Library/MediaFolders?IsHidden=false').catch(() => null)]);
      userName = (user && user.Name) || '';
      folders = ((mf && mf.Items) || []).map((f) => ({ id: f.Id, guid: f.Guid, name: f.Name }));
      if (!user || !user.Policy) throw new Error('This user has no permissions to edit');
      return user.Policy;
    },
    write: (next) => ms.post(`Users/${encodeURIComponent(userId)}/Policy`, next),
    get intro() { return userName ? `Permissions for ${userName}.` : undefined; },
    form(kit, draft) {
      const all = !!draft.EnableAllFolders;
      const enabled = new Set(draft.EnabledFolders || []);
      const allBox = h('input', { type: 'checkbox', role: 'switch', checked: all ? 'checked' : null, 'aria-label': 'All libraries' });
      allBox.addEventListener('change', () => kit.change((d) => ({ ...d, EnableAllFolders: allBox.checked })));
      const folderBoxes = folders.map((f) => {
        const key = enabled.has(f.id) ? f.id : enabled.has(f.guid) ? f.guid : f.id;
        const box = h('input', { type: 'checkbox', checked: enabled.has(f.id) || enabled.has(f.guid) ? 'checked' : null, disabled: all ? 'disabled' : null });
        box.addEventListener('change', () => {
          const cur = new Set(kit.val(['EnabledFolders']) || []);
          if (box.checked) cur.add(key); else { cur.delete(f.id); cur.delete(f.guid); }
          kit.set(['EnabledFolders'], [...cur]);
        });
        return h('label', { class: 'cfg-check' }, box, h('span', {}, f.name));
      });
      return h('div', {},
        kit.section('Account',
          kit.toggle(['IsAdministrator'], 'Administrator', { hint: 'Can change every setting of the server.' }),
          kit.toggle(['IsDisabled'], 'Disabled', { hint: 'Can’t sign in.' }),
          kit.toggle(['IsHidden'], 'Hidden from the sign-in screen'),
          kit.number(['LoginAttemptsBeforeLockout'], 'Lock after failed sign-ins', { min: -1, hint: '0 uses the default; -1 never locks.' })),
        kit.section('Libraries',
          kit.has(['EnableAllFolders']) ? h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, 'All libraries'), h('span', { class: 'cfg-control' }, h('span', { class: 'pw-toggle' }, allBox))) : null,
          folders.length && kit.has(['EnabledFolders']) ? h('div', { class: 'cfg-checks' }, ...folderBoxes) : null),
        kit.section('Playback',
          kit.toggle(['EnableMediaPlayback'], 'Play media'),
          kit.toggle(['EnableAudioPlaybackTranscoding'], 'Transcode audio'),
          kit.toggle(['EnableVideoPlaybackTranscoding'], 'Transcode video'),
          kit.toggle(['EnablePlaybackRemuxing'], 'Remux when needed'),
          kit.toggle(['ForceRemoteSourceTranscoding'], 'Always transcode away from home'),
          kit.number(['RemoteClientBitrateLimit'], 'Bitrate away from home', { unit: 'Mbps', scale: 1000000, step: 0.5, min: 0, hint: '0 means no limit.' }),
          kit.number(['MaxActiveSessions'], 'Streams at once', { min: 0, hint: '0 means no limit.' }),
          kit.select(['SyncPlayAccess'], 'SyncPlay', [['CreateAndJoinGroups', 'Create and join groups'], ['JoinGroups', 'Join groups'], ['None', 'No']])),
        kit.section('Features',
          kit.toggle(['EnableRemoteAccess'], 'Use away from home'),
          kit.toggle(['EnableContentDownloading'], 'Download media'),
          kit.toggle(['EnableContentDeletion'], 'Delete media'),
          kit.toggle(['EnableSubtitleManagement'], 'Manage subtitles'),
          kit.toggle(['EnableSubtitleDownloading'], 'Download subtitles'),
          kit.toggle(['EnableCollectionManagement'], 'Manage collections'),
          kit.toggle(['EnableLiveTvAccess'], 'Live TV'),
          kit.toggle(['EnableLiveTvManagement'], 'Manage live TV'),
          kit.toggle(['EnableRemoteControlOfOtherUsers'], 'Control other people’s playback'),
          kit.toggle(['EnableSharedDeviceControl'], 'Control shared devices')));
    },
  };
}

const LIB_REFRESH = [[0, 'Never'], [30, 'Every 30 days'], [60, 'Every 60 days'], [90, 'Every 90 days']];
const EMBEDDED_SUBS = [['AllowAll', 'All'], ['AllowText', 'Text only'], ['AllowImage', 'Image only'], ['AllowNone', 'None']];

function libraryOptions(ctx, svc, itemId) {
  const ms = ctx.api.mediaServer(svc.key);
  let name = '';
  return {
    service: svc.key, id: `library:${itemId}`, label: 'Library options', target: { itemId },
    get intro() { return name ? `Options for the ${name} library.` : undefined; },
    async read() {
      const lib = ((await ms.get('Library/VirtualFolders')) || []).find((l) => l.ItemId === itemId);
      if (!lib) throw new Error('This library no longer exists');
      name = lib.Name || '';
      return lib.LibraryOptions || {};
    },
    write: (next) => ms.post('Library/VirtualFolders/LibraryOptions', { Id: itemId, LibraryOptions: next }),
    form: (kit) => h('div', {},
      kit.section('Scanning',
        kit.toggle(['EnableRealtimeMonitor'], 'Watch folders for changes'),
        kit.select(['AutomaticRefreshIntervalDays'], 'Refresh metadata', LIB_REFRESH),
        kit.toggle(['EnableInternetProviders'], 'Download metadata from the internet'),
        kit.toggle(['EnableAutomaticSeriesGrouping'], 'Merge series spread over folders'),
        kit.text(['SeasonZeroDisplayName'], 'Specials season name'),
        kit.toggle(['EnablePhotos'], 'Show photos')),
      kit.section('Metadata',
        kit.text(['PreferredMetadataLanguage'], 'Language', { hint: 'Two letters, for example en. Empty uses the server default.' }),
        kit.text(['MetadataCountryCode'], 'Country', { hint: 'For ratings and release dates, for example US.' }),
        kit.toggle(['SaveLocalMetadata'], 'Save artwork and details next to the media'),
        kit.toggle(['EnableEmbeddedTitles'], 'Use embedded titles'),
        kit.toggle(['EnableEmbeddedEpisodeInfos'], 'Use embedded episode details')),
      kit.section('Images',
        kit.toggle(['EnableChapterImageExtraction'], 'Chapter images'),
        kit.toggle(['ExtractChapterImagesDuringLibraryScan'], 'Make chapter images while scanning'),
        kit.toggle(['EnableTrickplayImageExtraction'], 'Trickplay previews'),
        kit.toggle(['ExtractTrickplayImagesDuringLibraryScan'], 'Make trickplay previews while scanning')),
      kit.section('Subtitles',
        kit.select(['AllowEmbeddedSubtitles'], 'Embedded subtitles', EMBEDDED_SUBS),
        kit.textarea(['SubtitleDownloadLanguages'], 'Download languages', { list: true, rows: 2, hint: 'One three-letter code a line, for example eng.' }),
        kit.toggle(['RequirePerfectSubtitleMatch'], 'Only perfect matches'),
        kit.toggle(['SkipSubtitlesIfEmbeddedSubtitlesPresent'], 'Skip when the video has subtitles'),
        kit.toggle(['SkipSubtitlesIfAudioTrackMatches'], 'Skip when the audio is in that language'),
        kit.toggle(['SaveSubtitlesWithMedia'], 'Save subtitles next to the media'))),
  };
}

const TRIGGER_TYPES = [['DailyTrigger', 'Every day at'], ['WeeklyTrigger', 'Every week on'], ['IntervalTrigger', 'Every'], ['StartupTrigger', 'When the server starts']];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => [d, d]);
const INTERVALS = [[15, '15 minutes'], [30, '30 minutes'], [60, 'hour'], [120, '2 hours'], [180, '3 hours'], [240, '4 hours'], [360, '6 hours'], [480, '8 hours'], [720, '12 hours'], [1440, '24 hours']].map(([m, l]) => [m * TICKS_PER_MINUTE, l]);

export function triggerText(t) {
  const at = (ticks) => { const m = Math.round((Number(ticks) || 0) / TICKS_PER_MINUTE); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  if (t.Type === 'DailyTrigger') return `Every day at ${at(t.TimeOfDayTicks)}`;
  if (t.Type === 'WeeklyTrigger') return `${t.DayOfWeek || 'Weekly'} at ${at(t.TimeOfDayTicks)}`;
  if (t.Type === 'IntervalTrigger') { const m = Math.round((Number(t.IntervalTicks) || 0) / TICKS_PER_MINUTE); return `Every ${m % 60 ? `${m} minutes` : m === 60 ? 'hour' : `${m / 60} hours`}`; }
  if (t.Type === 'StartupTrigger') return 'When the server starts';
  return t.Type || 'Trigger';
}

function taskTriggers(ctx, svc, taskId) {
  const ms = ctx.api.mediaServer(svc.key);
  let name = '';
  return {
    service: svc.key, id: `tasks:${taskId}`, label: 'Task times', target: { taskId },
    get intro() { return name ? `When “${name}” runs.` : undefined; },
    async read() {
      const task = await ms.get(`ScheduledTasks/${encodeURIComponent(taskId)}`);
      name = (task && task.Name) || '';
      return (task && task.Triggers) || [];
    },
    write: (next) => ms.post(`ScheduledTasks/${encodeURIComponent(taskId)}/Triggers`, next),
    form(kit, draft) {
      const setType = (i, type) => kit.change((d) => {
        const keep = d[i].MaxRuntimeTicks;
        const base = { Type: type, ...(keep ? { MaxRuntimeTicks: keep } : {}) };
        if (type === 'DailyTrigger') d[i] = { ...base, TimeOfDayTicks: d[i].TimeOfDayTicks || 3 * TICKS_PER_HOUR };
        else if (type === 'WeeklyTrigger') d[i] = { ...base, DayOfWeek: d[i].DayOfWeek || 'Sunday', TimeOfDayTicks: d[i].TimeOfDayTicks || 3 * TICKS_PER_HOUR };
        else if (type === 'IntervalTrigger') d[i] = { ...base, IntervalTicks: d[i].IntervalTicks || 24 * TICKS_PER_HOUR };
        else d[i] = base;
        return d;
      });
      const row = (t, i) => {
        const type = h('select', { class: 'input', 'aria-label': 'When' }, ...TRIGGER_TYPES.map(([v, l]) => h('option', { value: v, selected: t.Type === v ? 'selected' : null }, l)));
        type.addEventListener('change', () => setType(i, type.value));
        const time = () => kit.time([i, 'TimeOfDayTicks'], 'Time', { bare: true, toMinutes: (v) => (Number(v) || 0) / TICKS_PER_MINUTE, fromMinutes: (m) => m * TICKS_PER_MINUTE });
        const parts = t.Type === 'WeeklyTrigger' ? [kit.select([i, 'DayOfWeek'], 'Day', DAYS, { bare: true }), time()]
          : t.Type === 'IntervalTrigger' ? [kit.select([i, 'IntervalTicks'], 'Interval', INTERVALS, { bare: true }), h('span', {})]
            : t.Type === 'DailyTrigger' ? [time(), h('span', {})] : [h('span', {}), h('span', {})];
        return h('div', { class: 'cfg-table-row' },
          type, ...parts,
          h('button', { class: 'btn sm', type: 'button', onclick: () => kit.change((d) => d.filter((_, j) => j !== i)) }, 'Remove'));
      };
      return h('div', {},
        draft.length ? h('div', { class: 'cfg-table cfg-cols-4' }, ...draft.map(row)) : h('p', { class: 'dim cfg-note' }, 'No times: the task only runs when you start it.'),
        h('div', { class: 'cfg-row-tail' }, h('button', { class: 'btn sm', type: 'button', onclick: () => kit.change((d) => [...d, { Type: 'DailyTrigger', TimeOfDayTicks: 3 * TICKS_PER_HOUR }]) }, '+ Add a time')));
    },
  };
}

function serverConfiguration(ctx, svc) {
  const ms = ctx.api.mediaServer(svc.key);
  return {
    service: svc.key, id: 'json:System/Configuration', label: 'Server configuration',
    read: () => ms.get('System/Configuration'),
    write: (next) => ms.post('System/Configuration', next),
  };
}

function mediaFactory(ctx, key, id) {
  const svc = serviceOf(ctx, key);
  if (id.startsWith('policy:')) return userPolicy(ctx, svc, id.slice(7));
  if (id.startsWith('library:')) return libraryOptions(ctx, svc, id.slice(8));
  if (id.startsWith('tasks:')) return taskTriggers(ctx, svc, id.slice(6));
  if (id === 'json:System/Configuration') return serverConfiguration(ctx, svc);
  return null;
}
registerConfigTypes(['jellyfin', 'emby'], mediaFactory);

/** Jellyfin/Emby Settings tab (admins). */
export async function tabMediaSettings(root, ctx) {
  const svc = ctx.service;
  const ms = ctx.api.mediaServer(svc.key);
  mount(root, spinner());
  let users; let libraries; let tasks;
  try {
    [users, libraries, tasks] = await Promise.all([ms.get('Users'), ms.get('Library/VirtualFolders'), ms.get('ScheduledTasks?IsHidden=false').catch(() => [])]);
  } catch (e) { mount(root, empty('⚠', `Couldn’t read ${svc.label}’s settings`, e.message)); return; }
  if (!root.isConnected) return;
  const reload = () => tabMediaSettings(root, ctx);
  const open = (id) => { const r = mediaFactory(ctx, svc.key, id); if (r) openConfigure(ctx, r, { onDone: reload }); };
  const perm = (u) => [u.Policy && u.Policy.IsAdministrator ? 'Administrator' : null, u.Policy && u.Policy.IsDisabled ? 'Disabled' : null,
    u.Policy && !u.Policy.EnableAllFolders ? `${(u.Policy.EnabledFolders || []).length} ${(u.Policy.EnabledFolders || []).length === 1 ? 'library' : 'libraries'}` : 'All libraries',
    u.Policy && u.Policy.EnableRemoteAccess === false ? 'Home only' : null].filter(Boolean).join(' · ');
  const byCategory = new Map();
  for (const t of tasks || []) { const c = t.Category || 'Other'; if (!byCategory.has(c)) byCategory.set(c, []); byCategory.get(c).push(t); }
  mount(root,
    h('div', { class: 'section-title cfg-section-head' }, h('span', {}, 'Users'), h('span', { class: 'cfg-spacer' }),
      h('button', { class: 'btn sm', type: 'button', onclick: () => openConfigHistory(ctx, { service: svc.key }) }, 'History')),
    settingsRows((users || []).map((u) => ({ title: u.Name, sub: perm(u), actions: [['Permissions', () => open(`policy:${u.Id}`)]] }))),
    h('div', { class: 'section-title' }, 'Libraries'),
    settingsRows((libraries || []).map((l) => ({ title: l.Name, sub: [l.CollectionType || 'mixed', ...(l.Locations || [])].join(' · '), actions: [['Options', () => open(`library:${l.ItemId}`)]] }))),
    h('div', { class: 'section-title' }, 'Scheduled tasks'),
    ...[...byCategory.entries()].map(([cat, list]) => h('div', { class: 'cfg-task-group' },
      h('div', { class: 'cfg-subhead dim' }, cat),
      settingsRows(list.map((t) => ({
        title: t.Name,
        sub: [(t.Triggers || []).map(triggerText).join(', ') || 'Only when started', t.LastExecutionResult && t.LastExecutionResult.EndTimeUtc ? `last ran ${fmtRelative(t.LastExecutionResult.EndTimeUtc)}` : null].filter(Boolean).join(' · '),
        actions: [['Times', () => open(`tasks:${t.Id}`)]],
      }))))),
    h('div', { class: 'section-title' }, 'Server'),
    settingsRows([{ title: 'Server configuration', sub: 'Everything else, edited as JSON with the same review and undo', actions: [['Edit…', () => open('json:System/Configuration')]] }]));
}

// ---------------------------------------------------------------- Plex

// Plex settings: [{ id, label, summary, type, default, value, enumValues }].
const enumOptions = (s) => String(s.enumValues || '').split('|').filter(Boolean).map((pair) => {
  const i = pair.indexOf(':');
  const raw = i < 0 ? pair : pair.slice(0, i);
  const v = s.type === 'int' || s.type === 'double' ? Number(raw) : raw;
  return [v, i < 0 ? pair : pair.slice(i + 1)];
});

function plexField(kit, s) {
  const opts = { hint: s.summary || undefined };
  if (s.enumValues) return kit.select([s.id], s.label || s.id, enumOptions(s), opts);
  if (s.type === 'bool') return kit.toggle([s.id], s.label || s.id, opts);
  if (s.type === 'int' || s.type === 'double') return kit.number([s.id], s.label || s.id, { ...opts, step: s.type === 'double' ? 0.1 : 1 });
  return kit.text([s.id], s.label || s.id, opts);
}

function plexPrefs(ctx, svc, { id, label, url, intro, groups }) {
  let defs = [];
  const changed = (next, current) => Object.fromEntries(Object.keys(next).filter((k) => !deepEqual(next[k], current[k])).map((k) => [k, next[k]]));
  return {
    service: svc.key, id, label, intro,
    async read() {
      const d = await ctx.api.getJson(url);
      defs = d.settings || [];
      return Object.fromEntries(defs.map((s) => [s.id, s.value]));
    },
    write: (next, current) => ctx.api.sendJson(url, { values: changed(next, current) }, 'PUT'),
    names: () => (k) => ((defs.find((s) => s.id === k) || {}).label || ''),
    form: (kit) => h('div', {}, ...(groups ? groups(defs) : [['', defs]]).map(([title, list]) => (title ? kit.section(title, ...list.map((s) => plexField(kit, s))) : h('div', {}, ...list.map((s) => plexField(kit, s)))))),
  };
}

const plexLibrary = (ctx, svc, key) => plexPrefs(ctx, svc, {
  id: `plexlib:${key}`, label: 'Library settings', url: `/api/plex/prefs/library/${encodeURIComponent(key)}`,
  groups: (defs) => {
    const basic = defs.filter((s) => !s.advanced); const adv = defs.filter((s) => s.advanced);
    return [['Settings', basic], ['Advanced', adv]].filter(([, l]) => l.length);
  },
});

const plexButler = (ctx, svc) => plexPrefs(ctx, svc, {
  id: 'plexbutler', label: 'Maintenance window', url: '/api/plex/prefs/server',
  intro: 'Plex runs its scheduled tasks between these hours, in the server’s time zone.',
  groups: (defs) => [['When', defs.filter((s) => /^Butler(Start|End)Hour$/.test(s.id))], ['Tasks', defs.filter((s) => !/^Butler(Start|End)Hour$/.test(s.id))]].filter(([, l]) => l.length),
});

function plexFactory(ctx, key, id) {
  const svc = serviceOf(ctx, key);
  if (id.startsWith('plexlib:')) return plexLibrary(ctx, svc, id.slice(8));
  if (id === 'plexbutler') return plexButler(ctx, svc);
  return null;
}
registerConfigTypes(['plex'], plexFactory);

export function openPlexSetting(ctx, svc, id, { onDone } = {}) {
  const r = plexFactory(ctx, svc.key, id);
  if (r) openConfigure(ctx, r, { onDone });
}

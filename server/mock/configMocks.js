// Demo (MOCK=1) settings for Configure: what each app returns for the
// settings Arr Command Center can change, and saving them back. Mounted by
// the mock apps in mockServices.js and integrationMocks.js.
import express from 'express';

const nextId = (list, key = 'id') => Math.max(0, ...list.map((x) => Number(x[key]) || 0)) + 1;
const notFound = (res) => res.status(404).json({ message: 'NotFound' });

// ---------------------------------------------------------------- Sonarr / Radarr

const MM_TV = {
  autoUnmonitorPreviouslyDownloadedEpisodes: false, downloadPropersAndRepacks: 'preferAndUpgrade', createEmptySeriesFolders: false, deleteEmptyFolders: false,
  fileDate: 'none', setPermissionsLinux: false, chmodFolder: '755', chownGroup: '', episodeTitleRequired: 'always', skipFreeSpaceCheckWhenImporting: false,
  minimumFreeSpaceWhenImporting: 100, useScriptImport: false, scriptImportPath: '', importExtraFiles: true, extraFileExtensions: 'srt,nfo', enableMediaInfo: true,
};
const MM_MOVIE = {
  autoUnmonitorPreviouslyDownloadedMovies: false, downloadPropersAndRepacks: 'preferAndUpgrade', createEmptyMovieFolders: false, deleteEmptyFolders: false,
  fileDate: 'none', autoRenameFolders: false, pathsDefaultStatic: false, setPermissionsLinux: false, chmodFolder: '755', chownGroup: '', skipFreeSpaceCheckWhenImporting: false,
  minimumFreeSpaceWhenImporting: 100, useScriptImport: false, scriptImportPath: '', importExtraFiles: false, extraFileExtensions: 'srt', enableMediaInfo: true,
};
/** The fields a real media management config has, without changing the ones the demo already sets. */
export const mediaManagementDefaults = (kind) => ({ ...(kind === 'series' ? MM_TV : MM_MOVIE) });

// A rough version of Sonarr/Radarr's custom format matching, for the release tester.
function formatMatches(f, title, group) {
  const test = (sp) => {
    const v = ((sp.fields || []).find((x) => x.name === 'value') || {}).value;
    let hit = false;
    try {
      if (sp.implementation === 'ReleaseTitleSpecification') hit = new RegExp(v, 'i').test(title);
      else if (sp.implementation === 'ReleaseGroupSpecification') hit = !!group && new RegExp(v, 'i').test(group);
    } catch { hit = false; }
    return sp.negate ? !hit : hit;
  };
  // Only title and group conditions are modelled; others are left out.
  const specs = (f.specifications || []).filter((sp) => /^Release(Title|Group)Specification$/.test(sp.implementation));
  if (!specs.length) return false;
  const required = specs.filter((s) => s.required); const optional = specs.filter((s) => !s.required);
  return required.every(test) && (!optional.length || optional.some(test));
}

const QUALITIES = [
  [/2160p/i, /blu-?ray|uhd/i, { id: 19, name: 'Bluray-2160p', source: 'bluray', resolution: 2160 }],
  [/2160p/i, null, { id: 18, name: 'WEBDL-2160p', source: 'web', resolution: 2160 }],
  [/1080p/i, /blu-?ray/i, { id: 7, name: 'Bluray-1080p', source: 'bluray', resolution: 1080 }],
  [/1080p/i, /hdtv/i, { id: 9, name: 'HDTV-1080p', source: 'television', resolution: 1080 }],
  [/1080p/i, null, { id: 3, name: 'WEBDL-1080p', source: 'web', resolution: 1080 }],
  [/720p/i, /hdtv/i, { id: 4, name: 'HDTV-720p', source: 'television', resolution: 720 }],
  [/720p/i, null, { id: 5, name: 'WEBDL-720p', source: 'web', resolution: 720 }],
  [/\b(cam|hdts|ts)\b/i, null, { id: 24, name: 'CAM', source: 'cam', resolution: 480 }],
];
const qualityOf = (t) => (QUALITIES.find(([r, s]) => r.test(t) && (!s || s.test(t))) || [null, null, { id: 1, name: 'SDTV', source: 'television', resolution: 480 }])[2];
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Fuller /parse for the release tester; `base` is what the app's old mock returned. */
export function parseRelease(kind, title, { formats, library }) {
  const name = String(title).replace(/\.(mkv|mp4|avi)$/i, '');
  const group = (/-([A-Za-z0-9]+)$/.exec(name) || [])[1] || null;
  const quality = { quality: qualityOf(name), revision: { version: /\bproper|repack\b/i.test(name) ? 2 : 1, real: 0, isRepack: /\brepack\b/i.test(name) } };
  const customFormats = (formats || []).filter((f) => formatMatches(f, name, group)).map((f) => ({ id: f.id, name: f.name }));
  const languages = [{ id: 1, name: /\b(french|vff|truefrench)\b/i.test(name) ? 'French' : 'English' }];
  if (kind === 'series') {
    const m = /^(.*?)[. _-]+S(\d{1,2})(?:E(\d{1,3}))?/i.exec(name);
    if (!m) return null;
    const seriesTitle = m[1].replace(/[._]/g, ' ').trim();
    const series = (library() || []).find((s) => words(s.title) === words(seriesTitle)) || null;
    return {
      title, parsedEpisodeInfo: { seriesTitle, seasonNumber: Number(m[2]), episodeNumbers: m[3] ? [Number(m[3])] : [], fullSeason: !m[3], quality, releaseGroup: group && !/^(DL|RIP)$/i.test(group) ? group : null, languages },
      series: series ? { id: series.id, title: series.title, year: series.year } : null, episodes: [], customFormats, customFormatScore: 0, languages,
    };
  }
  const m = /^(.*?)[. _(]+((?:19|20)\d{2})\b/.exec(name);
  if (!m) return null;
  const movieTitle = m[1].replace(/[._]/g, ' ').trim();
  const movie = (library() || []).find((x) => words(x.title) === words(movieTitle) || (x.year === Number(m[2]) && words(x.title).startsWith(words(movieTitle)))) || null;
  return {
    title, parsedMovieInfo: { movieTitles: [movieTitle], year: Number(m[2]), quality, releaseGroup: group, languages, edition: /\b(extended|director'?s cut|imax)\b/i.exec(name)?.[1] || '' },
    movie: movie ? { id: movie.id, title: movie.title, year: movie.year } : null, customFormats, customFormatScore: 0, languages,
  };
}

/** Settings routes shared by the Sonarr and Radarr mocks. */
export function mountArrConfigMock(app, { kind, variant }) {
  const v = 'v3';
  // Quality profiles and custom formats: create and delete (edits are in mountArrLibraryExtras).
  app.post(`/api/${v}/qualityprofile`, (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) return res.status(400).json([{ propertyName: 'Name', errorMessage: "'Name' must not be empty." }]);
    if (app.locals.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) return res.status(400).json([{ propertyName: 'Name', errorMessage: 'Must be unique' }]);
    const ids = new Set((body.formatItems || []).map((fi) => fi.format));
    if (app.locals.formats.some((f) => !ids.has(f.id))) return res.status(400).json([{ propertyName: 'FormatItems', errorMessage: "All Custom Formats and no extra ones need to be present inside your Profile's Format Item list" }]);
    const p = { ...body, id: nextId(app.locals.profiles) };
    app.locals.profiles.push(p);
    res.status(201).json(p);
  });
  app.delete(`/api/${v}/qualityprofile/:id`, (req, res) => {
    const id = Number(req.params.id);
    if (!app.locals.profiles.some((p) => p.id === id)) return notFound(res);
    app.locals.profiles = app.locals.profiles.filter((p) => p.id !== id);
    res.json({});
  });
  app.delete(`/api/${v}/customformat/:id`, (req, res) => {
    const id = Number(req.params.id);
    if (!app.locals.formats.some((f) => f.id === id)) return notFound(res);
    app.locals.formats = app.locals.formats.filter((f) => f.id !== id);
    for (const p of app.locals.profiles) p.formatItems = (p.formatItems || []).filter((fi) => fi.format !== id);
    res.json({});
  });
  // General settings, for "Anything else". The API key and password are what Configure hides.
  const port = kind === 'series' ? 8989 : 7878;
  const host = { id: 1, bindAddress: '*', port, sslPort: port + 1, enableSsl: false, launchBrowser: false, authenticationMethod: 'forms', authenticationRequired: 'enabled', analyticsEnabled: false, username: 'admin', password: 'demo-password', logLevel: 'info', consoleLogLevel: '', branch: 'main', apiKey: 'MOCK_API_KEY', sslCertPath: '', sslCertPassword: '', urlBase: '', instanceName: variant === 'b' ? `${kind === 'series' ? 'Sonarr Anime' : 'Radarr 4K'}` : kind === 'series' ? 'Sonarr' : 'Radarr', updateAutomatically: false, updateMechanism: 'docker', backupFolder: 'Backups', backupInterval: 7, backupRetention: 28 };
  const ui = { id: 1, firstDayOfWeek: 1, calendarWeekColumnHeader: 'ddd M/D', shortDateFormat: 'MMM D YYYY', longDateFormat: 'dddd, MMMM D YYYY', timeFormat: 'h(:mm)a', showRelativeDates: true, enableColorImpairedMode: false, theme: 'auto', uiLanguage: 1 };
  const indexerCfg = { id: 1, minimumAge: 0, retention: 0, maximumSize: 0, rssSyncInterval: 15 };
  const singles = { host, ui, indexer: indexerCfg };
  // Like the real apps, saving General never changes the API key.
  for (const [name, obj] of Object.entries(singles)) {
    app.get(`/api/${v}/config/${name}`, (req, res) => res.json(obj));
    app.put([`/api/${v}/config/${name}`, `/api/${v}/config/${name}/:id`], (req, res) => { const { apiKey, ...body } = req.body || {}; Object.assign(obj, body, { id: 1 }); res.status(202).json(obj); });
  }
  const notifications = [{ id: 1, name: 'Discord', implementation: 'Discord', implementationName: 'Discord', onGrab: true, onDownload: true, onUpgrade: true, tags: [], fields: [{ name: 'webHookUrl', value: 'https://discord.com/api/webhooks/1/demo-secret' }, { name: 'username', value: 'Sonarr' }] }];
  app.get(`/api/${v}/notification`, (req, res) => res.json(notifications));
  app.put(`/api/${v}/notification/:id`, (req, res) => { const i = notifications.findIndex((n) => n.id === Number(req.params.id)); if (i < 0) return notFound(res); notifications[i] = { ...req.body, id: notifications[i].id }; res.status(202).json(notifications[i]); });
  for (const name of ['importlist', 'autotagging', 'metadata']) app.get(`/api/${v}/${name}`, (req, res) => res.json([]));
}

/** Quality sizes: save the whole list, or one at a time. */
export function mountQualitySizeMock(app, qualities) {
  for (const q of qualities) if (q.preferredSize === undefined) q.preferredSize = Math.round(((q.maxSize || 400) - (q.minSize || 0)) * 0.6 * 10) / 10;
  const save = (d) => {
    const q = qualities.find((x) => x.id === Number(d.id));
    if (!q) return false;
    for (const k of ['minSize', 'maxSize', 'preferredSize', 'title']) if (k in d) q[k] = d[k];
    return true;
  };
  app.put('/api/v3/qualitydefinition/update', (req, res) => {
    const list = Array.isArray(req.body) ? req.body : [];
    for (const d of list) {
      if (d.maxSize != null && d.minSize > d.maxSize) return res.status(400).json([{ propertyName: 'MinSize', errorMessage: `${d.title}: the smallest size is larger than the largest` }]);
    }
    list.forEach(save);
    res.status(202).json(qualities);
  });
  app.put('/api/v3/qualitydefinition/:id', (req, res) => (save({ ...req.body, id: req.params.id }) ? res.status(202).json(qualities.find((q) => q.id === Number(req.params.id))) : notFound(res)));
}

// ---------------------------------------------------------------- Prowlarr

export function mountProwlarrConfigMock(app, { indexers, apps }) {
  const profiles = [
    { id: 1, name: 'Standard', enableRss: true, enableAutomaticSearch: true, enableInteractiveSearch: true, minimumSeeders: 1 },
    { id: 2, name: 'Interactive only', enableRss: false, enableAutomaticSearch: false, enableInteractiveSearch: true, minimumSeeders: 3 },
  ];
  for (const ix of indexers) if (ix.appProfileId === undefined) ix.appProfileId = ix.protocol === 'torrent' && ix.id === 4 ? 2 : 1;
  for (const a of apps) {
    a.implementationName = a.implementationName || a.implementation;
    a.configContract = `${a.implementation}Settings`;
    if (!a.fields.some((f) => f.name === 'apiKey')) a.fields.push({ name: 'prowlarrUrl', value: 'http://prowlarr:9696' }, { name: 'apiKey', value: `demo-${a.implementation.toLowerCase()}-key-${a.id}` });
  }
  app.get('/api/v1/appprofile', (req, res) => res.json(profiles));
  app.put('/api/v1/appprofile/:id', (req, res) => {
    const i = profiles.findIndex((p) => p.id === Number(req.params.id));
    if (i < 0) return notFound(res);
    if (!String((req.body && req.body.name) || '').trim()) return res.status(400).json([{ propertyName: 'Name', errorMessage: "'Name' must not be empty." }]);
    profiles[i] = { ...req.body, id: profiles[i].id };
    res.status(202).json(profiles[i]);
  });
  app.get('/api/v1/applications/:id', (req, res) => { const a = apps.find((x) => x.id === Number(req.params.id)); return a ? res.json(a) : notFound(res); });
  app.put('/api/v1/applications/:id', (req, res) => {
    const i = apps.findIndex((x) => x.id === Number(req.params.id));
    if (i < 0) return notFound(res);
    if (!['disabled', 'addOnly', 'fullSync'].includes(req.body && req.body.syncLevel)) return res.status(400).json([{ propertyName: 'SyncLevel', errorMessage: 'Unknown sync level' }]);
    apps[i] = { ...req.body, id: apps[i].id };
    res.status(202).json(apps[i]);
  });
  const host = { id: 1, bindAddress: '*', port: 9696, enableSsl: false, authenticationMethod: 'forms', username: 'admin', password: 'demo-password', apiKey: 'MOCK_API_KEY', urlBase: '', instanceName: 'Prowlarr', logLevel: 'info', backupInterval: 7, backupRetention: 28 };
  const ui = { id: 1, firstDayOfWeek: 1, theme: 'auto', uiLanguage: 'en', showRelativeDates: true };
  for (const [name, obj] of Object.entries({ host, ui })) {
    app.get(`/api/v1/config/${name}`, (req, res) => res.json(obj));
    app.put([`/api/v1/config/${name}`, `/api/v1/config/${name}/:id`], (req, res) => { const { apiKey, ...body } = req.body || {}; Object.assign(obj, body, { id: 1 }); res.status(202).json(obj); });
  }
  for (const name of ['downloadclient', 'indexerproxy', 'notification']) app.get(`/api/v1/${name}`, (req, res) => res.json([]));
  app.get('/api/v1/tag', (req, res) => res.json([{ id: 1, label: 'anime' }]));
}

// ---------------------------------------------------------------- Bazarr

export function mountBazarrConfigMock(app, { profiles }) {
  app.post('/api/system/settings', express.urlencoded({ extended: false, limit: '256kb' }), (req, res) => {
    const raw = req.body && req.body['languages-profiles'];
    if (raw) {
      let list;
      try { list = JSON.parse(raw); } catch { return res.status(400).send('Bad languages-profiles'); }
      if (!Array.isArray(list) || list.some((p) => !p || typeof p.profileId !== 'number' || !String(p.name || '').trim())) return res.status(400).send('Every profile needs an id and a name');
      profiles.splice(0, profiles.length, ...list.map((p) => ({ profileId: p.profileId, name: p.name, cutoff: p.cutoff ?? null, items: p.items || [], mustContain: p.mustContain || [], mustNotContain: p.mustNotContain || [], originalFormat: p.originalFormat ?? false, tag: p.tag ?? null })));
    }
    res.status(204).end();
  });
}

// ---------------------------------------------------------------- qBittorrent

export const QBIT_PREFS = {
  save_path: '/downloads', temp_path_enabled: false, temp_path: '/downloads/incomplete', listen_port: 6881, upnp: false, dht: true, pex: true, lsd: true,
  max_connec: 500, max_connec_per_torrent: 100, max_uploads: 20, dl_limit: 0, up_limit: 0,
  alt_dl_limit: 5242880, alt_up_limit: 1048576, scheduler_enabled: true, schedule_from_hour: 8, schedule_from_min: 0, schedule_to_hour: 23, schedule_to_min: 0, scheduler_days: 1,
  max_ratio_enabled: true, max_ratio: 2, max_seeding_time_enabled: true, max_seeding_time: 10080, max_inactive_seeding_time_enabled: false, max_inactive_seeding_time: 1440, max_ratio_act: 0,
  queueing_enabled: true, max_active_downloads: 3, max_active_uploads: 3, max_active_torrents: 5,
  web_ui_username: 'admin', web_ui_port: 8080, proxy_type: 'None', proxy_ip: '', proxy_port: 8080, proxy_username: '', proxy_password: 'demo-proxy-secret',
};

export function mountQbitConfigMock(app, { getTorrents }) {
  const categories = {
    movies: { name: 'movies', savePath: '/downloads/movies' },
    tv: { name: 'tv', savePath: '/downloads/tv' },
    'radarr-4k': { name: 'radarr-4k', savePath: '/downloads/movies-4k' },
  };
  app.get('/api/v2/torrents/categories', (req, res) => res.json(categories));
  app.post('/api/v2/torrents/createCategory', (req, res) => {
    const name = String((req.body && req.body.category) || '').trim();
    if (!name || name in categories) return res.status(409).send('Category name is invalid or already exists');
    categories[name] = { name, savePath: String(req.body.savePath || '') };
    res.send('');
  });
  app.post('/api/v2/torrents/editCategory', (req, res) => {
    const name = String((req.body && req.body.category) || '');
    if (!(name in categories)) return res.status(409).send('Category does not exist');
    categories[name] = { ...categories[name], savePath: String(req.body.savePath || '') };
    res.send('');
  });
  app.post('/api/v2/torrents/removeCategories', (req, res) => {
    for (const name of String((req.body && req.body.categories) || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
      delete categories[name];
      for (const t of getTorrents()) if (t.category === name) t.category = '';
    }
    res.send('');
  });
}

// ---------------------------------------------------------------- SABnzbd

export const SAB_CATEGORIES = [
  { name: '*', order: 0, pp: '3', script: 'None', dir: '', newzbin: '', priority: 0 },
  { name: 'tv', order: 1, pp: '', script: 'Default', dir: 'tv', newzbin: '', priority: -100 },
  { name: 'movies', order: 2, pp: '', script: 'Default', dir: 'movies', newzbin: '', priority: -100 },
  { name: 'audio', order: 3, pp: '', script: 'Default', dir: 'audiobooks', newzbin: '', priority: -1 },
];

/** set_config / del_config for SABnzbd categories; returns null when it isn't one. */
export function sabCategoryCall(q, categories) {
  if (q.section !== 'categories') return null;
  const name = String(q.keyword || q.name || '').toLowerCase().trim();
  if (!name) return { status: false, error: 'Missing keyword' };
  if (q.mode === 'del_config') {
    if (name === '*') return { status: false, error: 'The default category can’t be deleted' };
    const i = categories.findIndex((c) => c.name === name);
    if (i >= 0) categories.splice(i, 1);
    return { status: true };
  }
  let cat = categories.find((c) => c.name === name);
  if (!cat) { cat = { name, order: categories.length, pp: '', script: 'Default', dir: '', newzbin: '', priority: -100 }; categories.push(cat); }
  for (const k of ['dir', 'pp', 'script', 'newzbin']) if (q[k] !== undefined) cat[k] = String(q[k]);
  for (const k of ['priority', 'order']) if (q[k] !== undefined) cat[k] = Number(q[k]);
  return { config: { categories: [cat] } };
}

// ---------------------------------------------------------------- Transmission

export const TRANSMISSION_SESSION = {
  'alt-speed-down': 500, 'alt-speed-up': 50, 'alt-speed-enabled': false, 'alt-speed-time-enabled': true, 'alt-speed-time-begin': 540, 'alt-speed-time-end': 1020, 'alt-speed-time-day': 62,
  seedRatioLimit: 2, seedRatioLimited: true, 'idle-seeding-limit': 30, 'idle-seeding-limit-enabled': false,
  'download-dir': '/downloads/complete', 'peer-port': 51413, 'encryption': 'preferred',
};

// ---------------------------------------------------------------- Jellyfin / Emby

export function mountMediaServerConfigMock(app, { kind, users }) {
  const isEmby = kind === 'emby';
  const policy = (admin) => ({
    IsAdministrator: admin, IsHidden: false, IsDisabled: false, EnableRemoteAccess: true, EnableMediaPlayback: true, EnableAudioPlaybackTranscoding: true,
    EnableVideoPlaybackTranscoding: admin, EnablePlaybackRemuxing: true, ForceRemoteSourceTranscoding: false, EnableContentDeletion: admin, EnableContentDownloading: true,
    EnableLiveTvAccess: true, EnableLiveTvManagement: admin, EnableRemoteControlOfOtherUsers: admin, EnableSharedDeviceControl: true, EnableAllFolders: admin,
    EnabledFolders: admin ? [] : [`${kind}-movies`], RemoteClientBitrateLimit: admin ? 0 : 8000000, MaxActiveSessions: admin ? 0 : 2, LoginAttemptsBeforeLockout: -1,
    ...(isEmby ? { EnableSubtitleDownloading: admin, EnableSubtitleManagement: admin } : { EnableCollectionManagement: admin, EnableSubtitleManagement: admin, SyncPlayAccess: 'CreateAndJoinGroups' }),
    AuthenticationProviderId: 'Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider', PasswordResetProviderId: 'Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider',
  });
  for (const u of users) u.Policy = { ...policy(!!(u.Policy && u.Policy.IsAdministrator)), ...(u.Policy || {}) };
  app.get('/Users/:id', (req, res) => { const u = users.find((x) => x.Id === req.params.id); return u ? res.json(u) : res.status(404).json({ error: 'User not found' }); });
  app.post('/Users/:id/Policy', (req, res) => {
    const u = users.find((x) => x.Id === req.params.id);
    if (!u) return res.status(404).json({ error: 'User not found' });
    const p = req.body || {};
    if (!isEmby && (!p.AuthenticationProviderId || !p.PasswordResetProviderId)) return res.status(400).json({ error: 'AuthenticationProviderId and PasswordResetProviderId are required' });
    if (u.Policy.IsAdministrator && !p.IsAdministrator && !users.some((x) => x !== u && x.Policy.IsAdministrator)) return res.status(400).json({ error: 'There must be at least one administrator' });
    u.Policy = { ...p };
    res.status(204).end();
  });
  app.get('/Library/MediaFolders', (req, res) => res.json({ Items: [{ Id: `${kind}-movies`, Guid: `${kind}-movies-guid`, Name: 'Movies', CollectionType: 'movies' }, { Id: `${kind}-tv`, Guid: `${kind}-tv-guid`, Name: 'TV Shows', CollectionType: 'tvshows' }], TotalRecordCount: 2 }));
  const options = {
    [`${kind}-movies`]: { EnableRealtimeMonitor: true, EnableChapterImageExtraction: false, ExtractChapterImagesDuringLibraryScan: false, EnableTrickplayImageExtraction: !isEmby, ExtractTrickplayImagesDuringLibraryScan: false, SaveLocalMetadata: false, EnableEmbeddedTitles: false, EnableEmbeddedEpisodeInfos: false, AutomaticRefreshIntervalDays: 30, PreferredMetadataLanguage: 'en', MetadataCountryCode: 'US', SeasonZeroDisplayName: 'Specials', AllowEmbeddedSubtitles: 'AllowAll', SubtitleDownloadLanguages: ['eng'], RequirePerfectSubtitleMatch: true, SkipSubtitlesIfEmbeddedSubtitlesPresent: true, SkipSubtitlesIfAudioTrackMatches: false, SaveSubtitlesWithMedia: true, PathInfos: [{ Path: '/media/movies' }], TypeOptions: [] },
    [`${kind}-tv`]: { EnableRealtimeMonitor: false, EnableChapterImageExtraction: false, ExtractChapterImagesDuringLibraryScan: false, EnableTrickplayImageExtraction: false, ExtractTrickplayImagesDuringLibraryScan: false, SaveLocalMetadata: true, EnableEmbeddedTitles: false, EnableEmbeddedEpisodeInfos: true, EnableAutomaticSeriesGrouping: true, AutomaticRefreshIntervalDays: 0, PreferredMetadataLanguage: '', MetadataCountryCode: '', SeasonZeroDisplayName: 'Specials', AllowEmbeddedSubtitles: 'AllowText', SubtitleDownloadLanguages: [], RequirePerfectSubtitleMatch: true, SkipSubtitlesIfEmbeddedSubtitlesPresent: false, SkipSubtitlesIfAudioTrackMatches: false, SaveSubtitlesWithMedia: true, PathInfos: [{ Path: '/media/tv' }], TypeOptions: [] },
  };
  app.locals.libraryOptions = options;
  app.post('/Library/VirtualFolders/LibraryOptions', (req, res) => {
    const id = req.body && req.body.Id;
    if (!options[id]) return res.status(404).json({ error: 'Library not found' });
    options[id] = { ...(req.body.LibraryOptions || {}) };
    res.status(204).end();
  });
  const T = 600000000;
  const tasks = [
    { Id: 'scan', Key: 'RefreshLibrary', Name: 'Scan media library', Category: 'Library', Description: 'Scans your media library for new files and refreshes metadata.', State: 'Idle', Triggers: [{ Type: 'IntervalTrigger', IntervalTicks: 12 * 60 * T }], LastExecutionResult: { EndTimeUtc: new Date(Date.now() - 3 * 3600000).toISOString(), Status: 'Completed' } },
    { Id: 'chapters', Key: 'RefreshChapterImages', Name: 'Extract chapter images', Category: 'Library', Description: 'Creates thumbnails for videos that have chapters.', State: 'Idle', Triggers: [{ Type: 'DailyTrigger', TimeOfDayTicks: 2 * 60 * T, MaxRuntimeTicks: 4 * 60 * T }], LastExecutionResult: { EndTimeUtc: new Date(Date.now() - 20 * 3600000).toISOString(), Status: 'Completed' } },
    { Id: 'cleanlogs', Key: 'CleanLogFiles', Name: 'Clean log directory', Category: 'Maintenance', Description: 'Deletes log files that are more than 3 days old.', State: 'Idle', Triggers: [{ Type: 'IntervalTrigger', IntervalTicks: 24 * 60 * T }] },
    { Id: 'optimize', Key: 'OptimizeDatabaseTask', Name: 'Optimize database', Category: 'Maintenance', Description: 'Compacts the database.', State: 'Idle', Triggers: [{ Type: 'WeeklyTrigger', DayOfWeek: 'Sunday', TimeOfDayTicks: 4 * 60 * T }] },
  ];
  app.get('/ScheduledTasks', (req, res) => res.json(tasks));
  app.get('/ScheduledTasks/:id', (req, res) => { const t = tasks.find((x) => x.Id === req.params.id); return t ? res.json(t) : res.status(404).json({ error: 'Task not found' }); });
  app.post('/ScheduledTasks/:id/Triggers', (req, res) => {
    const t = tasks.find((x) => x.Id === req.params.id);
    if (!t) return res.status(404).json({ error: 'Task not found' });
    if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Send a list of triggers' });
    t.Triggers = req.body;
    res.status(204).end();
  });
  const config = { ServerName: `${isEmby ? 'Emby' : 'Jellyfin'} Mock`, UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en', EnableMetrics: false, QuickConnectAvailable: !isEmby, LibraryScanFanoutConcurrency: 0, ParallelImageEncodingLimit: 0, LibraryMonitorDelay: 60, EnableFolderView: false, EnableGroupingIntoCollections: false, MaxResumePct: 90, MinResumePct: 5, MinResumeDurationSeconds: 300, RemoteClientBitrateLimit: 0, CachePath: '/cache', MetadataPath: '/config/metadata' };
  app.get('/System/Configuration', (req, res) => res.json(config));
  app.post('/System/Configuration', (req, res) => { Object.keys(config).forEach((k) => delete config[k]); Object.assign(config, req.body || {}); res.status(204).end(); });
  return { libraryOptionsFor: (id) => options[id] };
}

// ---------------------------------------------------------------- Plex

const plexSetting = (id, label, type, value, extra = {}) => ({ id, label, summary: extra.summary || '', type, default: extra.default ?? value, value, hidden: !!extra.hidden, advanced: !!extra.advanced, group: extra.group || '', enumValues: extra.enumValues || '' });
const HOURS = Array.from({ length: 24 }, (_, h) => `${h}:${h === 0 ? 'Midnight' : h === 12 ? 'Noon' : h < 12 ? `${h} am` : `${h - 12} pm`}`).join('|');

export function mountPlexConfigMock(app, { sections }) {
  const lib = (type) => [
    plexSetting('enableAutoPhotoTags', 'Generate video preview thumbnails', 'int', 0, { enumValues: '0:never|1:as a scheduled task|2:as a scheduled task and when media is added', summary: 'Previews when scrubbing through a video.' }),
    plexSetting('enableCinemaTrailers', 'Include in home screen', 'bool', true),
    plexSetting('enableBIFGeneration', 'Generate chapter thumbnails', 'bool', false),
    plexSetting('collectionMode', 'Collections', 'int', 0, { enumValues: '0:Show collections and their items|1:Hide items which are in collections|2:Show collections only' }),
    ...(type === 'show' ? [plexSetting('episodeSort', 'Episode sorting', 'int', -1, { enumValues: '-1:Library default|0:Oldest first|1:Newest first' }), plexSetting('flattenSeasons', 'Seasons', 'int', -1, { enumValues: '-1:Library default|0:Show|1:Hide' })] : []),
    plexSetting('languageOverride', 'Metadata language', 'text', 'en-US', { enumValues: 'en-US:English (US)|en-GB:English (UK)|fr-FR:French|de-DE:German|es-ES:Spanish' }),
    plexSetting('enableIntroMarkerGeneration', 'Detect intros', 'bool', true, { advanced: true }),
    plexSetting('enableCreditsMarkerGeneration', 'Detect credits', 'bool', true, { advanced: true }),
    plexSetting('hidden', 'Hidden key', 'text', 'x', { hidden: true }),
  ];
  const libPrefs = Object.fromEntries(sections.map((s) => [s.key, lib(s.type)]));
  const server = [
    plexSetting('ButlerStartHour', 'Time at which tasks start to run', 'int', 2, { enumValues: HOURS }),
    plexSetting('ButlerEndHour', 'Time at which tasks stop running', 'int', 5, { enumValues: HOURS }),
    plexSetting('ButlerTaskBackupDatabase', 'Back up database every three days', 'bool', true),
    plexSetting('ButlerTaskOptimizeDatabase', 'Optimize database every week', 'bool', true),
    plexSetting('ButlerTaskCleanOldBundles', 'Remove old bundles every week', 'bool', true),
    plexSetting('ButlerTaskRefreshLibraries', 'Update all libraries during maintenance', 'bool', false),
    plexSetting('ButlerTaskUpgradeMediaAnalysis', 'Upgrade media analysis during maintenance', 'bool', true),
    plexSetting('ButlerTaskDeepMediaAnalysis', 'Perform extensive media analysis during maintenance', 'bool', false),
    plexSetting('FriendlyName', 'Friendly name', 'text', 'Demo Plex'),
    plexSetting('PlexOnlineToken', 'Token', 'text', 'MOCK_SECRET_TOKEN', { hidden: true }),
  ];
  const mc = (list) => ({ MediaContainer: { size: list.length, Setting: list } });
  const apply = (list, query) => {
    for (const [k, v] of Object.entries(query)) {
      if (k === 'X-Plex-Token') continue;
      const s = list.find((x) => x.id === k);
      if (!s) return `Unknown setting ${k}`;
      s.value = s.type === 'bool' ? v === '1' || v === 'true' : s.type === 'int' ? Number(v) : s.type === 'double' ? Number(v) : String(v);
    }
    return null;
  };
  app.get('/library/sections/:id/prefs', (req, res) => (libPrefs[req.params.id] ? res.json(mc(libPrefs[req.params.id])) : res.status(404).send('Not found')));
  app.put('/library/sections/:id/prefs', (req, res) => {
    if (!libPrefs[req.params.id]) return res.status(404).send('Not found');
    const err = apply(libPrefs[req.params.id], req.query);
    return err ? res.status(400).send(err) : res.send('');
  });
  app.get(/^\/:\/prefs$/, (req, res) => res.json(mc(server)));
  app.put(/^\/:\/prefs$/, (req, res) => { const err = apply(server, req.query); return err ? res.status(400).send(err) : res.send(''); });
  app.locals.serverPrefs = server;
}

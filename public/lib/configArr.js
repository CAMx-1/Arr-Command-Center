// Configure for Sonarr and Radarr (and the other *arr apps where the API is
// the same): naming, media management, quality sizes, any setting as JSON,
// the release tester, and copying a quality profile to another instance.
import { h, mount, toast, openModal, closeModal, spinner, empty } from './ui.js';
import { registerConfigTypes, openConfigure, openConfigHistory, recordHistory, settingsRows, changeList, serviceOf, cfgTable } from './configureUI.js';
import { clone, diffFields, deepEqual, getAt, setAt, redactSecrets, pathLabel } from './configure.js';

const V1 = new Set(['lidarr', 'readarr', 'prowlarr']);
const SONARR_LIKE = new Set(['sonarr', 'whisparr']);
export const ARR_CONFIG_TYPES = ['sonarr', 'radarr', 'whisparr', 'lidarr', 'readarr'];

export function arrClient(ctx, svc) {
  return V1.has(svc.type) ? ctx.api.arrV1(svc.key) : ctx.api.arr(svc.key);
}
const appName = (svc) => svc.label || svc.type;
const isTv = (svc) => SONARR_LIKE.has(svc.type);
const sameType = (ctx, svc) => ((ctx.state && ctx.state.services) || []).filter((s) => s.type === svc.type && s.key !== svc.key && s.configured);

// ---------------------------------------------------------------- naming

const COLON_INT = [[0, 'Delete'], [1, 'Replace with dash'], [2, 'Replace with space dash'], [3, 'Replace with space dash space'], [4, 'Smart replace'], [5, 'Custom']];
const COLON_STR = [['delete', 'Delete'], ['dash', 'Replace with dash'], ['spaceDash', 'Replace with space dash'], ['spaceDashSpace', 'Replace with space dash space'], ['smart', 'Smart replace']];
const MULTI_EPISODE = [[0, 'Extend'], [1, 'Duplicate'], [2, 'Repeat'], [3, 'Scene'], [4, 'Range'], [5, 'Prefixed range']];

function namingForm(kit, draft) {
  const colon = typeof draft.colonReplacementFormat === 'number' ? COLON_INT : COLON_STR;
  return h('div', {},
    kit.section('Renaming',
      kit.toggle(['renameEpisodes'], 'Rename episodes'),
      kit.toggle(['renameMovies'], 'Rename movies'),
      kit.toggle(['replaceIllegalCharacters'], 'Replace illegal characters', { hint: 'Off removes them instead.' }),
      kit.select(['colonReplacementFormat'], 'Colons', colon),
      kit.text(['customColonReplacementFormat'], 'Custom colon', { mono: true }),
      kit.select(['multiEpisodeStyle'], 'Multi-episode style', MULTI_EPISODE)),
    kit.section('File names',
      kit.text(['standardEpisodeFormat'], 'Episodes', { mono: true }),
      kit.text(['dailyEpisodeFormat'], 'Daily episodes', { mono: true }),
      kit.text(['animeEpisodeFormat'], 'Anime episodes', { mono: true }),
      kit.text(['standardMovieFormat'], 'Movies', { mono: true })),
    kit.section('Folders',
      kit.text(['seriesFolderFormat'], 'Series folder', { mono: true }),
      kit.text(['seasonFolderFormat'], 'Season folder', { mono: true }),
      kit.text(['specialsFolderFormat'], 'Specials folder', { mono: true }),
      kit.text(['movieFolderFormat'], 'Movie folder', { mono: true })));
}

// ---------------------------------------------------------------- media management

const PROPERS = [['preferAndUpgrade', 'Prefer and upgrade'], ['doNotUpgrade', 'Don’t upgrade automatically'], ['doNotPrefer', 'Don’t prefer']];
const RESCAN = [['always', 'Always'], ['afterManual', 'After a manual refresh'], ['never', 'Never']];
const TITLE_REQUIRED = [['always', 'Always'], ['bulkSeasonReleases', 'Only for season packs'], ['never', 'Never']];
const FILE_DATE_TV = [['none', 'Leave as is'], ['localAirDate', 'Local air date'], ['utcAirDate', 'UTC air date']];
const FILE_DATE_MOVIE = [['none', 'Leave as is'], ['cinemas', 'Cinema release'], ['release', 'Physical release']];

function mediaForm(kit, draft, svc) {
  return h('div', {},
    kit.section('Importing',
      kit.toggle(['copyUsingHardlinks'], 'Use hard links', { hint: 'Instead of copying, when the download and library are on the same disk.' }),
      kit.toggle(['importExtraFiles'], 'Import extra files'),
      kit.text(['extraFileExtensions'], 'Extra file types', { hint: 'Comma-separated, for example srt,nfo', mono: true }),
      kit.select(['episodeTitleRequired'], 'Episode title required', TITLE_REQUIRED),
      kit.toggle(['skipFreeSpaceCheckWhenImporting'], 'Skip the free space check'),
      kit.number(['minimumFreeSpaceWhenImporting'], 'Minimum free space', { unit: 'MB', min: 0 }),
      kit.toggle(['useScriptImport'], 'Import with a script'),
      kit.text(['scriptImportPath'], 'Script', { mono: true })),
    kit.section('Upgrades',
      kit.select(['downloadPropersAndRepacks'], 'Propers and repacks', PROPERS)),
    kit.section('Folders',
      kit.toggle(['createEmptySeriesFolders'], 'Create empty series folders'),
      kit.toggle(['createEmptyMovieFolders'], 'Create empty movie folders'),
      kit.toggle(['deleteEmptyFolders'], 'Delete empty folders'),
      kit.toggle(['autoRenameFolders'], 'Rename movie folders'),
      kit.toggle(['autoUnmonitorPreviouslyDownloadedEpisodes'], 'Unmonitor deleted episodes'),
      kit.toggle(['autoUnmonitorPreviouslyDownloadedMovies'], 'Unmonitor deleted movies')),
    kit.section('Files',
      kit.select(['fileDate'], 'File date', isTv(svc) ? FILE_DATE_TV : FILE_DATE_MOVIE),
      kit.select(['rescanAfterRefresh'], 'Rescan folders after refresh', RESCAN),
      kit.toggle(['enableMediaInfo'], 'Analyse video files')),
    kit.section('Recycle bin',
      kit.text(['recycleBin'], 'Folder', { mono: true, hint: 'Empty deletes files for good.' }),
      kit.number(['recycleBinCleanupDays'], 'Keep for', { unit: 'days', min: 0, hint: '0 keeps them until you empty it.' })),
    kit.section('Permissions',
      kit.toggle(['setPermissionsLinux'], 'Set permissions'),
      kit.text(['chmodFolder'], 'Folder mode', { mono: true }),
      kit.text(['chownGroup'], 'Group', { mono: true })));
}

// ---------------------------------------------------------------- resources

function configResource(ctx, svc, id) {
  const arr = arrClient(ctx, svc);
  const path = id === 'naming' ? 'config/naming' : 'config/mediamanagement';
  const formsOk = svc.type === 'sonarr' || svc.type === 'radarr' || svc.type === 'whisparr';
  return {
    service: svc.key, id, label: id === 'naming' ? 'Naming' : 'Media management',
    read: () => arr.get(path),
    write: (next) => arr.put(next && next.id != null ? `${path}/${next.id}` : path, next),
    form: formsOk ? (kit, draft) => (id === 'naming' ? namingForm(kit, draft) : mediaForm(kit, draft, svc)) : null,
  };
}

// Quality sizes, in MB per minute of runtime.
function qualitySizes(ctx, svc) {
  const arr = arrClient(ctx, svc);
  return {
    service: svc.key, id: 'qualitydefinition', label: 'Quality sizes',
    intro: 'Sizes are in MB per minute of runtime. An empty largest size means no limit.',
    read: () => arr.get('qualitydefinition'),
    async write(next, current) {
      try { return await arr.put('qualitydefinition/update', next); }
      catch (e) {
        if (e.status !== 404 && e.status !== 405) throw e;
        // Older versions: one at a time.
        for (const d of next) if (!deepEqual(d, current.find((c) => c.id === d.id))) await arr.put(`qualitydefinition/${d.id}`, d);
        return next;
      }
    },
    names: (base) => (id) => ((base || []).find((d) => d.id === id) || {}).title || '',
    form: (kit, draft) => cfgTable(['Quality', 'Smallest', 'Preferred', 'Largest'], (draft || []).map((d) => [
      h('span', { class: 'cfg-table-name' }, d.title || (d.quality && d.quality.name)),
      kit.number([{ id: d.id }, 'minSize'], `${d.title} smallest`, { bare: true, step: 0.1, min: 0 }),
      kit.has([{ id: d.id }, 'preferredSize']) ? kit.number([{ id: d.id }, 'preferredSize'], `${d.title} preferred`, { bare: true, step: 0.1, min: 0, nullable: true }) : h('span', { class: 'dim' }, '—'),
      kit.number([{ id: d.id }, 'maxSize'], `${d.title} largest`, { bare: true, step: 0.1, min: 0, nullable: true, placeholder: 'no limit' }),
    ]), { cls: 'cfg-sizes' }),
  };
}

// Any setting as JSON: one object the app reads with GET and saves with PUT.
const JSON_PATH = /^(config\/[a-z]+|[a-z]+(\/\d+)?)$/;
export function jsonResource(ctx, svc, path, label) {
  if (!JSON_PATH.test(path)) return null;
  const client = svc.type === 'prowlarr' ? ctx.api.prowlarr(svc.key) : arrClient(ctx, svc);
  return {
    service: svc.key, id: `json:${path}`, label: label || JSON_LABELS[path] || path, target: { path },
    intro: path === 'config/host' ? `Changing the port, URL base or sign-in here can disconnect Arr Command Center from ${appName(svc)}; update its connection in Settings → Services if you do. The API key can’t be changed here.` : undefined,
    // Sonarr, Radarr and Prowlarr ignore the API key when General is saved.
    redactedOk: path === 'config/host' ? (p) => p.length === 1 && p[0] === 'apiKey' : undefined,
    // Status fields change by themselves; they aren't settings.
    ignore: (p) => p.length === 1 && /^(lastExecution|lastStartTime|lastDuration|status|added|capabilities|message)$/.test(String(p[0])),
    read: () => client.get(path),
    write: (next) => client.put(path, next),
  };
}

const JSON_LABELS = {
  'config/host': 'General', 'config/ui': 'UI', 'config/indexer': 'Indexer options', 'config/downloadclient': 'Download client options',
  'config/importlist': 'Import list options', 'config/metadataprovider': 'Metadata provider', 'config/naming': 'Naming',
  'config/mediamanagement': 'Media management', 'config/development': 'Development',
};

// What the JSON picker lists. Collections list their items.
const JSON_GROUPS = {
  arr: [
    ['General', ['config/host', 'config/ui', 'config/indexer', 'config/downloadclient', 'config/importlist', 'config/metadataprovider', 'config/naming', 'config/mediamanagement']],
    ['Download clients', 'downloadclient'], ['Indexers', 'indexer'], ['Connections', 'notification'], ['Import lists', 'importlist'],
    ['Remote path mappings', 'remotepathmapping'], ['Delay profiles', 'delayprofile'], ['Release profiles', 'releaseprofile'],
    ['Custom formats', 'customformat'], ['Quality profiles', 'qualityprofile'], ['Auto tagging', 'autotagging'], ['Metadata', 'metadata'], ['Tags', 'tag'],
  ],
  prowlarr: [
    ['General', ['config/host', 'config/ui', 'config/development']],
    ['Indexers', 'indexer'], ['Apps', 'applications'], ['Sync profiles', 'appprofile'], ['Download clients', 'downloadclient'],
    ['Indexer proxies', 'indexerproxy'], ['Connections', 'notification'], ['Tags', 'tag'],
  ],
};
const itemLabel = (x) => x.name || x.label || x.title || (x.localPath ? `${x.remotePath} → ${x.localPath}` : '') || (x.order !== undefined ? `Order ${x.order}` : `#${x.id}`);

/** Pick any setting of an *arr app and edit it as JSON. */
export async function openJsonPicker(ctx, svc) {
  const client = svc.type === 'prowlarr' ? ctx.api.prowlarr(svc.key) : arrClient(ctx, svc);
  const groups = JSON_GROUPS[svc.type === 'prowlarr' ? 'prowlarr' : 'arr'];
  const body = h('div', { class: 'cfg-picker' });
  const open = (path, label) => { const r = jsonResource(ctx, svc, path, label); if (r) openConfigure(ctx, r); };
  const groupEl = ([title, what]) => {
    const list = h('div', { class: 'list' });
    const head = h('button', { class: 'row clickable cfg-picker-group', type: 'button', 'aria-expanded': 'false' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, title)), h('span', { class: 'dim' }, '▸'));
    let loaded = false;
    head.onclick = async () => {
      const opening = head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(opening));
      head.lastChild.textContent = opening ? '▾' : '▸';
      list.hidden = !opening;
      if (!opening || loaded) return;
      loaded = true;
      if (Array.isArray(what)) {
        mount(list, ...what.map((p) => h('button', { class: 'row clickable', type: 'button', onclick: () => open(p, JSON_LABELS[p]) },
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, JSON_LABELS[p] || p), h('div', { class: 'row-sub dim mono' }, p)))));
        return;
      }
      mount(list, spinner());
      try {
        const items = await client.get(what);
        if (!Array.isArray(items) || !items.length) { mount(list, h('div', { class: 'dim cfg-note' }, 'None set up.')); return; }
        mount(list, ...items.filter((x) => x && x.id != null).map((x) => h('button', { class: 'row clickable', type: 'button', onclick: () => open(`${what}/${x.id}`, `${title}: ${itemLabel(x)}`) },
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, itemLabel(x)), x.implementationName || x.implementation ? h('div', { class: 'row-sub dim' }, x.implementationName || x.implementation) : null))));
      } catch (e) { mount(list, h('div', { class: 'dim cfg-note' }, e.status === 404 ? `${appName(svc)} doesn’t have this.` : e.message)); }
    };
    list.hidden = true;
    return h('div', { class: 'cfg-picker-item' }, head, list);
  };
  mount(body, h('p', { class: 'dim cfg-note' }, `Everything ${appName(svc)} lets you change through its API. Pick one to edit it as JSON; the review shows exactly which fields change.`), ...groups.map(groupEl));
  openModal({ title: `Edit any setting · ${appName(svc)}`, wide: true, body, footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close') });
}

// ---------------------------------------------------------------- release tester

const qualityOf = (parsed) => (parsed && parsed.quality && parsed.quality.quality) || null;

/** Allowed in this profile: the quality itself, or an allowed group holding it. */
export function profileAllows(profile, qualityId) {
  for (const it of (profile && profile.items) || []) {
    if (it.quality && it.quality.id === qualityId) return !!it.allowed;
    if ((it.items || []).some((x) => x.quality && x.quality.id === qualityId)) return !!it.allowed;
  }
  return false;
}

/** How each profile scores a parsed release: { name, score, allowed, verdict }. */
export function scoreProfiles(profiles, parse) {
  const parsed = parse && (parse.parsedEpisodeInfo || parse.parsedMovieInfo || parse.parsedAlbumInfo || parse.parsedBookInfo);
  const q = qualityOf(parsed);
  const matched = new Set(((parse && parse.customFormats) || []).map((f) => f.id));
  return (profiles || []).map((p) => {
    const scored = (p.formatItems || []).filter((fi) => matched.has(fi.format));
    const score = scored.reduce((n, fi) => n + (Number(fi.score) || 0), 0);
    const allowed = q ? profileAllows(p, q.id) : false;
    const min = Number(p.minFormatScore) || 0;
    const verdict = !q ? 'Quality unknown' : !allowed ? `${q.name} isn’t allowed` : score < min ? `Score below the minimum (${min})` : 'Accepted';
    return { id: p.id, name: p.name, score, allowed, min, cutoffScore: Number(p.cutoffFormatScore) || 0, ok: !!q && allowed && score >= min, verdict, formats: scored.filter((fi) => fi.score).map((fi) => ({ name: fi.name, score: fi.score })) };
  });
}

const pad = (n) => String(n).padStart(2, '0');

function parsedLines(parse, svc) {
  const p = parse.parsedEpisodeInfo || parse.parsedMovieInfo || parse.parsedAlbumInfo || parse.parsedBookInfo || {};
  const q = qualityOf(p);
  const rev = p.quality && p.quality.revision;
  const lines = [];
  if (parse.parsedEpisodeInfo) {
    lines.push(['Series', p.seriesTitle || '—']);
    if (p.fullSeason) lines.push(['Episodes', `Season ${p.seasonNumber} (season pack)`]);
    else if ((p.episodeNumbers || []).length) lines.push(['Episodes', p.episodeNumbers.map((e) => `S${pad(p.seasonNumber)}E${pad(e)}`).join(', ')]);
    else if ((p.absoluteEpisodeNumbers || []).length) lines.push(['Episodes', `Absolute ${p.absoluteEpisodeNumbers.join(', ')}`]);
    else if (p.airDate) lines.push(['Air date', p.airDate]);
  }
  if (parse.parsedMovieInfo) {
    lines.push(['Movie', (p.movieTitles || [p.movieTitle]).filter(Boolean).join(' / ') || '—']);
    if (p.year) lines.push(['Year', String(p.year)]);
    if (p.edition) lines.push(['Edition', p.edition]);
  }
  lines.push(['Quality', q ? `${q.name}${q.resolution ? ` · ${q.resolution}p` : ''}${q.source ? ` · ${q.source}` : ''}` : 'Unknown']);
  if (rev && (rev.version > 1 || rev.isRepack || rev.real)) lines.push(['Revision', [rev.version > 1 ? `v${rev.version}` : '', rev.isRepack ? 'repack' : '', rev.real ? 'REAL' : ''].filter(Boolean).join(' ')]);
  lines.push(['Release group', p.releaseGroup || '—']);
  const langs = (parse.languages || p.languages || []).map((l) => l.name || l).filter(Boolean);
  if (langs.length) lines.push(['Languages', langs.join(', ')]);
  const match = parse.series ? parse.series.title : parse.movie ? `${parse.movie.title}${parse.movie.year ? ` (${parse.movie.year})` : ''}` : null;
  lines.push([isTv(svc) ? 'In your library' : 'In your library', match || 'No match']);
  return lines;
}

/** "How does Sonarr read this release, and how does each profile score it?" */
export function openReleaseTester(ctx, svc0, { title = '' } = {}) {
  const others = sameType(ctx, svc0);
  const all = [svc0, ...others];
  let svc = svc0;
  const input = h('input', { class: 'input mono', placeholder: isTv(svc0) ? 'The.Show.S01E01.1080p.WEB.h264-GROUP' : 'The.Movie.2024.2160p.UHD.BluRay.x265-GROUP', value: title, spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Release name' });
  const inst = all.length > 1 ? h('select', { class: 'input', 'aria-label': 'Instance', onchange: () => { svc = all.find((s) => s.key === inst.value) || svc0; if (input.value.trim()) run(); } },
    ...all.map((s) => h('option', { value: s.key }, s.label))) : null;
  const out = h('div', { class: 'cfg-tester-out', 'aria-live': 'polite' });
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Test');
  async function run() {
    const name = input.value.trim();
    if (!name) return;
    mount(out, spinner());
    const arr = arrClient(ctx, svc);
    let parse; let profiles;
    try { [parse, profiles] = await Promise.all([arr.get(`parse?title=${encodeURIComponent(name)}`), arr.get('qualityprofile')]); }
    catch (e) { mount(out, empty('⚠', `${appName(svc)} couldn’t test it`, e.message)); return; }
    if (!parse || !(parse.parsedEpisodeInfo || parse.parsedMovieInfo || parse.parsedAlbumInfo || parse.parsedBookInfo)) {
      mount(out, empty('?', `${appName(svc)} can’t read this name`, 'It doesn’t look like a release name it knows how to parse, so it would be skipped.'));
      return;
    }
    const rows = scoreProfiles(profiles, parse);
    const formats = parse.customFormats || [];
    mount(out,
      h('div', { class: 'section-title' }, `How ${appName(svc)} reads it`),
      h('div', { class: 'card cfg-parse' }, ...parsedLines(parse, svc).map(([k, v]) => h('div', { class: 'setting-row' }, h('span', { class: 'dim' }, k), h('span', { class: 'right' }, v)))),
      h('div', { class: 'section-title' }, 'Custom formats it matches'),
      formats.length ? h('div', { class: 'meta-line cfg-pills' }, ...formats.map((f) => h('span', { class: 'pill info' }, f.name))) : h('div', { class: 'dim cfg-note' }, 'None.'),
      h('div', { class: 'section-title' }, 'How each quality profile scores it'),
      h('div', { class: 'list' }, ...rows.map((r) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, r.name),
          h('div', { class: 'meta-line' },
            h('span', { class: `pill ${r.ok ? 'ok' : 'down'}` }, r.verdict),
            r.formats.length ? h('span', { class: 'dim' }, r.formats.map((f) => `${f.name} ${f.score > 0 ? '+' : ''}${f.score}`).join(' · ')) : null)),
        h('span', { class: `pill ${r.score > 0 ? 'ok' : r.score < 0 ? 'down' : 'muted'} cfg-score`, title: `Minimum ${r.min}, upgrades until ${r.cutoffScore}` }, r.score > 0 ? `+${r.score}` : String(r.score))))),
      h('p', { class: 'dim cfg-note' }, `This is the quality and custom format check. When it grabs, ${appName(svc)} also checks size limits, delay and release profiles, and whether it’s an upgrade over the file you have.`));
  }
  const form = h('form', { class: 'cfg-tester-form', onsubmit: (e) => { e.preventDefault(); run(); } }, inst, input, go);
  openModal({ title: 'Release tester', wide: true, body: h('div', { class: 'cfg-tester' }, form, out), footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close') });
  setTimeout(() => input.focus(), 50);
  if (title) run();
}

// ---------------------------------------------------------------- copy a quality profile

// Two instances can give a custom format different ids, so scores are compared
// and shown by format name: formatItems as { name: score }.
export function profileView(p) {
  if (!p) return p;
  const out = clone(p);
  out.formatItems = Object.fromEntries((p.formatItems || []).map((fi) => [fi.name, Number(fi.score) || 0]));
  return out;
}
function fromView(view, original) {
  const out = clone(view);
  out.formatItems = (original.formatItems || []).map((fi) => ({ ...fi, score: view.formatItems && fi.name in view.formatItems ? view.formatItems[fi.name] : fi.score }));
  return out;
}

// What a custom format matches, ignoring help text that differs between versions.
const formatKey = (f) => JSON.stringify([!!f.includeCustomFormatWhenRenaming, (f.specifications || []).map((s) => [s.implementation, !!s.negate, !!s.required, (s.fields || []).map((x) => [x.name, x.value])])]);

/**
 * The plan to copy `profile` (from `srcFormats`) into an instance with
 * `dstProfiles` and `dstFormats`. Formats scored in the profile are matched
 * by name; missing ones are created. Exported for tests.
 */
export function planProfileCopy(profile, srcFormats, dstProfiles, dstFormats, { name = profile.name, replace = false } = {}) {
  const srcById = new Map((srcFormats || []).map((f) => [f.id, f]));
  const dstByName = new Map((dstFormats || []).map((f) => [f.name.toLowerCase(), f]));
  const scores = new Map();
  const create = []; const reuse = []; const differs = [];
  for (const fi of profile.formatItems || []) {
    const src = srcById.get(fi.format);
    const fname = (src && src.name) || fi.name;
    if (!fname) continue;
    scores.set(fname.toLowerCase(), Number(fi.score) || 0);
    if (!fi.score) continue;
    const dst = dstByName.get(fname.toLowerCase());
    if (!dst) { if (src) create.push(src); }
    else { reuse.push(dst); if (src && formatKey(src) !== formatKey(dst)) differs.push(dst.name); }
  }
  const wanted = String(name || '').trim();
  const existing = (dstProfiles || []).find((p) => p.name.toLowerCase() === wanted.toLowerCase()) || null;
  return { name: wanted, create, reuse, differs, scores, existing, replace: !!(replace && existing) };
}

/** The profile to send once every format exists in the target. */
export function buildCopiedProfile(profile, plan, dstFormats) {
  const out = clone(profile);
  delete out.id;
  out.name = plan.name;
  out.formatItems = (dstFormats || []).map((f) => ({ format: f.id, name: f.name, score: plan.scores.get(f.name.toLowerCase()) || 0 }));
  if (plan.replace && plan.existing) out.id = plan.existing.id;
  return out;
}

const stripFormat = (f) => { const c = clone(f); delete c.id; return c; };

export async function openCopyProfile(ctx, svc, { profileId } = {}) {
  const targets = sameType(ctx, svc);
  const body = h('div', { class: 'cfg-copy' }, spinner());
  const applyBtn = h('button', { class: 'btn primary', type: 'button', disabled: 'disabled' }, 'Copy');
  openModal({ title: `Copy a quality profile · ${appName(svc)}`, wide: true, body, footer: h('div', { class: 'cfg-foot' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'), h('span', { class: 'cfg-spacer' }), applyBtn) });
  if (!targets.length) { mount(body, empty('', 'No other instance', `Add another ${svc.type} (a 4K or anime one) to copy profiles to it.`)); return; }
  const src = arrClient(ctx, svc);
  let profiles; let formats;
  try { [profiles, formats] = await Promise.all([src.get('qualityprofile'), src.get('customformat')]); }
  catch (e) { mount(body, empty('⚠', `Couldn’t read ${appName(svc)}`, e.message)); return; }
  if (!body.isConnected) return;
  if (!profiles.length) { mount(body, empty('', 'No quality profiles', `${appName(svc)} has no profiles to copy.`)); return; }
  const profSel = h('select', { class: 'input', 'aria-label': 'Profile' }, ...profiles.map((p) => h('option', { value: String(p.id), selected: p.id === profileId ? 'selected' : null }, p.name)));
  const dstSel = h('select', { class: 'input', 'aria-label': 'Copy to' }, ...targets.map((s) => h('option', { value: s.key }, s.label)));
  const nameIn = h('input', { class: 'input', 'aria-label': 'Name in the other instance' });
  const replaceBox = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Replace the profile with this name' });
  const replaceRow = h('label', { class: 'pw-field', hidden: true }, h('span', { class: 'pw-field-label' }, 'Replace it'), h('span', { class: 'cfg-control' }, h('span', { class: 'pw-toggle' }, replaceBox), h('span', { class: 'dim cfg-hint' }, 'Off: type another name to create a new profile.')));
  const preview = h('div', { class: 'cfg-copy-plan', 'aria-live': 'polite' });
  let dst = null; let plan = null; let dstState = null;
  const profile = () => profiles.find((p) => String(p.id) === profSel.value);
  async function loadTarget() {
    dst = targets.find((s) => s.key === dstSel.value);
    mount(preview, spinner()); applyBtn.disabled = true;
    try {
      const c = arrClient(ctx, dst);
      const [p, f] = await Promise.all([c.get('qualityprofile'), c.get('customformat')]);
      dstState = { profiles: p, formats: f };
    } catch (e) { dstState = null; mount(preview, empty('⚠', `Couldn’t read ${dst.label}`, e.message)); return; }
    paint();
  }
  function paint() {
    if (!dstState) return;
    plan = planProfileCopy(profile(), formats, dstState.profiles, dstState.formats, { name: nameIn.value || profile().name, replace: replaceBox.checked });
    replaceRow.hidden = !plan.existing;
    const blocked = plan.existing && !plan.replace;
    const willHave = [...dstState.formats, ...plan.create.map((f, i) => ({ ...f, id: -1 - i }))];
    const built = buildCopiedProfile(profile(), plan, willHave);
    const fieldChanges = plan.replace ? diffFields(profileView(plan.existing), profileView({ ...built, id: plan.existing.id })) : [];
    mount(preview,
      blocked ? h('div', { class: 'cfg-conflict' }, h('div', { class: 'row-title' }, `${dst.label} already has a profile called “${plan.existing.name}”`), h('p', { class: 'dim' }, 'Turn on Replace it, or type another name.')) : null,
      h('div', { class: 'section-title' }, `What changes in ${dst.label}`),
      h('ul', { class: 'cfg-plan' },
        plan.create.length ? h('li', {}, `Creates ${plan.create.length === 1 ? 'custom format' : `${plan.create.length} custom formats`}: ${plan.create.map((f) => f.name).join(', ')}`) : null,
        plan.reuse.length ? h('li', {}, `Scores ${dst.label}’s own ${plan.reuse.map((f) => f.name).join(', ')}`) : null,
        plan.differs.length ? h('li', { class: 'cfg-warn' }, `${plan.differs.join(', ')} ${plan.differs.length === 1 ? 'has' : 'have'} different conditions in ${dst.label}; those are kept as they are.`) : null,
        plan.replace ? h('li', {}, fieldChanges.length ? `Changes ${fieldChanges.length === 1 ? 'one field' : `${fieldChanges.length} fields`} of “${plan.existing.name}”:` : `“${plan.existing.name}” already matches.`) : blocked ? null : h('li', {}, `Creates quality profile “${plan.name}”`)),
      plan.replace && fieldChanges.length ? changeList(fieldChanges.slice(0, 80), { base: profileView(plan.existing) }) : null,
      h('p', { class: 'dim cfg-note' }, 'Qualities, cutoff, upgrade settings and every format score are copied. Undo from the history deletes what this created, or puts the old values back.'));
    applyBtn.disabled = !plan.name || !!blocked || (plan.replace && !fieldChanges.length && !plan.create.length);
  }
  profSel.addEventListener('change', () => { nameIn.value = profile().name; replaceBox.checked = false; paint(); });
  dstSel.addEventListener('change', loadTarget);
  nameIn.addEventListener('input', paint);
  replaceBox.addEventListener('change', paint);
  nameIn.value = profile().name;
  mount(body,
    h('div', { class: 'pw-form' },
      h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, 'Profile'), profSel),
      h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, 'Copy to'), dstSel),
      h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, 'Name there'), nameIn),
      replaceRow),
    preview);
  applyBtn.onclick = async () => {
    applyBtn.disabled = true; mount(applyBtn, 'Copying…');
    try {
      const summary = await applyProfileCopy(ctx, svc, dst, profile(), formats, plan, dstState);
      toast(summary, 'success', 6000);
      closeModal();
    } catch (e) {
      if (e.conflict) { toast(`${dst.label} changed while you were looking, so nothing was copied. Check the plan again.`, 'warn', 7000); await loadTarget(); }
      else toast(e.message, 'error', 9000);
      mount(applyBtn, 'Copy'); applyBtn.disabled = false;
    }
  };
  await loadTarget();
}

async function applyProfileCopy(ctx, svc, dst, profile, srcFormats, plan, seen) {
  const c = arrClient(ctx, dst);
  // Refuse if the target changed since the plan was shown.
  const [profiles, formats] = await Promise.all([c.get('qualityprofile'), c.get('customformat')]);
  if (!deepEqual(profiles, seen.profiles) || !deepEqual(formats, seen.formats)) throw Object.assign(new Error('changed'), { conflict: true });
  const fresh = planProfileCopy(profile, srcFormats, profiles, formats, { name: plan.name, replace: plan.replace });
  const created = [];
  const changes = [];
  try {
    for (const f of fresh.create) {
      const made = await c.post('customformat', stripFormat(f));
      created.push(made);
      changes.push({ path: ['customFormats', { id: made.id }], label: `Custom format “${made.name}”`, after: made });
    }
    const built = buildCopiedProfile(profile, fresh, [...formats, ...created]);
    let saved;
    if (fresh.replace) {
      const before = fresh.existing;
      saved = await c.put(`qualityprofile/${before.id}`, built);
      const after = saved && saved.id ? saved : built;
      for (const ch of diffFields(profileView(before), profileView(after))) {
        changes.push({ ...ch, path: ['qualityProfiles', { id: before.id }, ...ch.path], label: `${before.name} › ${pathLabel(ch.path, null, profileView(before))}` });
      }
    } else {
      saved = await c.post('qualityprofile', built);
      changes.push({ path: ['qualityProfiles', { id: saved.id }], label: `Quality profile “${saved.name}”`, after: saved });
    }
    const summary = `${fresh.replace ? `Replaced “${fresh.name}”` : `Created “${fresh.name}”`} in ${dst.label} from ${appName(svc)}${created.length ? `, with ${created.length === 1 ? 'custom format' : 'custom formats'} ${created.map((f) => f.name).join(', ')}` : ''}.`;
    await recordHistory(ctx, {
      service: dst.key, resource: 'copyprofile', label: `Copied quality profile “${fresh.name}” from ${appName(svc)}`,
      target: { from: svc.key }, changes: changes.map((ch) => ({ ...ch, after: redactSecrets(ch.after) })),
      extra: {
        summary,
        createdFormats: created.map((f) => ({ id: f.id, name: f.name })),
        createdProfileId: fresh.replace ? null : saved.id,
        replacedProfileId: fresh.replace ? fresh.existing.id : null,
      },
    });
    return summary;
  } catch (e) {
    if (created.length) e.message = `${e.message}. Already created in ${dst.label}: ${created.map((f) => f.name).join(', ')}.`;
    throw e;
  }
}

/**
 * What undoing a copy would do, from the target as it is now:
 * { steps: [{ label, kind, id, body? }], problems: [text] }. Exported for tests.
 */
export function planCopyUndo(entry, cur) {
  const x = entry.extra || {};
  const createdFormats = x.createdFormats || [];
  const createdNames = new Set(createdFormats.map((f) => f.name));
  const problems = [];
  const steps = [];
  if (x.createdProfileId) {
    const ch = (entry.changes || []).find((c2) => c2.path[0] === 'qualityProfiles' && c2.path.length === 2);
    const now = cur.qualityProfiles.find((p) => p.id === x.createdProfileId);
    if (now) {
      const keep = ['name', 'upgradeAllowed', 'cutoff', 'items', 'minFormatScore', 'cutoffFormatScore'];
      const was = ch && !ch.tooLarge ? ch.after : null;
      const changed = was ? keep.filter((k) => !deepEqual(now[k] ?? null, was[k] ?? null)) : [];
      if (was) {
        // Scores of formats that existed when it was copied.
        const wasScores = profileView(was).formatItems; const nowScores = profileView(now).formatItems;
        for (const [n, s] of Object.entries(wasScores)) if (n in nowScores && nowScores[n] !== s) { changed.push('format scores'); break; }
      }
      if (changed.length) problems.push(`“${now.name}” was changed since (${[...new Set(changed)].join(', ')}), so it stays.`);
      else steps.push({ label: `Delete quality profile “${now.name}”`, kind: 'profile', id: now.id });
    }
  }
  const fieldChanges = (entry.changes || []).filter((c2) => c2.path[0] === 'qualityProfiles' && c2.path.length > 2);
  if (fieldChanges.length) {
    const pid = fieldChanges[0].path[1].id;
    const now = cur.qualityProfiles.find((p) => p.id === pid);
    if (!now) problems.push('The replaced profile no longer exists.');
    else {
      const view = profileView(now);
      // Scores of formats this copy created go away with the formats.
      const relevant = fieldChanges.map((c2) => ({ ...c2, path: c2.path.slice(2) })).filter((c2) => !(c2.path[0] === 'formatItems' && createdNames.has(c2.path[1])));
      const moved = relevant.filter((c2) => !c2.tooLarge && !deepEqual(getAt(view, c2.path), c2.after));
      if (relevant.some((c2) => c2.tooLarge)) problems.push('Part of the change was too large to keep, so it can’t be put back.');
      else if (moved.length) problems.push(`“${now.name}” was changed since (${moved.map((c2) => pathLabel(c2.path, null, view)).join(', ')}), so it stays.`);
      else if (relevant.length) {
        let restored = view;
        for (const c2 of relevant) restored = setAt(restored, c2.path, c2.before);
        steps.push({ label: `Put back ${relevant.length === 1 ? 'one field' : `${relevant.length} fields`} of “${now.name}”`, kind: 'restore', id: now.id, body: fromView(restored, now) });
      }
    }
  }
  for (const f0 of createdFormats) {
    const f = cur.customFormats.find((x2) => x2.id === f0.id);
    if (!f) continue;
    const usedBy = cur.qualityProfiles.filter((p) => p.id !== x.createdProfileId && p.id !== x.replacedProfileId && (p.formatItems || []).some((fi) => fi.format === f.id && fi.score));
    if (usedBy.length) problems.push(`Custom format “${f.name}” is now scored in ${usedBy.map((p) => p.name).join(', ')}, so it stays.`);
    else steps.push({ label: `Delete custom format “${f.name}”`, kind: 'format', id: f.id });
  }
  // Delete the profile before the formats it scores.
  return { steps, problems };
}

// The copy as one setting of the target: { qualityProfiles, customFormats }.
function copyResource(ctx, svc) {
  const c = arrClient(ctx, svc);
  const read = async () => { const [qualityProfiles, customFormats] = await Promise.all([c.get('qualityprofile'), c.get('customformat')]); return { qualityProfiles, customFormats }; };
  return {
    service: svc.key, id: 'copyprofile', label: 'Copied quality profile', read,
    write: () => { throw new Error('Copy profiles from the Copy dialog'); },
    async undo(entry) {
      let cur;
      try { cur = await read(); } catch (e) { toast(e.message, 'error'); return; }
      const { steps, problems } = planCopyUndo(entry, cur);
      const go = h('button', { class: 'btn primary', type: 'button', disabled: steps.length ? null : 'disabled' }, 'Undo');
      openModal({
        title: `Undo: ${entry.label}`, wide: true,
        body: h('div', {},
          steps.length ? h('ul', { class: 'cfg-plan' }, ...steps.map((s) => h('li', {}, s.label))) : h('p', { class: 'dim cfg-note' }, 'Nothing here can be undone.'),
          problems.length ? h('div', { class: 'cfg-conflict' }, h('div', { class: 'row-title' }, 'Left as it is'), ...problems.map((p) => h('p', { class: 'dim' }, p))) : null),
        footer: h('div', { class: 'cfg-foot' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'), h('span', { class: 'cfg-spacer' }), go),
      });
      go.onclick = async () => {
        go.disabled = true;
        const done = [];
        try {
          for (const s of steps) {
            if (s.kind === 'profile') await c.del(`qualityprofile/${s.id}`);
            else if (s.kind === 'restore') await c.put(`qualityprofile/${s.id}`, s.body);
            else await c.del(`customformat/${s.id}`);
            done.push(s.label);
          }
        } catch (e) { toast(`${e.message}${done.length ? ` (done: ${done.join('; ')})` : ''}`, 'error', 9000); }
        if (done.length) {
          await recordHistory(ctx, { service: svc.key, resource: 'copyprofile', label: entry.label, undoOf: entry.id, changes: [], extra: { summary: done.join('; ') } });
          toast('Undone', 'success');
          openConfigHistory(ctx, { service: svc.key });
        }
      };
    },
  };
}

// ---------------------------------------------------------------- registration + page section

function arrFactory(ctx, key, id) {
  const svc = serviceOf(ctx, key);
  if (id === 'naming' || id === 'mediamanagement') return configResource(ctx, svc, id);
  if (id === 'qualitydefinition') return qualitySizes(ctx, svc);
  if (id === 'copyprofile') return copyResource(ctx, svc);
  if (id.startsWith('json:')) return jsonResource(ctx, svc, id.slice(5));
  return null;
}
registerConfigTypes(ARR_CONFIG_TYPES, arrFactory);

export function openArrSetting(ctx, svc, id, { onDone } = {}) {
  const r = arrFactory(ctx, svc.key, id);
  if (r) openConfigure(ctx, r, { onDone });
}

/** The Settings rows on a Sonarr/Radarr System tab (admins). */
export function arrSettingsSection(ctx, svc, { reload } = {}) {
  const tv = isTv(svc);
  return h('div', { class: 'cfg-page-section' },
    h('div', { class: 'section-title cfg-section-head' }, h('span', {}, 'Settings'), h('span', { class: 'cfg-spacer' }),
      h('button', { class: 'btn sm', type: 'button', title: 'Changes made here, with Undo', onclick: () => openConfigHistory(ctx, { service: svc.key }) }, 'History')),
    settingsRows([
      { title: 'Naming', sub: `How ${tv ? 'episode' : 'movie'} files and folders are named`, actions: [['Edit', () => openArrSetting(ctx, svc, 'naming')]] },
      { title: 'Media management', sub: 'Importing, hard links, upgrades, recycle bin and permissions', actions: [['Edit', () => openArrSetting(ctx, svc, 'mediamanagement')]] },
      { title: 'Quality sizes', sub: 'Smallest, preferred and largest size for each quality', actions: [['Edit', () => openArrSetting(ctx, svc, 'qualitydefinition', { onDone: reload })]] },
      sameType(ctx, svc).length ? { title: 'Copy a quality profile', sub: 'To another instance, with the custom formats it scores', actions: [['Copy…', () => openCopyProfile(ctx, svc)]] } : null,
      { title: 'Anything else', sub: 'Any setting the API offers, edited as JSON with the same review and undo', actions: [['Choose…', () => openJsonPicker(ctx, svc)]] },
    ]));
}


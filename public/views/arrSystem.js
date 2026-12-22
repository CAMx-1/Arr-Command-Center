// Shared "System" + "Wanted" tabs for Sonarr/Radarr — health checks, disk space,
// system status, maintenance commands, and the missing/wanted list.
import { openDiskForecast, forecastFor, forecastLine } from '../lib/diskForecastUI.js';
import { h, mount, skeletonList, empty, toast, fmtBytes, pct, timeEl, openModal, closeModal, confirmModal } from '../lib/ui.js';
import { bookDate } from '../lib/readarrLibrary.js';
import { profileSummary, formatSpecSummary, tagUsage, profileRows, applyProfileEdits, applyFormatEdits, moveProfileItem, removeFormatSpec, duplicateFormatSpec } from '../lib/arrProfiles.js';
import { roleAllows } from '../lib/roleUi.js';
import { openTrashSync } from '../lib/trashUI.js';
import { openCompare, sameTypeInstances } from '../lib/compareUI.js';
import { openFileHealth } from '../lib/fileHealthUI.js';
import { openInsights } from '../lib/insightsUI.js';
import { openTidyUp } from '../lib/tidyUpUI.js';
import { openCollections } from '../lib/collectionsUI.js';
import { releaseSection, delaySection, releaseProfilesV5 } from '../lib/releaseDelay.js';
import { isLocalMode } from '../lib/connections.js';
import { openPathFix } from '../lib/pathFix.js';
import { openDuplicates } from '../lib/duplicates.js';
import { openExistingFolders } from '../lib/existingFoldersUI.js';
import { openUntracked } from '../lib/untrackedUI.js';
import { openRepeatDownloads } from '../lib/repeatDownloadsUI.js';
import { arrSettingsSection, openReleaseTester, openCopyProfile } from '../lib/configArr.js';
import { tasksSection, updateLine } from '../lib/arrMaintenance.js';

const HEALTH_CLS = { error: 'down', warning: 'warn', notice: 'info' };
// Health checks that Fix paths can resolve: missing root folders and items
// whose folder is gone.
export function isPathHealth(check) {
  return /RootFolderCheck|RemovedSeriesCheck|RemovedMovieCheck|MountCheck/i.test((check && check.source) || '')
    || /root folder|missing root|does not exist|is missing/i.test((check && check.message) || '');
}

// ?tool=fixpaths | duplicates | addfolders | checkfiles | untracked | leftovers | repeats opens a tool (used by the command palette).
function openRequestedTool(arr, ctx, kind) {
  const tool = ctx.params && ctx.params.tool;
  if (!tool) return;
  if (ctx.setParams) ctx.setParams({ tool: '' });
  if (tool === 'fixpaths') openPathFix(arr, ctx, kind);
  else if (tool === 'duplicates') openDuplicates(arr, ctx, kind);
  else if (tool === 'addfolders') openExistingFolders(arr, ctx, kind);
  else if (tool === 'checkfiles') openFileHealth(arr, ctx, kind);
  else if (tool === 'untracked' || tool === 'leftovers') openUntracked(arr, ctx, kind, { tab: tool === 'leftovers' ? 'leftovers' : 'folders' });
  else if (tool === 'repeats') openRepeatDownloads(arr, ctx, kind);
}

export async function tabSystem(root, arr, ctx, kind) {
  mount(root, skeletonList());
  try {
    const statusP = arr.get('system/status').catch(() => ({}));
    // Sonarr 5: release profiles through /api/v5 (see releaseProfilesV5).
    const relArrP = statusP.then((st) => (ctx.api && ctx.api.arrAt && releaseProfilesV5(ctx.service && ctx.service.type, st && st.version) ? ctx.api.arrAt(ctx.service.key, 'v5') : arr));
    const [health, disks, status, blocklist, tags, profiles, formats, [relArr, releases, relErr], delays, indexers] = await Promise.all([
      arr.get('health').catch(() => []),
      arr.get('diskspace').catch(() => []),
      statusP,
      arr.get('blocklist?page=1&pageSize=20&sortKey=date&sortDirection=descending').catch(() => ({ records: [] })),
      arr.get('tag/detail').catch(() => arr.get('tag').catch(() => [])),
      arr.get('qualityprofile').catch(() => []),
      arr.get('customformat').catch(() => []),
      // Not falling back to v3 when v5 fails: saving through v3 loses indexers.
      relArrP.then(async (ra) => { try { return [ra, await ra.get('releaseprofile'), null]; } catch (e) { return [ra, null, ra === arr ? null : e]; } }),
      arr.get('delayprofile').catch(() => null),
      roleAllows('admin') ? arr.get('indexer').catch(() => []) : Promise.resolve([]),
    ]);
    const reload = () => tabSystem(root, arr, ctx, kind);
    setTimeout(() => openRequestedTool(arr, ctx, kind), 0);
    const run = async (name, label = name) => {
      try { await arr.post('command', { name }); toast(`${label} started`, 'success'); }
      catch (e) { toast(e.message, 'error'); }
    };
    const commands = kind === 'series'
      ? [['RssSync', 'RSS sync'], ['RefreshSeries', 'Refresh all'], ['MissingEpisodeSearch', 'Search missing'], ['Backup', 'Back up']]
      : [['RssSync', 'RSS sync'], ['RefreshMovie', 'Refresh all'], ['MissingMoviesSearch', 'Search missing'], ['Backup', 'Back up']];

    mount(root,
      h('div', { class: 'section-title' }, 'Maintenance'),
      h('div', { class: 'meta-line', style: { gap: '8px', marginBottom: '16px', flexWrap: 'wrap' } },
        ...commands.map(([name, label]) => h('button', { class: 'btn sm', onclick: () => run(name, label) }, label)),
        h('button', { class: 'btn sm primary', title: 'Re-point moved libraries to the real disk (e.g. after a Windows → Mac move)', onclick: () => openPathFix(arr, ctx, kind) }, 'Fix paths'),
        h('button', { class: 'btn sm', title: 'Find duplicate entries and choose which to delete', onclick: () => openDuplicates(arr, ctx, kind) }, 'Find duplicates'),
        h('button', { class: 'btn sm', title: 'Find files that look broken, mislabelled or in the wrong language', onclick: () => openFileHealth(arr, ctx, kind) }, 'Check files'),
        h('button', { class: 'btn sm', title: `Add folders in your root folders that ${ctx.service.label} doesn’t manage yet`, onclick: () => openExistingFolders(arr, ctx, kind) }, 'Add existing folders'),
        h('button', { class: 'btn sm', title: `Videos ${ctx.service.label} doesn’t track: in ${kind === 'series' ? 'show' : 'movie'} folders, and leftover downloads in root folders`, onclick: () => openUntracked(arr, ctx, kind) }, 'Untracked files'),
        h('button', { class: 'btn sm', title: 'What was downloaded more than once, why, and the settings behind it', onclick: () => openRepeatDownloads(arr, ctx, kind) }, 'Repeat downloads'),
        h('button', { class: 'btn sm', title: 'Where the space goes, largest titles and growth', onclick: () => openInsights(arr, ctx, kind) }, 'Insights'),
        h('button', { class: 'btn sm', title: `How ${ctx.service.label} reads a release name, and how each quality profile scores it`, onclick: () => openReleaseTester(ctx, ctx.service) }, 'Release tester'),
        h('button', { class: 'btn sm', title: 'Entries that waste searches or clutter the library, with bulk fixes', onclick: () => openTidyUp(arr, ctx, kind) }, 'Tidy up'),
        kind === 'movie' ? h('button', { class: 'btn sm', title: 'Trilogies and franchises you’ve started but not finished', onclick: () => openCollections(arr, ctx) }, 'Collections') : null,
        h('button', { class: 'btn sm', title: 'Titles nobody is likely to miss, to win back disk space', onclick: () => import('../lib/spacePlannerUI.js').then((m) => m.openSpacePlanner(ctx)) }, 'Free up space'),
        roleAllows('admin') ? h('button', { class: 'btn sm', title: 'Read-only checks: folders, download clients, hard links, Prowlarr sync', onclick: () => import('../lib/setupDoctorUI.js').then((m) => m.openSetupDoctor(ctx, { service: ctx.service.key })) }, 'Setup doctor') : null,
        sameTypeInstances(ctx).length ? h('button', { class: 'btn sm', title: 'Compare profiles, formats, naming and more with another instance', onclick: () => openCompare(arr, ctx) }, 'Compare with…') : null,
      ),
      roleAllows('admin') && !isLocalMode() ? arrSettingsSection(ctx, ctx.service, { reload }) : null,
      h('div', { class: 'section-title' }, 'Health'),
      healthList(health, { fix: () => openPathFix(arr, ctx, kind) }),
      ...diskSection(disks, ctx),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'System'),
      statusCard(arr, ctx, status, kind === 'series' ? 'Sonarr' : 'Radarr'),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Scheduled tasks'),
      tasksSection(arr, { app: ctx.service.label }),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Blocklist'),
      blocklistSection(blocklist, arr, reload),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Tags'),
      tagsSection(tags, arr, reload, kind),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Quality profiles'),
      profilesSection(profiles, formats, arr, reload, ctx),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '16px' } },
        h('div', { class: 'section-title', style: { margin: '0', flex: '1' } }, 'Custom formats'),
        roleAllows('admin') && !isLocalMode() ? h('button', { class: 'btn sm', onclick: () => openTrashSync(arr, ctx, kind, reload) }, 'Sync from TRaSH Guides…') : null),
      formatsSection(formats, profiles, arr, reload),
      releases || relErr ? h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Release profiles') : null,
      releases ? releaseSection({ releases, tags, indexers, arr: relArr, reload, multiIndexer: relArr !== arr })
        : relErr ? h('div', { class: 'dim' }, `Couldn’t read release profiles through Sonarr’s v5 API: ${relErr.message}`) : null,
      delays ? h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Delay profiles') : null,
      delays ? delaySection({ delays, tags, arr, reload }) : null,
    );
  } catch (err) {
    mount(root, empty('', 'Failed to load system info', err.message, { label: 'Retry', onClick: () => tabSystem(root, arr, ctx, kind) }));
  }
}

// Custom format editor: name, rename flag, and each condition's value,
// negate and required.
function editFormat(original, arr, reload) {
  let format = JSON.parse(JSON.stringify(original));
  const name = h('input', { class: 'input', value: format.name || '' });
  const rename = h('input', { type: 'checkbox', role: 'switch', checked: format.includeCustomFormatWhenRenaming ? 'checked' : null });
  let specs = {};
  const specList = h('div', { class: 'list' });
  // Apply pending edits before a structural change so nothing typed is lost.
  const restructure = (fn) => {
    try { format = fn(applyFormatEdits(format, { specs })); } catch (e) { toast(e.message, 'error'); return; }
    specs = {};
    paintSpecs();
  };
  const paintSpecs = () => mount(specList, ...(format.specifications || []).map((sp, i) => {
    const value = (sp.fields || []).find((f) => f && f.name === 'value');
    const valueInput = value ? h('input', { class: 'input mono', value: value.value == null ? '' : String(value.value), spellcheck: 'false', autocapitalize: 'off' }) : null;
    const negate = h('input', { type: 'checkbox', role: 'switch', checked: sp.negate ? 'checked' : null });
    const required = h('input', { type: 'checkbox', role: 'switch', checked: sp.required ? 'checked' : null });
    const sync = () => { specs[i] = { negate: negate.checked, required: required.checked, ...(valueInput ? { value: valueInput.value } : {}) }; };
    [negate, required].forEach((el) => el.addEventListener('change', sync));
    if (valueInput) valueInput.addEventListener('input', sync);
    return h('div', { class: 'row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '6px' } },
      h('div', { class: 'row-title', style: { fontSize: '13px' } }, formatSpecSummary({ ...sp, negate: false, required: false }).label),
      valueInput,
      h('div', { class: 'meta-line' }, h('label', {}, negate, ' Negate'), h('label', {}, required, ' Required'),
        h('span', { style: { marginLeft: 'auto', display: 'flex', gap: '6px' } },
          h('button', { class: 'btn sm', type: 'button', onclick: () => restructure((f) => duplicateFormatSpec(f, i)) }, 'Duplicate'),
          h('button', { class: 'btn sm danger confirm-btn', type: 'button', disabled: (format.specifications || []).length <= 1 ? 'disabled' : null, onclick: () => restructure((f) => removeFormatSpec(f, i)) }, 'Remove'))));
  }));
  paintSpecs();
  const save = async (btn) => {
    let next;
    try { next = applyFormatEdits(format, { name: name.value, includeCustomFormatWhenRenaming: rename.checked, specs }); }
    catch (e) { toast(e.message, 'error'); return; }
    btn.disabled = true;
    try { await arr.put(`customformat/${format.id}`, next); toast(`Saved ${next.name}`, 'success'); closeModal(); reload(); }
    catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
  const saveBtn = h('button', { class: 'btn primary', onclick: () => save(saveBtn) }, 'Save');
  openModal({
    title: `Edit ${format.name}`, wide: true,
    body: h('div', { class: 'pw-form' },
      h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, 'Name'), name),
      h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, 'Include in renaming'), h('span', { class: 'pw-toggle' }, rename)),
      h('div', { class: 'section-title', style: { margin: '12px 0 6px' } }, 'Conditions'),
      specList,
      h('p', { class: 'dim settings-copy' }, 'Values are .NET regular expressions where the condition matches text; Sonarr/Radarr check them when you save. Duplicate a condition to make a new one of the same kind.')),
    footer: h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', width: '100%' } }, h('button', { class: 'btn', onclick: closeModal }, 'Cancel'), saveBtn),
  });
}

function infoRow(label, value) {
  return h('div', { class: 'setting-row' }, h('span', { class: 'dim' }, label), h('span', { class: 'right' }, value));
}

/** A System tab's Health list. `fix` (optional) opens Fix paths for a path problem. */
export function healthList(health, { fix } = {}) {
  if (!(health && health.length)) return h('div', { class: 'dim', style: { marginBottom: '16px' } }, 'No health issues — all good.');
  return h('div', { class: 'list' }, ...health.map((c) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '14px' } }, c.message || c.source),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        h('span', { class: `pill ${HEALTH_CLS[c.type] || 'muted'}` }, c.type || 'notice'),
        c.source ? h('span', { class: 'dim' }, c.source) : null,
        c.wikiUrl ? h('a', { class: 'btn sm', href: c.wikiUrl, target: '_blank', rel: 'noopener noreferrer' }, 'More info') : null,
        fix && isPathHealth(c) ? h('button', { class: 'btn sm primary', onclick: fix }, 'Fix paths') : null,
      ),
    ),
  )));
}

/** A System tab's Disk space heading (with Forecast) and each disk, with its forecast line. */
export function diskSection(disks, ctx) {
  return [
    h('div', { class: 'section-title', style: { marginTop: '16px', display: 'flex', alignItems: 'center', gap: '8px' } }, 'Disk space', h('span', { style: { flex: '1' } }),
      h('button', { class: 'btn sm', title: 'When each disk is likely to fill, from daily readings', onclick: () => openDiskForecast(ctx) }, 'Forecast')),
    h('div', { class: 'list' }, ...(disks || []).map((d) => {
      const used = (d.totalSpace || 0) - (d.freeSpace || 0);
      const p = d.totalSpace ? (used / d.totalSpace) * 100 : 0;
      // The forecast line, for disks that hold this app's root folders.
      const fc = h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '4px' } });
      forecastFor(ctx.service.key, d.path).then((f) => { if (f) mount(fc, forecastLine(f)); else fc.remove(); });
      return h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title', style: { fontSize: '14px' } }, d.path || d.label || 'Disk'),
          h('div', { class: 'meta-line', style: { marginTop: '4px' } },
            h('span', {}, `${fmtBytes(d.freeSpace)} free of ${fmtBytes(d.totalSpace)}`),
            h('span', { class: `pill ${p > 90 ? 'down' : p > 75 ? 'warn' : 'ok'}` }, `${Math.round(p)}% used`),
          ),
          h('div', { class: 'progress' }, h('span', { style: { width: pct(p) } })),
          fc,
        ),
      );
    })),
  ];
}

/** A System tab's status card: version, OS, runtime, Docker and (admins) updates. */
export function statusCard(arr, ctx, status, appName) {
  return h('div', { class: 'card' },
    infoRow('Version', status.version || '—'),
    infoRow('App', status.appName || appName),
    infoRow('OS', status.osName ? `${status.osName} ${status.osVersion || ''}`.trim() : '—'),
    infoRow('Runtime', status.runtimeVersion ? `${status.runtimeName || ''} ${status.runtimeVersion}`.trim() : '—'),
    infoRow('Docker', status.isDocker ? 'Yes' : 'No'),
    roleAllows('admin') ? infoRow('Updates', updateLine(arr, { app: ctx.service.label, version: status.version })) : null,
  );
}

// Blocklist: newest first, 20 at a time with "Load more", per-item remove
// and "Clear all" (bulk delete of every entry). Also used by the book page.
export function blocklistSection(first, arr, reload) {
  const wrap = h('div', {});
  let records = [...((first && first.records) || [])];
  let total = (first && first.totalRecords) || records.length;
  let page = 1;
  const row = (b) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '13px', wordBreak: 'break-all' } }, b.sourceTitle || 'Unknown'),
      h('div', { class: 'meta-line', style: { marginTop: '2px' } },
        b.protocol ? h('span', { class: 'pill muted' }, b.protocol) : null,
        b.quality && b.quality.quality ? h('span', { class: 'pill info' }, b.quality.quality.name) : null,
        b.indexer ? h('span', {}, b.indexer) : null,
        b.date ? timeEl(b.date) : null,
        b.message ? h('span', { class: 'dim' }, b.message) : null,
      ),
    ),
    h('div', { class: 'row-actions' }, h('button', { class: 'btn sm danger', title: 'Allow this release to be grabbed again', onclick: async () => {
      try { await arr.del(`blocklist/${b.id}`); records = records.filter((x) => x.id !== b.id); total -= 1; paint(); toast('Removed from blocklist', 'success'); }
      catch (e) { toast(e.message, 'error'); }
    } }, 'Remove')),
  );
  const more = async (btn) => {
    btn.disabled = true;
    try {
      const next = await arr.get(`blocklist?page=${page + 1}&pageSize=20&sortKey=date&sortDirection=descending`);
      page += 1; records = records.concat(next.records || []); total = next.totalRecords ?? total; paint();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
  const clearAll = () => confirmModal({
    title: 'Clear blocklist', message: `Remove all ${total} blocklisted releases? They can be grabbed again.`, confirmLabel: 'Clear all', danger: true,
    onConfirm: async () => {
      try {
        const all = await arr.get(`blocklist?page=1&pageSize=${Math.max(total, 1)}`);
        const ids = (all.records || []).map((b) => b.id);
        if (ids.length) await arr.del('blocklist/bulk', { ids });
        toast(`Cleared ${ids.length} blocklist entr${ids.length === 1 ? 'y' : 'ies'}`, 'success');
        reload();
      } catch (e) { toast(e.message, 'error'); }
    },
  });
  function paint() {
    if (!records.length) { mount(wrap, h('div', { class: 'dim' }, 'Blocklist is empty.')); return; }
    const moreBtn = records.length < total ? h('button', { class: 'btn sm', onclick: (e) => more(e.currentTarget) }, `Load more (${total - records.length} left)`) : null;
    mount(wrap,
      h('div', { class: 'meta-line', style: { marginBottom: '8px' } }, h('span', { class: 'dim' }, `${total} blocklisted`), h('button', { class: 'btn sm danger', onclick: clearAll }, 'Clear all')),
      h('div', { class: 'list' }, ...records.map(row)),
      moreBtn ? h('div', { style: { marginTop: '8px' } }, moreBtn) : null);
  }
  paint();
  return wrap;
}

// Quality profiles (read-only): allowed qualities, cutoff, upgrades and the
// custom format scores. Tap a profile for the full breakdown.
function profilesSection(profiles, formats, arr, reload, ctx) {
  const list = profiles || [];
  if (!list.length) return h('div', { class: 'dim' }, 'No quality profiles.');
  return h('div', { class: 'list' }, ...list.map((p) => {
    const sum = profileSummary(p, formats);
    return h('div', { class: 'row clickable', role: 'button', tabindex: '0', onclick: () => openProfile(sum, p, formats, arr, reload, ctx) },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title', style: { fontSize: '14px' } }, p.name),
        h('div', { class: 'meta-line', style: { marginTop: '2px' } },
          h('span', { class: 'pill info' }, `${sum.qualities.length} qualities`),
          sum.cutoff ? h('span', {}, `Cutoff: ${sum.cutoff}`) : null,
          h('span', { class: `pill ${sum.upgradeAllowed ? 'ok' : 'muted'}` }, sum.upgradeAllowed ? 'Upgrades on' : 'No upgrades'),
          sum.scored.length ? h('span', { class: 'dim' }, `${sum.scored.length} scored formats`) : null,
        ),
      ),
    );
  }));
}

function openProfile(sum, profile, formats, arr, reload, ctx) {
  const canEdit = roleAllows('admin');
  const canCopy = canEdit && ctx && !isLocalMode() && sameTypeInstances(ctx).length > 0;
  const sec = (t) => h('div', { class: 'section-title', style: { margin: '14px 0 6px' } }, t);
  openModal({
    title: sum.name,
    body: h('div', {},
      infoRow('Upgrades', sum.upgradeAllowed ? 'Allowed' : 'Off'),
      infoRow('Upgrade until', sum.cutoff || '—'),
      infoRow('Minimum format score', String(sum.minFormatScore)),
      infoRow('Upgrade until format score', String(sum.cutoffFormatScore)),
      sec('Allowed qualities (best first)'),
      h('div', { class: 'meta-line', style: { flexWrap: 'wrap', gap: '6px' } }, ...sum.qualities.map((name) => h('span', { class: `pill ${name === sum.cutoff ? 'ok' : 'muted'}` }, name))),
      sec('Custom format scores'),
      sum.scored.length
        ? h('div', { class: 'list' }, ...sum.scored.map((f) => h('div', { class: 'row' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title', style: { fontSize: '13px' } }, f.name)), h('span', { class: `pill ${f.score > 0 ? 'ok' : 'down'}` }, f.score > 0 ? `+${f.score}` : String(f.score)))))
        : h('div', { class: 'dim' }, 'No custom formats are scored in this profile.'),
      canEdit ? null : h('p', { class: 'dim settings-copy' }, 'Only admins can edit profiles.')),
    footer: h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', width: '100%' } },
      h('button', { class: 'btn', onclick: closeModal }, 'Close'),
      canCopy ? h('button', { class: 'btn', title: 'Copy this profile, with the custom formats it scores, to another instance', onclick: () => openCopyProfile(ctx, ctx.service, { profileId: profile.id }) }, 'Copy to…') : null,
      canEdit ? h('button', { class: 'btn primary', onclick: () => editProfile(profile, formats, arr, reload) }, 'Edit') : null),
  });
}

// Profile editor: name, upgrades, allowed qualities, cutoff, format scores.
function editProfile(original, formats, arr, reload) {
  // Reordering works on a working copy; allowed ticks are applied to it as
  // they change so moves keep them.
  let profile = JSON.parse(JSON.stringify(original));
  let rows = profileRows(profile);
  const allowed = {};
  const name = h('input', { class: 'input', value: profile.name || '' });
  const upgrades = h('input', { type: 'checkbox', role: 'switch', checked: profile.upgradeAllowed ? 'checked' : null });
  const cutoff = h('select', { class: 'input' });
  const paintCutoff = () => {
    const current = Number(cutoff.value || profile.cutoff);
    mount(cutoff, ...rows.filter((r) => (allowed[r.index] ?? r.allowed)).map((r) => h('option', { value: String(r.cutoffId), selected: r.cutoffId === current ? 'selected' : null }, r.name)));
  };
  const qualityList = h('div', { class: 'list' });
  const move = (rowIdx, delta) => {
    profile = applyProfileEdits(profile, { allowed });
    for (const k of Object.keys(allowed)) delete allowed[k];
    profile = moveProfileItem(profile, rowIdx, delta);
    rows = profileRows(profile);
    paintRows();
    const btns = [...qualityList.querySelectorAll(`[data-row="${rowIdx + delta}"] button`)];
    const want = btns[delta < 0 ? 0 : 1];
    (want && !want.disabled ? want : btns.find((b) => !b.disabled))?.focus();
  };
  function paintRows() {
    mount(qualityList, ...rows.map((r, i) => {
      const box = h('input', { type: 'checkbox', checked: (allowed[r.index] ?? r.allowed) ? 'checked' : null, 'aria-label': `Allow ${r.name}` });
      box.addEventListener('change', () => { allowed[r.index] = box.checked; paintCutoff(); });
      return h('div', { class: 'row', dataset: { row: String(i) } },
        h('label', { style: { display: 'flex', gap: '10px', alignItems: 'center', flex: '1', cursor: 'pointer' } }, box, h('span', { class: 'row-title', style: { fontSize: '13px' } }, r.name, r.group ? h('span', { class: 'pill muted', style: { marginLeft: '6px' } }, 'group') : null)),
        h('div', { class: 'row-actions' },
          h('button', { class: 'btn sm', type: 'button', disabled: i === 0 ? 'disabled' : null, 'aria-label': `Move ${r.name} up`, onclick: () => move(i, -1) }, '↑'),
          h('button', { class: 'btn sm', type: 'button', disabled: i === rows.length - 1 ? 'disabled' : null, 'aria-label': `Move ${r.name} down`, onclick: () => move(i, 1) }, '↓')));
    }));
    paintCutoff();
  }
  paintRows();
  const num = (v) => h('input', { class: 'input', type: 'number', step: '1', value: String(v ?? 0), style: { maxWidth: '120px' } });
  const minScore = num(profile.minFormatScore);
  const cutoffScore = num(profile.cutoffFormatScore);
  const minUpgrade = num(profile.minUpgradeFormatScore ?? 1);
  const scoreInputs = (formats || []).map((f) => {
    const fi = (profile.formatItems || []).find((x) => x.format === f.id);
    return [f, num(fi ? fi.score : 0)];
  });
  const field = (label, control) => h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, label), control);
  const save = async (btn) => {
    let next;
    try {
      next = applyProfileEdits(profile, {
        name: name.value, upgradeAllowed: upgrades.checked, allowed, cutoff: cutoff.value,
        minFormatScore: minScore.value, cutoffFormatScore: cutoffScore.value, minUpgradeFormatScore: minUpgrade.value,
        scores: Object.fromEntries(scoreInputs.map(([f, input]) => [f.id, input.value])),
      });
    } catch (e) { toast(e.message, 'error'); return; }
    btn.disabled = true;
    try { await arr.put(`qualityprofile/${profile.id}`, next); toast(`Saved ${next.name}`, 'success'); closeModal(); reload(); }
    catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
  const saveBtn = h('button', { class: 'btn primary', onclick: () => save(saveBtn) }, 'Save');
  openModal({
    title: `Edit ${profile.name}`, wide: true,
    body: h('div', { class: 'pw-form' },
      field('Name', name),
      field('Upgrades allowed', h('span', { class: 'pw-toggle' }, upgrades)),
      field('Upgrade until', cutoff),
      h('div', { class: 'section-title', style: { margin: '12px 0 6px' } }, 'Allowed qualities (best first)'),
      qualityList,
      h('div', { class: 'section-title', style: { margin: '12px 0 6px' } }, 'Custom format scores'),
      field('Minimum format score', minScore),
      field('Upgrade until format score', cutoffScore),
      field('Minimum score increment', minUpgrade),
      ...scoreInputs.map(([f, input]) => field(f.name, input)),
      h('p', { class: 'dim settings-copy' }, 'Higher in the list is preferred. Grouping qualities still happens in Sonarr/Radarr.')),
    footer: h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', width: '100%' } }, h('button', { class: 'btn', onclick: closeModal }, 'Cancel'), saveBtn),
  });
}

function formatsSection(formats, profiles, arr, reload) {
  const canEdit = roleAllows('admin');
  const list = formats || [];
  if (!list.length) return h('div', { class: 'dim' }, 'No custom formats.');
  return h('div', { class: 'list' }, ...list.map((f) => {
    const usedBy = (profiles || []).filter((p) => (p.formatItems || []).some((fi) => fi.format === f.id && fi.score)).map((p) => {
      const score = p.formatItems.find((fi) => fi.format === f.id).score;
      return `${p.name} ${score > 0 ? '+' : ''}${score}`;
    });
    return h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title', style: { fontSize: '14px' } }, f.name),
        h('div', { class: 'meta-line', style: { marginTop: '2px', flexWrap: 'wrap' } },
          ...(f.specifications || []).map((sp) => h('span', { class: 'pill muted', title: formatSpecSummary(sp).detail }, formatSpecSummary(sp).label)),
          usedBy.length ? h('span', { class: 'dim' }, `Scored in: ${usedBy.join(', ')}`) : h('span', { class: 'dim' }, 'Not scored in any profile'),
        ),
      ),
      canEdit ? h('div', { class: 'row-actions' }, h('button', { class: 'btn sm', onclick: () => editFormat(f, arr, reload) }, 'Edit')) : null,
    );
  }));
}

// Tags with usage counts. Rename and delete are admin actions in Sonarr/Radarr
// terms (they change every item using the tag); per-item tags are edited from
// an item's Edit screen or in bulk from the library.
function tagsSection(tags, arr, reload, kind) {
  const list = tagUsage(tags, kind);
  const input = h('input', { class: 'input', placeholder: 'New tag label', style: { maxWidth: '220px' } });
  const add = async () => {
    if (!input.value.trim()) return;
    try { await arr.post('tag', { label: input.value.trim() }); toast('Tag added', 'success'); reload(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const rename = (t) => {
    const field = h('input', { class: 'input', value: t.label });
    const save = async () => {
      const label = field.value.trim();
      if (!label || label === t.label) { closeModal(); return; }
      try { await arr.put(`tag/${t.id}`, { id: t.id, label }); toast('Tag renamed', 'success'); closeModal(); reload(); }
      catch (e) { toast(e.message, 'error'); }
    };
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    openModal({ title: `Rename “${t.label}”`, body: h('div', {}, field, h('p', { class: 'dim settings-copy' }, t.total ? `Used by ${t.summary}.` : 'Not used yet.')),
      footer: h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', width: '100%' } }, h('button', { class: 'btn', onclick: closeModal }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, 'Rename')) });
  };
  const remove = (t) => confirmModal({
    title: 'Delete tag', message: t.total ? `“${t.label}” is used by ${t.summary}. Deleting it removes it from all of them.` : `Delete “${t.label}”?`, confirmLabel: 'Delete', danger: true,
    onConfirm: async () => { try { await arr.del(`tag/${t.id}`); toast('Tag deleted', 'success'); reload(); } catch (e) { toast(e.message, 'error'); } },
  });
  return h('div', {},
    list.length ? h('div', { class: 'list', style: { marginBottom: '10px' } }, ...list.map((t) => h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title', style: { fontSize: '14px' } }, t.label),
        h('div', { class: 'meta-line', style: { marginTop: '2px' } }, h('span', { class: 'dim' }, t.total ? `Used by ${t.summary}` : 'Unused'))),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn sm', onclick: () => rename(t) }, 'Rename'),
        h('button', { class: 'btn sm danger', onclick: () => remove(t) }, 'Delete')),
    ))) : h('div', { class: 'dim', style: { marginBottom: '10px' } }, 'No tags'),
    h('div', { class: 'meta-line', style: { gap: '8px' } }, input, h('button', { class: 'btn sm', onclick: add }, 'Add tag')),
  );
}

// What the Wanted tab reads and runs for each kind of app.
const WANTED = {
  series: { include: 'includeSeries=true', missing: 'MissingEpisodeSearch', cutoff: 'CutoffUnmetEpisodeSearch' },
  movie: { include: 'includeMovie=true', missing: 'MissingMoviesSearch', cutoff: 'CutoffUnmetMoviesSearch' },
  music: { include: 'includeArtist=true', missing: 'MissingAlbumSearch', cutoff: 'CutoffUnmetAlbumSearch' },
};

/** The Wanted tab. `kind` is 'series' (Sonarr, Whisparr), 'movie' (Radarr) or 'music' (Lidarr). */
export async function tabWanted(root, arr, ctx, kind, mode = 'missing') {
  mount(root, skeletonList());
  try {
    const w = WANTED[kind] || WANTED.movie;
    const endpoint = mode === 'cutoff' ? 'wanted/cutoff' : 'wanted/missing';
    const data = await arr.get(`${endpoint}?page=1&pageSize=50&sortDirection=descending&${w.include}`);
    const records = (data && data.records) || [];
    const seg = (m, label) => h('button', { class: `view-seg ${mode === m ? 'active' : ''}`, onclick: () => { if (mode !== m) tabWanted(root, arr, ctx, kind, m); } }, label);
    const toggle = h('div', { class: 'view-toggle wanted-toggle', role: 'group', 'aria-label': 'Wanted list' }, seg('missing', 'Missing'), seg('cutoff', 'Cutoff unmet'));
    const cmd = mode === 'cutoff' ? w.cutoff : w.missing;
    const searchAll = h('button', { class: 'btn sm primary', title: 'Search all ' + (mode === 'cutoff' ? 'cutoff-unmet' : 'missing') + ' items', onclick: async () => {
      try { await arr.post('command', { name: cmd }); toast(`Searching all ${mode === 'cutoff' ? 'cutoff-unmet' : 'missing'} items…`, 'success'); }
      catch (e) { toast(e.message, 'error'); }
    } }, 'Search all');
    const head = h('div', { class: 'lib-head', style: { justifyContent: 'space-between', marginBottom: '12px' } }, toggle, searchAll);
    if (!records.length) return mount(root, head, empty('', mode === 'cutoff' ? 'Nothing below cutoff' : 'Nothing missing', 'Everything monitored is satisfied.'));
    mount(root, head, h('div', { class: 'list' }, ...records.map((r) => wantedRow(r, arr, kind))));
  } catch (err) {
    mount(root, empty('', 'Failed to load wanted', err.message, { label: 'Retry', onClick: () => tabWanted(root, arr, ctx, kind, mode) }));
  }
}

function wantedRow(r, arr, kind) {
  if (kind === 'music') return wantedAlbumRow(r, arr);
  const isSeries = kind === 'series';
  const title = isSeries
    ? `${(r.series && r.series.title) || 'Unknown'} · S${String(r.seasonNumber ?? 0).padStart(2, '0')}E${String(r.episodeNumber ?? 0).padStart(2, '0')}`
    : `${r.title || 'Unknown'}${r.year ? ` (${r.year})` : ''}`;
  const search = async () => {
    try {
      if (isSeries) await arr.post('command', { name: 'EpisodeSearch', episodeIds: [r.id] });
      else await arr.post('command', { name: 'MoviesSearch', movieIds: [r.id] });
      toast('Searching…', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };
  return h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '14px' } }, isSeries ? title : `${r.title || 'Unknown'}`, isSeries ? null : h('span', { class: 'dim' }, r.year ? ` (${r.year})` : '')),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        isSeries && r.title ? h('span', { class: 'dim' }, r.title) : null,
        (isSeries ? r.airDateUtc : (r.inCinemas || r.digitalRelease)) ? timeEl(isSeries ? r.airDateUtc : (r.digitalRelease || r.inCinemas)) : null,
      ),
    ),
    h('div', { class: 'row-actions' }, h('button', { class: 'btn sm', onclick: search }, 'Search')),
  );
}

// Lidarr: one album, with its artist and release date, and Search.
function wantedAlbumRow(r, arr) {
  const search = async () => {
    try { await arr.post('command', { name: 'AlbumSearch', albumIds: [r.id] }); toast('Searching…', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  };
  const artist = r.artist && r.artist.artistName;
  return h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '14px' } }, artist ? `${artist} — ${r.title || 'Unknown'}` : (r.title || 'Unknown')),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        r.albumType ? h('span', { class: 'dim' }, r.albumType) : null,
        r.releaseDate ? h('span', { class: 'dim' }, `Released ${bookDate(r.releaseDate)}`) : null,
      ),
    ),
    h('div', { class: 'row-actions' }, h('button', { class: 'btn sm', onclick: search }, 'Search')),
  );
}

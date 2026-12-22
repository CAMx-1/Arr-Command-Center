import { h, mount, spinner, skeletonList, empty, toast, fmtBytes, timeEl, pct, tabs, confirmModal } from '../lib/ui.js';
import { bookDate } from '../lib/readarrLibrary.js';
import { createBookServiceClient, BINDERY_HISTORY_FILTERS, binderyEventInfo, binderyEventDetail } from '../lib/bookServices.js';
import { openPathFix } from '../lib/pathFix.js';
import { roleAllows } from '../lib/roleUi.js';
import { openTidyUp } from '../lib/tidyUpUI.js';
import { actionGroup } from '../lib/actions.js';
import { openRemoveQueueDialog, removeWithUndo } from '../lib/queueActions.js';
import { tabWanted as arrWanted, healthList, diskSection, statusCard, blocklistSection } from './arrSystem.js';
import { tabArrHistory } from '../lib/arrHistory.js';
import { tabLogs } from '../lib/bookLogsUI.js';
import { tasksSection } from '../lib/arrMaintenance.js';
import { isLocalMode } from '../lib/connections.js';

// Lidarr (music) and Bindery (books) panels. Readarr and Readarr-compatible
// apps such as Chaptarr have their own page (views/readarr.js), which uses the
// Readarr notices below. Tabs follow Sonarr and Radarr: Library, Calendar,
// Wanted, Queue, History, and for Lidarr System and Logs. Lidarr's Wanted
// and History are Sonarr's (the same API); Bindery's are its own, as its API
// has no cutoff list and filters its history by one event type at a time.
const CFG = {
  lidarr: {
    libPath: 'artist', libNoun: 'artists', nameKey: 'artistName', icon: '🎵',
    stat: (s) => `${(s.statistics && s.statistics.albumCount) || 0} albums · ${(s.statistics && s.statistics.trackFileCount) || 0} tracks · ${fmtBytes((s.statistics && s.statistics.sizeOnDisk) || 0)}`,
    calTitle: (r) => `${(r.artist && r.artist.artistName) || ''} — ${r.title}`,
  },
  bindery: {
    libPath: 'author', libNoun: 'authors', nameKey: 'authorName', icon: '📚',
    stat: (s) => `${(s.statistics && s.statistics.bookCount) || 0} books · ${(s.statistics && s.statistics.availableBookCount) || 0} available · ${(s.statistics && s.statistics.wantedBookCount) || 0} wanted`,
    calTitle: (r) => `${(r.author && r.author.authorName) || ''} — ${r.title}`,
  },
};
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function renderLidarr(root, ctx) { return renderMB(root, ctx, 'lidarr'); }
export function renderBindery(root, ctx) { return renderMB(root, ctx, 'bindery'); }

function renderMB(root, ctx, type) {
  const svc = ctx.service;
  const lidarr = type === 'lidarr';
  // Lidarr: re-point artists whose folders moved (same tool as Sonarr/Radarr),
  // and Tidy up (same rules as Sonarr/Radarr).
  const tidy = lidarr && svc.configured
    ? h('button', { class: 'btn', title: 'Entries that waste searches or clutter the library, with bulk fixes', onclick: () => openTidyUp(ctx.api.arrV1(svc.key), ctx, 'artist') }, 'Tidy up') : null;
  const fix = lidarr && svc.configured && roleAllows('admin')
    ? h('button', { class: 'btn', title: 'Find artist folders that moved and re-point them', onclick: () => openPathFix(ctx.api.arrV1(svc.key), ctx, 'artist') }, 'Fix paths') : null;
  ctx.setActions(tidy, fix);
  if (!svc.configured) return mount(root, empty(CFG[type].icon, `${svc.label} isn’t configured`, 'Set the URL and API key in Settings.'));
  const cfg = CFG[type];
  const client = createBookServiceClient(ctx.api, svc);
  // Lidarr speaks the same API as Sonarr and Radarr (v1), so its Wanted,
  // Queue, History, System and Logs are theirs.
  const arr = lidarr ? ctx.api.arrV1(svc.key) : null;
  const body = h('div', {});
  const bar = tabs(body, [
    { id: 'library', label: 'Library', render: (c) => tabLibrary(c, client, cfg) },
    { id: 'calendar', label: 'Calendar', render: (c) => tabCalendar(c, client, cfg) },
    { id: 'wanted', label: 'Wanted', render: (c) => (lidarr ? arrWanted(c, arr, ctx, 'music') : binderyWanted(c, client)) },
    { id: 'queue', label: 'Queue', render: (c) => tabQueue(c, client, cfg, arr) },
    { id: 'history', label: 'History', render: (c) => (lidarr ? tabArrHistory(c, arr, ctx, 'music') : binderyHistory(c, client, ctx)) },
    lidarr ? { id: 'system', label: 'System', render: (c) => lidarrSystem(c, arr, ctx) } : null,
    // Log files name paths and hosts: admins only (roles.js).
    lidarr && roleAllows('admin') ? { id: 'logs', label: 'Logs', render: (c) => tabLogs(c, arr, ctx, isLocalMode() ? {} : { folders: () => import('../lib/setupDoctorUI.js').then((m) => m.openSetupDoctor(ctx, { service: svc.key })) }) } : null,
  ].filter(Boolean), `tabs-${svc.key}`, {
    activeId: ctx.params.tab,
    onChange: (id) => ctx.setParams({ tab: id === 'library' ? '' : id }),
  });
  const notice = h('div', {});
  mount(root, notice, bar, body);
  if (type === 'bindery') mount(notice, migrationNotice(ctx, type));
}

// Readarr-compatible forks (Chaptarr and others) use the Readarr type but are
// still maintained, so the archived-Readarr notice only shows for Readarr itself.
export async function showReadarrNotice(slot, ctx, svc) {
  let appName = '';
  try { appName = String((await ctx.api.arrV1(svc.key).get('system/status'))?.appName || ''); } catch { /* unknown: treat as Readarr */ }
  if (appName && appName.toLowerCase() !== 'readarr') return;
  if (slot.isConnected) mount(slot, migrationNotice(ctx, 'readarr'));
}

function migrationNotice(ctx, type) {
  if (type !== 'bindery' && type !== 'readarr') return null;
  const services = Object.values(ctx.state?.config?.services || {});
  const peers = services.filter((svc) => svc.type === (type === 'bindery' ? 'readarr' : 'bindery') && svc.configured);
  const guide = h('a', {
    class: 'btn sm',
    href: 'https://github.com/vavallee/bindery/blob/main/docs/Migrating-From-Readarr-Wiki.md',
    target: '_blank',
    rel: 'noopener noreferrer',
  }, 'Migration guide');
  const openPeer = peers.length
    ? h('button', { class: 'btn sm', onclick: () => { location.hash = `#/${peers[0].key}`; } }, type === 'bindery' ? 'Open Readarr fallback' : 'Open Bindery')
    : null;
  const message = type === 'bindery'
    ? 'Migrating from Readarr? In Bindery, open Settings → Import and upload readarr.db. Bindery imports authors, indexers, download clients, and blocklist. Keep Readarr connected here as a separate fallback until you verify the migration; ArrCC never sends a destructive action to the other service automatically.'
    : peers.length
      ? 'Readarr was archived in June 2025. Bindery is configured, while this Readarr connection remains available as an explicit legacy fallback. Actions on this page still target Readarr only.'
      : 'Readarr was archived in June 2025. Bindery can import your readarr.db from Bindery Settings → Import. This legacy Readarr connection remains supported as a fallback while you migrate.';
  return h('div', { class: 'card', style: { marginBottom: '12px' } },
    h('div', { style: { fontWeight: '700', marginBottom: '6px' } }, type === 'bindery' ? 'Readarr migration' : 'Legacy Readarr'),
    h('p', { class: 'dim settings-copy' }, message),
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, openPeer, guide),
  );
}

async function tabLibrary(root, client, cfg) {
  mount(root, spinner());
  try {
    const items = await client.library();
    if (!items || !items.length) return mount(root, empty(cfg.icon, `No ${cfg.libNoun}`, 'Nothing in this library yet.'));
    const rows = items.map((it) => h('div', { class: 'row' },
      h('div', { class: 'poster', style: { width: '40px', height: '40px', fontSize: '18px' } }, cfg.icon),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, it[cfg.nameKey] || 'Unknown'),
        h('div', { class: 'meta-line', style: { marginTop: '4px' } },
          it.monitored ? h('span', { class: 'pill ok' }, 'Monitored') : h('span', { class: 'pill muted' }, 'Unmonitored'),
          h('span', {}, cfg.stat(it)),
        ),
      ),
    ));
    mount(root, h('div', { class: 'section-title' }, `${items.length} ${cfg.libNoun}`), h('div', { class: 'list' }, ...rows));
  } catch (e) { mount(root, empty('⚠️', 'Failed to load', e.message)); }
}

// Bindery's Wanted: its missing books, newest first, with Search all. Its API
// has no "cutoff unmet" list (it upgrades ebooks with its own sweep), so
// there's no Missing / Cutoff unmet switch.
async function binderyWanted(root, client) {
  mount(root, skeletonList());
  try {
    const { items, total } = await client.wantedPage(50);
    const searchAll = total && roleAllows('write')
      ? h('button', { class: 'btn sm primary', 'data-needs': 'write', title: 'Search for every missing book', onclick: () => searchAllWanted(client, total) }, 'Search all') : null;
    const head = h('div', { class: 'lib-head', style: { justifyContent: 'space-between', marginBottom: '12px' } },
      h('span', { class: 'dim' }, total ? `${plural(total, 'book')} missing` : ''), searchAll);
    if (!items.length) return mount(root, head, empty('✅', 'Nothing missing', 'Every monitored book is on disk.'));
    mount(root, head, h('div', { class: 'list' }, ...items.map((r) => binderyWantedRow(r, client))),
      total > items.length ? h('div', { class: 'dim', style: { textAlign: 'center', padding: '14px 0 4px', fontSize: '13px' } }, `The newest ${items.length} of ${total} are shown. Search all covers every one.`) : null);
  } catch (e) { mount(root, empty('⚠️', 'Failed to load wanted books', e.message, { label: 'Retry', onClick: () => binderyWanted(root, client) })); }
}

function binderyWantedRow(r, client) {
  const author = (r.author && r.author.authorName) || r.authorName;
  return h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '14px' } }, [author, r.title].filter(Boolean).join(' — ') || 'Unknown'),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        r.mediaType && r.mediaType !== 'both' ? h('span', { class: 'dim' }, r.mediaType === 'audiobook' ? 'Audiobook' : 'Ebook') : null,
        r.releaseDate ? h('span', { class: 'dim' }, `Released ${bookDate(r.releaseDate)}`) : null),
    ),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn sm', 'data-needs': 'write', title: 'Search now', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Searching…';
        try { await client.search(r.id); toast('Searching…', 'success'); b.textContent = 'Searched'; }
        catch (err) { toast(err.message, 'error'); b.disabled = false; b.textContent = 'Search'; }
      } }, 'Search'),
    ),
  );
}

// Every missing book, through Bindery's bulk search (it searches a few at a
// time). Asks first for more than ten, as Readarr's and Chaptarr's pages do.
function searchAllWanted(client, total) {
  const go = async () => {
    try {
      const ids = await client.wantedIds();
      if (!ids.length) { toast('No book is missing', 'info'); return; }
      const res = await client.searchMany(ids);
      if (res.refused) toast(res.refused, 'error', 9000);
      else toast(`Searching for ${plural(ids.length, 'book')}…`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  };
  if (total <= 10) return go();
  confirmModal({
    title: 'Search for many books?',
    message: `This searches your indexers for ${plural(total, 'book')} (every missing book). Bindery searches a few at a time, and indexers often limit how many searches they allow a day.`,
    confirmLabel: `Search ${plural(total, 'book')}`,
    onConfirm: go,
  });
  return null;
}

async function tabQueue(root, client, cfg, arr) {
  mount(root, spinner());
  try {
    const recs = await client.queue();
    if (!recs.length) return mount(root, empty('📥', 'Queue is empty', 'Nothing downloading.'));
    const reload = () => tabQueue(root, client, cfg, arr);
    const rows = recs.map((r) => {
      const s = Number(r.size) || 0; const left = Number(r.sizeleft) || 0; const prog = s > 0 ? ((s - left) / s) * 100 : 0;
      const problem = /warning|stalled|failed|error/i.test(`${r.status} ${r.trackedDownloadStatus} ${r.errorMessage || ''}`);
      const row = h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, r.title || `#${r.id}`),
          h('div', { class: 'meta-line', style: { marginTop: '4px' } },
            h('span', { class: `pill ${problem ? 'warn' : 'info'}` }, r.status || 'downloading'),
            h('span', {}, `${fmtBytes(s - left)} / ${fmtBytes(s)}`),
            r.errorMessage ? h('span', { class: 'dim' }, r.errorMessage) : null,
          ),
          h('div', { class: 'progress' }, h('span', { style: { width: pct(prog) } })),
        ),
        queueRowActions(r, { client, arr, reload, getRow: () => row }),
      );
      return row;
    });
    mount(root, h('div', { class: 'section-title' }, `${recs.length} downloading`), h('div', { class: 'list' }, ...rows));
  } catch (e) { mount(root, empty('⚠️', 'Failed to load', e.message)); }
}

// Remove… (and, for Lidarr, Blocklist & search), named and placed as on the
// Sonarr and Radarr queues. Bindery's API can only remove a download from its
// queue and the download client, so it asks before doing that.
function queueRowActions(r, { client, arr, reload, getRow }) {
  if (arr) {
    return actionGroup([
      { label: 'Remove…', title: 'Remove, optionally blocklist and search again', variant: 'danger', primary: true, onClick: (e) => { e?.stopPropagation?.(); openRemoveQueueDialog(arr, r, { onDone: reload, rowEl: getRow() }); } },
      { label: 'Blocklist & search', needs: 'delete', title: 'Blocklist this release and search for a replacement', onClick: (e) => {
        e?.stopPropagation?.();
        removeWithUndo(arr, r, { removeFromClient: true, blocklist: true, search: true }, { onDone: reload, rowEl: getRow() });
      } },
    ], { sheetTitle: r.title });
  }
  return actionGroup([
    { label: 'Remove…', title: 'Remove from the queue and the download client', variant: 'danger', primary: true, onClick: (e) => {
      e?.stopPropagation?.();
      confirmModal({ title: 'Remove from queue', message: `Remove “${r.title}” from the queue and the download client?`, confirmLabel: 'Remove', danger: true, onConfirm: async () => {
        try { await client.removeQueue(r.id); toast('Removed from queue', 'success'); reload(); } catch (err) { toast(err.message, 'error'); }
      } });
    } },
  ], { sheetTitle: r.title });
}

async function tabCalendar(root, client, cfg) {
  mount(root, spinner());
  try {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 30 * 86400000);
    const items = (await client.calendar(start.toISOString(), end.toISOString())).filter((it) => it.releaseDate || it.airDate);
    if (!items.length) return mount(root, empty('📅', 'Nothing scheduled', 'No upcoming releases in the next 30 days.'));
    items.sort((a, b) => new Date(a.releaseDate || a.airDate) - new Date(b.releaseDate || b.airDate));
    const rows = items.map((it) => h('div', { class: 'row' }, h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, cfg.calTitle(it)),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } }, h('span', { class: 'dim' }, bookDate(it.releaseDate || it.airDate)), it.monitored ? h('span', { class: 'pill ok' }, 'Monitored') : null),
    )));
    mount(root, h('div', { class: 'section-title' }, `${items.length} upcoming`), h('div', { class: 'list' }, ...rows));
  } catch (e) { mount(root, empty('⚠️', 'Failed to load', e.message)); }
}

// Bindery's History, with the filters Sonarr's has (kept in the address as
// &events=). Bindery names its events differently and filters by one at a
// time, so a filter can cover several (lib/bookServices.js merges them).
const HISTORY_PAGE = 40;
async function binderyHistory(root, client, ctx) {
  let filter = BINDERY_HISTORY_FILTERS.some((f) => f.id === ctx.params.events) ? ctx.params.events : 'all';
  const wrap = h('div', {});
  const seg = (f) => h('button', { class: `view-seg ${filter === f.id ? 'active' : ''}`, type: 'button', 'aria-pressed': String(filter === f.id), onclick: (e) => {
    if (filter === f.id) return;
    filter = f.id;
    for (const b of e.currentTarget.parentElement.children) { const on = b === e.currentTarget; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
    ctx.setParams({ events: f.id === 'all' ? '' : f.id });
    load(HISTORY_PAGE);
  } }, f.label);
  const head = h('div', { class: 'lib-head', style: { justifyContent: 'flex-start' } }, h('div', { class: 'view-toggle', role: 'group', 'aria-label': 'Which events' }, ...BINDERY_HISTORY_FILTERS.map(seg)));
  mount(root, head, wrap);
  async function load(count, more = null) {
    if (!more) mount(wrap, skeletonList());
    const types = (BINDERY_HISTORY_FILTERS.find((f) => f.id === filter) || BINDERY_HISTORY_FILTERS[0]).types;
    try {
      const { items, total, max } = await client.historyPage(types, count);
      if (!items.length) return mount(wrap, empty('🕓', filter === 'all' ? 'No history yet' : 'Nothing here', filter === 'all' ? '' : 'No event of this kind yet.'));
      const left = Math.max(0, total - items.length);
      const moreBtn = left && count < max ? h('button', { class: 'btn' }, `Show more (${left.toLocaleString()} more)`) : null;
      if (moreBtn) moreBtn.onclick = () => { moreBtn.disabled = true; load(Math.min(count + HISTORY_PAGE, max), moreBtn); };
      mount(wrap, h('div', { class: 'list' }, ...items.map(binderyHistoryRow)), moreBtn ? h('div', { class: 'load-more' }, moreBtn) : null);
    } catch (e) {
      if (more) { toast(e.message, 'error'); more.disabled = false; return; }
      mount(wrap, empty('', 'Failed to load history', e.message, { label: 'Retry', onClick: () => load(count) }));
    }
  }
  await load(HISTORY_PAGE);
}

function binderyHistoryRow(r) {
  const info = binderyEventInfo(r.eventType);
  const book = (r.book && r.book.title) || '';
  const author = (r.book && r.book.authorName) || (r.author && r.author.authorName) || '';
  const detail = binderyEventDetail(r);
  return h('div', { class: 'row hist-row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, book || r.sourceTitle || 'Unknown'),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        h('span', { class: `pill ${info.cls}` }, info.label),
        author ? h('span', { class: 'dim' }, author) : null,
        r.date ? timeEl(r.date) : null),
      book && r.sourceTitle && r.sourceTitle !== book ? h('div', { class: 'row-sub' }, r.sourceTitle) : null,
      detail ? h('div', { class: `history-detail ${info.cls === 'down' || info.cls === 'warn' ? 'bad' : ''}` }, detail) : null));
}

// ---- Lidarr System: maintenance, health, disks, version and updates,
// scheduled tasks and the blocklist, drawn as on Sonarr's System tab.
const ADMIN_COMMAND = /delete|backup|update|restart|shutdown|clear|reset|cleanup/i; // server/roles.js
async function lidarrSystem(root, arr, ctx) {
  mount(root, skeletonList());
  try {
    const [health, disks, status, blocklist] = await Promise.all([
      arr.get('health').catch(() => []),
      arr.get('diskspace').catch(() => []),
      arr.get('system/status').catch(() => ({})),
      arr.get('blocklist?page=1&pageSize=20&sortKey=date&sortDirection=descending').catch(() => ({ records: [] })),
    ]);
    const reload = () => lidarrSystem(root, arr, ctx);
    const command = (name, label, title) => h('button', { class: 'btn sm', type: 'button', title, 'data-needs': ADMIN_COMMAND.test(name) ? 'admin' : 'write', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await arr.post('command', { name }); toast(`${label} started`, 'success'); } catch (err) { toast(err.message, 'error'); }
      b.disabled = false;
    } }, label);
    const fixPaths = () => openPathFix(arr, ctx, 'artist');
    mount(root,
      h('div', { class: 'section-title' }, 'Maintenance'),
      h('div', { class: 'meta-line', style: { gap: '8px', marginBottom: '16px', flexWrap: 'wrap' } },
        command('RssSync', 'RSS sync', 'Check the indexers’ RSS feeds for new releases now'),
        command('RefreshArtist', 'Refresh all', 'Refresh every artist from the metadata source and rescan their folders'),
        command('RescanFolders', 'Rescan folders', 'Scan the root folders for new, changed and removed files'),
        command('MissingAlbumSearch', 'Search missing', 'Search for every missing monitored album'),
        command('CheckHealth', 'Check health', 'Run the health checks again'),
        command('Backup', 'Back up', `Make a ${ctx.service.label} backup now`),
        roleAllows('admin') ? h('button', { class: 'btn sm primary', title: 'Find artist folders that moved and re-point them', onclick: fixPaths }, 'Fix paths') : null,
        h('button', { class: 'btn sm', title: 'Entries that waste searches or clutter the library, with bulk fixes', onclick: () => openTidyUp(arr, ctx, 'artist') }, 'Tidy up'),
        roleAllows('admin') ? h('button', { class: 'btn sm', title: 'Read-only checks: folders, download clients, hard links, Prowlarr sync', onclick: () => import('../lib/setupDoctorUI.js').then((m) => m.openSetupDoctor(ctx, { service: ctx.service.key })) }, 'Setup doctor') : null),
      h('div', { class: 'section-title' }, 'Health'),
      healthList(health, { fix: roleAllows('admin') ? fixPaths : null }),
      ...diskSection(disks, ctx),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'System'),
      statusCard(arr, ctx, status, 'Lidarr'),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Scheduled tasks'),
      tasksSection(arr, { app: ctx.service.label }),
      h('div', { class: 'section-title', style: { marginTop: '16px' } }, 'Blocklist'),
      blocklistSection(blocklist, arr, reload),
    );
  } catch (err) {
    mount(root, empty('', 'Failed to load system info', err.message, { label: 'Retry', onClick: () => lidarrSystem(root, arr, ctx) }));
  }
}

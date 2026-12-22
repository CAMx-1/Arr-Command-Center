import { h, mount, spinner, empty, toast, fmtBytes, fmtRelative, fmtDate, pct, tabs, confirmModal } from '../lib/ui.js';
import { createBookServiceClient } from '../lib/bookServices.js';
import { openPathFix } from '../lib/pathFix.js';
import { roleAllows } from '../lib/roleUi.js';
import { openTidyUp } from '../lib/tidyUpUI.js';
import { actionGroup } from '../lib/actions.js';
import { openRemoveQueueDialog, removeWithUndo } from '../lib/queueActions.js';

// Lidarr (music) and Bindery (books) panels. Readarr and Readarr-compatible
// apps such as Chaptarr have their own page (views/readarr.js), which uses the
// Readarr notices below. Tabs follow Sonarr and Radarr: Library, Calendar,
// Wanted, Queue, History.
const CFG = {
  lidarr: {
    libPath: 'artist', libNoun: 'artists', nameKey: 'artistName', icon: '🎵',
    stat: (s) => `${(s.statistics && s.statistics.albumCount) || 0} albums · ${(s.statistics && s.statistics.trackFileCount) || 0} tracks · ${fmtBytes((s.statistics && s.statistics.sizeOnDisk) || 0)}`,
    wantedTitle: (r) => `${(r.artist && r.artist.artistName) || ''} — ${r.title}`,
    calTitle: (r) => `${(r.artist && r.artist.artistName) || ''} — ${r.title}`,
    searchCmd: (id) => ({ name: 'AlbumSearch', albumIds: [id] }),
    histTitle: (r) => (r.artist && r.artist.artistName) || r.sourceTitle || 'Album',
  },
  bindery: {
    libPath: 'author', libNoun: 'authors', nameKey: 'authorName', icon: '📚',
    stat: (s) => `${(s.statistics && s.statistics.bookCount) || 0} books · ${(s.statistics && s.statistics.availableBookCount) || 0} available · ${(s.statistics && s.statistics.wantedBookCount) || 0} wanted`,
    wantedTitle: (r) => `${(r.author && r.author.authorName) || ''} — ${r.title}`,
    calTitle: (r) => `${(r.author && r.author.authorName) || ''} — ${r.title}`,
    histTitle: (r) => (r.author && r.author.authorName) || (r.book && r.book.authorName) || r.sourceTitle || 'Book',
  },
};

export function renderLidarr(root, ctx) { return renderMB(root, ctx, 'lidarr'); }
export function renderBindery(root, ctx) { return renderMB(root, ctx, 'bindery'); }

function renderMB(root, ctx, type) {
  const svc = ctx.service;
  // Lidarr: re-point artists whose folders moved (same tool as Sonarr/Radarr),
  // and Tidy up (same rules as Sonarr/Radarr).
  const tidy = type === 'lidarr' && svc.configured
    ? h('button', { class: 'btn', title: 'Entries that waste searches or clutter the library, with bulk fixes', onclick: () => openTidyUp(ctx.api.arrV1(svc.key), ctx, 'artist') }, 'Tidy up') : null;
  const fix = type === 'lidarr' && svc.configured && roleAllows('admin')
    ? h('button', { class: 'btn', title: 'Find artist folders that moved and re-point them', onclick: () => openPathFix(ctx.api.arrV1(svc.key), ctx, 'artist') }, 'Fix paths') : null;
  ctx.setActions(tidy, fix);
  if (!svc.configured) return mount(root, empty(CFG[type].icon, `${svc.label} isn’t configured`, 'Set the URL and API key in Settings.'));
  const cfg = CFG[type];
  const client = createBookServiceClient(ctx.api, svc);
  // Lidarr's queue speaks the same API as Sonarr's and Radarr's, so it gets their Remove choices.
  const arr = type === 'lidarr' ? ctx.api.arrV1(svc.key) : null;
  const body = h('div', {});
  const bar = tabs(body, [
    { id: 'library', label: 'Library', render: (c) => tabLibrary(c, client, cfg) },
    { id: 'calendar', label: 'Calendar', render: (c) => tabCalendar(c, client, cfg) },
    { id: 'wanted', label: 'Wanted', render: (c) => tabWanted(c, client, cfg) },
    { id: 'queue', label: 'Queue', render: (c) => tabQueue(c, client, cfg, arr) },
    { id: 'history', label: 'History', render: (c) => tabHistory(c, client, cfg) },
  ], `tabs-${svc.key}`);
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

async function tabWanted(root, client, cfg) {
  mount(root, spinner());
  try {
    const recs = await client.wanted(50);
    if (!recs.length) return mount(root, empty('✅', 'Nothing wanted', 'No missing monitored items.'));
    const rows = recs.map((r) => h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, cfg.wantedTitle(r)),
        h('div', { class: 'meta-line', style: { marginTop: '4px' } }, r.releaseDate ? h('span', { class: 'dim' }, `Released ${fmtDate(r.releaseDate)}`) : null),
      ),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn sm', title: 'Search now', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Searching…';
          try { await client.search(r.id); toast('Search triggered', 'success'); b.textContent = 'Searched'; }
          catch (err) { toast(err.message, 'error'); b.disabled = false; b.textContent = 'Search'; }
        } }, 'Search'),
      ),
    ));
    mount(root, h('div', { class: 'section-title' }, `${recs.length} wanted`), h('div', { class: 'list' }, ...rows));
  } catch (e) { mount(root, empty('⚠️', 'Failed to load', e.message)); }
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
      h('div', { class: 'meta-line', style: { marginTop: '4px' } }, h('span', { class: 'dim' }, fmtDate(it.releaseDate || it.airDate)), it.monitored ? h('span', { class: 'pill ok' }, 'Monitored') : null),
    )));
    mount(root, h('div', { class: 'section-title' }, `${items.length} upcoming`), h('div', { class: 'list' }, ...rows));
  } catch (e) { mount(root, empty('⚠️', 'Failed to load', e.message)); }
}

async function tabHistory(root, client, cfg) {
  mount(root, spinner());
  try {
    const recs = await client.history(30);
    if (!recs.length) return mount(root, empty('🕓', 'No history', 'No recent activity.'));
    const kind = (e) => /Imported/i.test(e) ? { label: 'Imported', cls: 'ok' } : /Failed/i.test(e) ? { label: 'Failed', cls: 'down' } : { label: e || 'Event', cls: 'muted' };
    const rows = recs.map((r) => { const k = kind(r.eventType); return h('div', { class: 'row' }, h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, cfg.histTitle(r)),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } }, h('span', { class: `pill ${k.cls}` }, k.label), r.sourceTitle ? h('span', { class: 'dim', style: { maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, r.sourceTitle) : null, h('span', { class: 'dim' }, fmtRelative(new Date(r.date).getTime()))),
    )); });
    mount(root, h('div', { class: 'section-title' }, 'Recent history'), h('div', { class: 'list' }, ...rows));
  } catch (e) { mount(root, empty('⚠️', 'Failed to load', e.message)); }
}

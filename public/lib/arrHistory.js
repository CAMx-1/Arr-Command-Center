// Sonarr, Radarr and Lidarr History tab: events filtered by kind (kept in
// the address as &events=), paged back with Show more, each event's details
// (the indexer, release group, download client, reason, paths…), and Mark as
// failed for a grab, which has the app blocklist the release and search
// again. Event numbers are the apps' own (EpisodeHistoryEventType,
// MovieHistoryEventType, Lidarr's EntityHistoryEventType); the history
// endpoint takes several at once.
import { h, mount, skeletonList, empty, toast, fmtBytes, timeEl, arrEventInfo, openModal, closeModal, confirmModal, copyable } from './ui.js';
import { roleAllows } from './roleUi.js';

export const HISTORY_FILTERS = {
  series: [
    { id: 'all', label: 'All', types: [] },
    { id: 'grabbed', label: 'Grabbed', types: [1] },
    { id: 'imported', label: 'Imported', types: [2, 3] },
    { id: 'failed', label: 'Failed', types: [4, 7] },
    { id: 'files', label: 'Files changed', types: [5, 6] },
  ],
  movie: [
    { id: 'all', label: 'All', types: [] },
    { id: 'grabbed', label: 'Grabbed', types: [1] },
    { id: 'imported', label: 'Imported', types: [3, 7] },
    { id: 'failed', label: 'Failed', types: [4, 9] },
    { id: 'files', label: 'Files changed', types: [6, 8] },
  ],
  // Lidarr: artist folder, track file and download imported; failed, an
  // album only partly imported, ignored; track deleted, renamed, retagged.
  music: [
    { id: 'all', label: 'All', types: [] },
    { id: 'grabbed', label: 'Grabbed', types: [1] },
    { id: 'imported', label: 'Imported', types: [2, 3, 8] },
    { id: 'failed', label: 'Failed', types: [4, 7, 10] },
    { id: 'files', label: 'Files changed', types: [5, 6, 9] },
  ],
};
const INCLUDE = { series: '&includeSeries=true&includeEpisode=true', movie: '&includeMovie=true', music: '&includeArtist=true&includeAlbum=true' };
const PAGE = 40;

export function historyUrl(kind, page, filterId) {
  const filters = HISTORY_FILTERS[kind] || HISTORY_FILTERS.movie;
  const f = filters.find((x) => x.id === filterId) || filters[0];
  const include = INCLUDE[kind] || INCLUDE.movie;
  return `history?page=${page}&pageSize=${PAGE}&sortKey=date&sortDirection=descending${include}${f.types.map((t) => `&eventType=${t}`).join('')}`;
}

const pad2 = (n) => String(n).padStart(2, '0');
export function eventTitle(r) {
  if (r.series || r.episode) {
    const ep = r.episode ? ` · S${pad2(r.episode.seasonNumber)}E${pad2(r.episode.episodeNumber)}` : '';
    return `${(r.series && r.series.title) || r.sourceTitle || 'Unknown'}${ep}`;
  }
  if (r.artist || r.album) return [r.artist && r.artist.artistName, r.album && r.album.title].filter(Boolean).join(' — ') || r.sourceTitle || 'Unknown';
  return (r.movie && `${r.movie.title}${r.movie.year ? ` (${r.movie.year})` : ''}`) || r.sourceTitle || 'Unknown';
}

const lastPart = (p, n = 3) => String(p || '').split(/[\\/]/).slice(-n).join('/');
// The one line worth reading from an event.
export function eventDetail(r) {
  const d = r.data || {};
  if (d.message) return d.message;
  if (/Deleted$/i.test(r.eventType) && d.reason) return `Deleted: ${DELETE_REASONS[d.reason] || d.reason}`;
  if (/Renamed$/i.test(r.eventType) && d.path) return `→ ${lastPart(d.path, 2)}`;
  if (d.importedPath) return `→ ${lastPart(d.importedPath)}`;
  if (r.eventType === 'grabbed') return [d.indexer, d.downloadClientName || d.downloadClient].filter(Boolean).join(' → ');
  return '';
}
const DELETE_REASONS = { Manual: 'by hand', MissingFromDisk: 'missing from disk', Upgrade: 'replaced by an upgrade', NoLinkedEpisodes: 'no episodes linked' };
const SOURCES = { Rss: 'RSS', Search: 'Automatic search', InteractiveSearch: 'Interactive search', ReleasePush: 'Pushed by another app', UserInvokedSearch: 'Search' };
const PROTOCOL = { 1: 'Usenet', 2: 'Torrent', usenet: 'Usenet', torrent: 'Torrent' };

function ageText(d) {
  const hours = Number(d.ageHours);
  if (Number.isFinite(hours) && hours > 0) return hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`;
  const days = Number(d.age);
  return Number.isFinite(days) && days > 0 ? `${days} day${days === 1 ? '' : 's'}` : '';
}

/** Label/value pairs for an event's details. */
export function eventFacts(r) {
  const d = r.data || {};
  const q = r.quality && r.quality.quality && r.quality.quality.name;
  const langs = (r.languages || []).map((l) => l && l.name).filter(Boolean).join(', ');
  const formats = (r.customFormats || []).map((f) => f && f.name).filter(Boolean);
  const score = r.customFormatScore ?? (d.customFormatScore !== undefined ? Number(d.customFormatScore) : undefined);
  const facts = [
    ['Release', r.sourceTitle],
    ['Quality', q ? `${q}${r.qualityCutoffNotMet ? ' (below the cutoff)' : ''}` : ''],
    ['Languages', langs],
    ['Custom formats', formats.length || score ? `${formats.join(', ') || 'none'}${score !== undefined && Number.isFinite(Number(score)) ? ` · score ${score}` : ''}` : ''],
    ['Indexer', d.indexer],
    ['Release group', d.releaseGroup],
    ['Download client', d.downloadClientName || d.downloadClient],
    ['Protocol', PROTOCOL[d.protocol] || ''],
    ['Size', Number(d.size) > 0 ? fmtBytes(Number(d.size)) : ''],
    ['Age when grabbed', ageText(d)],
    ['Found by', SOURCES[d.releaseSource] || d.releaseSource || ''],
    ['Reason', d.message || (d.reason ? DELETE_REASONS[d.reason] || d.reason : '')],
    ['Downloaded to', d.droppedPath],
    ['Imported to', d.importedPath],
    ['Renamed from', d.sourcePath || d.sourceRelativePath],
    ['Renamed to', /Renamed$/i.test(r.eventType) ? (d.path || d.relativePath) : ''],
    ['Download id', r.downloadId],
  ];
  return facts.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');
}

const COPY = new Set(['Release', 'Downloaded to', 'Imported to', 'Renamed from', 'Renamed to', 'Download id']);

export function openHistoryEvent(r, { arr, app = 'The app', onChanged = () => {} } = {}) {
  const info = arrEventInfo(r.eventType);
  const d = r.data || {};
  const url = /^https?:\/\//i.test(d.nzbInfoUrl || '') ? d.nzbInfoUrl : '';
  const facts = eventFacts(r);
  const body = h('div', { class: 'hist-event' },
    h('div', { class: 'meta-line hist-event-head' }, h('span', { class: `pill ${info.cls}` }, info.label), r.date ? timeEl(r.date) : null, r.date ? h('span', { class: 'dim' }, new Date(r.date).toLocaleString()) : null),
    facts.length ? h('div', { class: 'hist-facts' }, ...facts.map(([label, value]) => h('div', { class: 'hist-fact' },
      h('span', { class: 'dim' }, label),
      h('span', { class: 'hist-fact-value' }, COPY.has(label) ? copyable(String(value)) : String(value))))) : h('p', { class: 'dim' }, `${app} recorded no details for this event.`),
    url ? h('p', { class: 'hist-link' }, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, `Open on ${d.indexer || 'the indexer'} ↗`)) : null);
  const canFail = r.eventType === 'grabbed' && arr && roleAllows('delete');
  const failBtn = canFail ? h('button', { class: 'btn danger', type: 'button', onclick: () => markFailed(r, { arr, app, onChanged }) }, 'Mark as failed') : null;
  openModal({ title: eventTitle(r), wide: true, body, footer: h('div', { class: 'cfg-foot' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'), h('span', { class: 'cfg-spacer' }), failBtn) });
}

function markFailed(r, { arr, app, onChanged }) {
  const client = (r.data && (r.data.downloadClientName || r.data.downloadClient)) || 'the download client';
  confirmModal({
    title: 'Mark as failed',
    message: `${app} adds “${r.sourceTitle}” to its blocklist so it isn’t grabbed again, and searches for another release if Redownload Failed is on. If Remove Failed is on, the download is also removed from ${client}. Files already in your library stay.`,
    confirmLabel: 'Mark as failed', danger: true,
    onConfirm: async () => {
      try { await arr.post(`history/failed/${encodeURIComponent(r.id)}`, {}); toast(`Marked as failed: ${r.sourceTitle}`, 'success', 4000); onChanged(); }
      catch (e) { toast(e.message, 'error'); }
    },
  });
}

function historyRow(r, open) {
  const info = arrEventInfo(r.eventType);
  const detail = eventDetail(r);
  const q = r.quality && r.quality.quality && r.quality.quality.name;
  const bad = r.eventType === 'downloadFailed' || r.eventType === 'downloadIgnored' || r.eventType === 'albumImportIncomplete';
  const go = () => open(r);
  return h('div', { class: 'row clickable hist-row', role: 'button', tabindex: '0', title: 'Details', onclick: go, onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } } },
    h('div', { class: 'poster', style: { width: '40px', height: '40px', fontSize: '16px' } }, ''),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, eventTitle(r)),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        h('span', { class: `pill ${info.cls}` }, info.label),
        q ? h('span', {}, q) : null,
        r.date ? timeEl(r.date) : null),
      (r.series || r.movie || r.artist || r.album) && r.sourceTitle ? h('div', { class: 'row-sub' }, r.sourceTitle) : null,
      detail ? h('div', { class: `history-detail ${bad ? 'bad' : ''}` }, detail) : null));
}

/** The History tab. `kind` is 'series' (Sonarr, Whisparr), 'movie' (Radarr) or 'music' (Lidarr). */
export async function tabArrHistory(root, arr, ctx, kind) {
  const filters = HISTORY_FILTERS[kind] || HISTORY_FILTERS.movie;
  let filter = filters.some((f) => f.id === ctx.params.events) ? ctx.params.events : 'all';
  const wrap = h('div', {});
  const app = (ctx.service && ctx.service.label) || ({ series: 'Sonarr', music: 'Lidarr' }[kind] || 'Radarr');
  const seg = (f) => h('button', { class: `view-seg ${filter === f.id ? 'active' : ''}`, type: 'button', 'aria-pressed': String(filter === f.id), onclick: (e) => {
    if (filter === f.id) return;
    filter = f.id;
    for (const b of e.currentTarget.parentElement.children) { const on = b === e.currentTarget; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
    ctx.setParams({ events: f.id === 'all' ? '' : f.id });
    load();
  } }, f.label);
  const head = h('div', { class: 'lib-head', style: { justifyContent: 'flex-start' } }, h('div', { class: 'view-toggle', role: 'group', 'aria-label': 'Which events' }, ...filters.map(seg)));
  mount(root, head, wrap);
  const open = (r) => openHistoryEvent(r, { arr, app, onChanged: () => load() });
  async function load() {
    mount(wrap, skeletonList());
    try {
      const data = await arr.get(historyUrl(kind, 1, filter));
      let shown = (data && data.records) || [];
      const total = Number(data && data.totalRecords) || shown.length;
      if (!shown.length) return mount(wrap, empty('🕓', filter === 'all' ? 'No history yet' : 'Nothing here', filter === 'all' ? '' : 'No event of this kind yet.'));
      const list = h('div', { class: 'list' }, ...shown.map((r) => historyRow(r, open)));
      let page = 1;
      const more = h('button', { class: 'btn' }, `Show more (${(total - shown.length).toLocaleString()} more)`);
      const moreWrap = h('div', { class: 'load-more' }, more);
      more.onclick = async () => {
        more.disabled = true;
        try {
          const next = ((await arr.get(historyUrl(kind, page + 1, filter))) || {}).records || [];
          page += 1;
          shown = shown.concat(next);
          for (const r of next) list.appendChild(historyRow(r, open));
          more.textContent = `Show more (${Math.max(0, total - shown.length).toLocaleString()} more)`;
          more.disabled = false;
          if (!next.length || shown.length >= total) moreWrap.remove();
        } catch (e) { toast(e.message, 'error'); more.disabled = false; }
      };
      mount(wrap, list, shown.length < total ? moreWrap : null);
    } catch (err) {
      mount(wrap, empty('', 'Failed to load history', err.message, { label: 'Retry', onClick: load }));
    }
  }
  await load();
}

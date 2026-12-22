import { serviceGet as defaultServiceGet } from './proxy.js';
import { needsAttention, bookQueueReasons } from '../public/lib/bookImport.js';

const pad = (n) => String(n ?? 0).padStart(2, '0');
// When something happened, as the app says, or null when it doesn't say.
// Never "now": a time made up on each load showed those rows as "just now"
// after every reload.
const ts = (value) => { const t = value ? new Date(value).getTime() : NaN; return Number.isFinite(t) ? t : null; };

function item(base, svc) {
  return {
    id: base.id,
    kind: base.kind,
    severity: base.severity || 'info',
    title: base.title || 'Activity',
    detail: base.detail || '',
    at: Number.isFinite(base.at) ? base.at : null,
    serviceKey: svc.key,
    serviceLabel: svc.label || svc.key,
    serviceType: svc.type,
    tab: base.tab || '',
    action: base.action || null,
  };
}

export function summarizeOperations(inbox, errors = []) {
  const byKind = {};
  const bySeverity = {};
  for (const entry of inbox) {
    byKind[entry.kind] = (byKind[entry.kind] || 0) + 1;
    bySeverity[entry.severity] = (bySeverity[entry.severity] || 0) + 1;
  }
  return {
    total: inbox.length,
    critical: bySeverity.critical || 0,
    warning: bySeverity.warning || 0,
    approvals: byKind.approval || 0,
    missing: (byKind.missing || 0) + (byKind.subtitle || 0),
    health: byKind.health || 0,
    serviceErrors: errors.length,
  };
}

async function collectArr(svc, serviceGet) {
  const include = svc.type === 'sonarr' ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true';
  const [queue, history, missing, health] = await Promise.all([
    serviceGet(svc, 'api/v3/queue?page=1&pageSize=50').catch(() => ({ records: [] })),
    serviceGet(svc, `api/v3/history?page=1&pageSize=30&sortKey=date&sortDirection=descending&${include}`).catch(() => ({ records: [] })),
    serviceGet(svc, 'api/v3/wanted/missing?page=1&pageSize=30&sortKey=airDateUtc&sortDirection=descending').catch(() => ({ records: [] })),
    serviceGet(svc, 'api/v3/health').catch(() => []),
  ]);
  const inbox = [];
  const activity = [];
  for (const h of (health || [])) inbox.push(item({
    id: `${svc.key}:health:${h.id || h.source || h.message}`,
    kind: 'health', severity: h.type === 'error' ? 'critical' : 'warning', title: h.source || 'Service health warning', detail: h.message, tab: 'system',
  }, svc));
  for (const q of (queue.records || [])) {
    const title = q.title || q.sourceTitle || 'Queued download';
    const state = String(q.trackedDownloadState || q.status || '').toLowerCase();
    const added = ts(q.added); // when the app sent it to the download client
    activity.push(item({ id: `${svc.key}:queue:${q.id}`, kind: 'queue', title, detail: `${q.status || 'queued'}${q.timeleft ? ` · ${q.timeleft} remaining` : ''}`, at: added, tab: 'queue' }, svc));
    if (/fail|warn|stalled|error|importpending|importblocked/.test(state)) {
      const entry = item({ id: `${svc.key}:queue-problem:${q.id}`, kind: 'queue', severity: /fail|error/.test(state) ? 'critical' : 'warning', title, detail: q.statusMessages?.map((x) => x.title).join(' · ') || q.status || state, at: added, tab: 'queue',
        // Enough of the queue record for Overview to offer Fix import /
        // Remove / Blocklist & search in place, without opening the app.
        action: { type: 'arr-queue', queueId: q.id } }, svc);
      entry.queue = {
        id: q.id, title, downloadId: q.downloadId || null,
        status: q.status || null, trackedDownloadState: q.trackedDownloadState || null, trackedDownloadStatus: q.trackedDownloadStatus || null,
        statusMessages: Array.isArray(q.statusMessages) ? q.statusMessages.slice(0, 6) : [], errorMessage: q.errorMessage || null,
        episodeId: q.episodeId ?? null, seriesId: q.seriesId ?? null, movieId: q.movieId ?? null,
      };
      inbox.push(entry);
    }
  }
  for (const r of (history.records || [])) {
    if (!['downloadFolderImported', 'downloadFailed', 'grabbed'].includes(r.eventType)) continue;
    const media = svc.type === 'sonarr'
      ? `${r.series?.title || r.sourceTitle || 'Unknown'}${r.episode ? ` S${pad(r.episode.seasonNumber)}E${pad(r.episode.episodeNumber)}` : ''}`
      : (r.movie?.title || r.sourceTitle || 'Unknown');
    const failed = r.eventType === 'downloadFailed';
    const event = item({ id: `${svc.key}:history:${r.id}`, kind: failed ? 'failure' : r.eventType === 'grabbed' ? 'grab' : 'import', severity: failed ? 'critical' : 'info', title: media, detail: failed ? 'Download failed' : r.eventType === 'grabbed' ? 'Release grabbed' : 'Downloaded and imported', at: ts(r.date), tab: 'history' }, svc);
    activity.push(event);
    if (failed) inbox.push(event);
  }
  for (const r of (missing.records || []).slice(0, 20)) {
    const title = svc.type === 'sonarr'
      ? `${r.series?.title || 'Unknown'} · S${pad(r.seasonNumber)}E${pad(r.episodeNumber)}`
      : `${r.title || 'Unknown'}${r.year ? ` (${r.year})` : ''}`;
    inbox.push(item({ id: `${svc.key}:missing:${r.id}`, kind: 'missing', severity: 'warning', title, detail: 'Monitored media is missing', at: ts(r.airDateUtc || r.digitalRelease), tab: 'wanted' }, svc));
  }
  return { inbox, activity };
}

// Chaptarr and other Readarr-type apps (API v1): health checks, queue
// problems, one entry for the downloads the app didn't grab (its queue keeps
// them apart), and grabs, imports and failures from history. An audiobook
// imports as many files, so imports count once per download. Their queue has
// no "added" time, so a download's row takes the time the app grabbed it.
async function collectBooks(svc, serviceGet) {
  const [queue, status, history, health, grabs] = await Promise.all([
    serviceGet(svc, 'api/v1/queue?page=1&pageSize=50').catch(() => ({ records: [] })),
    serviceGet(svc, 'api/v1/queue/status').catch(() => null),
    serviceGet(svc, 'api/v1/history?page=1&pageSize=50&sortKey=date&sortDirection=descending&includeAuthor=true&includeBook=true').catch(() => ({ records: [] })),
    serviceGet(svc, 'api/v1/health').catch(() => []),
    serviceGet(svc, 'api/v1/history?page=1&pageSize=100&sortKey=date&sortDirection=descending&eventType=1').catch(() => ({ records: [] })),
  ]);
  const app = svc.label || svc.key;
  const inbox = [];
  const activity = [];
  // Download ids differ in case between the queue and history (SABnzbd_nzo_…, SABNZBD_NZO_…).
  const grabbedAt = new Map();
  for (const r of [...((grabs && grabs.records) || []), ...((history && history.records) || [])]) {
    const id = String(r.downloadId || '').toLowerCase();
    const at = ts(r.date);
    if (r.eventType === 'grabbed' && id && at && !grabbedAt.has(id)) grabbedAt.set(id, at);
  }
  for (const h of (health || [])) inbox.push(item({
    id: `${svc.key}:health:${h.id || h.source || h.message}`,
    kind: 'health', severity: h.type === 'error' ? 'critical' : 'warning', title: h.source || 'Service health warning', detail: h.message, tab: 'system',
  }, svc));
  for (const q of ((queue && queue.records) || [])) {
    const title = q.title || 'Queued download';
    const moving = /^(downloading|queued|paused|delay)$/i.test(String(q.status || ''));
    const at = ts(q.added) ?? grabbedAt.get(String(q.downloadId || '').toLowerCase()) ?? null;
    activity.push(item({ id: `${svc.key}:queue:${q.id}`, kind: 'queue', title, detail: `${q.status || 'queued'}${q.timeleft && moving ? ` · ${q.timeleft} remaining` : ''}`, at, tab: 'queue' }, svc));
    if (!needsAttention(q)) continue;
    const failed = String(q.status || '').toLowerCase() === 'failed' || /fail|error/i.test(String(q.trackedDownloadState || ''));
    inbox.push(item({ id: `${svc.key}:queue-problem:${q.id}`, kind: 'queue', severity: failed ? 'critical' : 'warning', title, detail: bookQueueReasons(q)[0] || q.status || 'Needs attention', at, tab: 'queue' }, svc));
  }
  const unknown = Number(status && status.unknownCount) || 0;
  if (unknown && (status.unknownErrors || status.unknownWarnings)) {
    inbox.push(item({
      id: `${svc.key}:queue-unknown`, kind: 'queue', severity: status.unknownErrors ? 'critical' : 'warning',
      title: `${unknown} download${unknown === 1 ? '' : 's'} ${app} can’t tie to a book`,
      detail: 'Not grabbed by the app, or in a folder it can’t reach: review them in the queue', tab: 'queue',
    }, svc));
  }
  const imported = new Set();
  for (const r of ((history && history.records) || [])) {
    const type = String(r.eventType || '');
    // Chaptarr lists a book once per format; say which one it was.
    const format = r.book && /^(audiobook|ebook)$/.test(r.book.mediaType) ? ` (${r.book.mediaType})` : '';
    const book = r.book && r.book.title ? `${r.book.title}${format}` : r.sourceTitle || 'Unknown';
    const author = r.author && r.author.authorName;
    const detail = (what) => `${what}${author ? ` · ${author}` : ''}`;
    let event = null;
    if (type === 'grabbed') event = { kind: 'grab', severity: 'info', detail: detail('Release grabbed') };
    else if (type === 'downloadFailed') event = { kind: 'failure', severity: 'critical', detail: detail((r.data && r.data.message) || 'Download failed') };
    else if (type === 'bookImportIncomplete') event = { kind: 'failure', severity: 'warning', detail: detail('Import incomplete') };
    else if (type === 'bookFileImported' || type === 'downloadImported') {
      const key = r.downloadId || `book:${r.bookId}`;
      if (imported.has(key)) continue;
      imported.add(key);
      event = { kind: 'import', severity: 'info', detail: detail('Downloaded and imported') };
    }
    if (!event) continue;
    const entry = item({ id: `${svc.key}:history:${r.id}`, ...event, title: book, at: ts(r.date), tab: 'history' }, svc);
    activity.push(entry);
    if (type === 'downloadFailed') inbox.push(entry);
  }
  return { inbox, activity };
}
const ISSUE_TYPE = { 1: 'Video', 2: 'Audio', 3: 'Subtitles', 4: 'Other' };
// Overseerr media availability codes (media.status on a request/media object).
const MEDIA_AVAILABILITY = { 1: 'Unknown', 2: 'Pending', 3: 'Processing', 4: 'Partially Available', 5: 'Available' };

// Human label for the availability code, defaulting to "Requested" when absent.
const availabilityLabel = (status) => MEDIA_AVAILABILITY[Number(status)] || 'Requested';

// Where an approved request is routed: Radarr for movies, Sonarr for TV,
// annotated with a 4K flag and (for TV) the number of requested seasons.
function requestTarget(r, mediaType) {
  const parts = [mediaType === 'tv' ? 'Sonarr' : 'Radarr'];
  if (r.is4k) parts.push('4K');
  const seasons = Array.isArray(r.seasons) ? r.seasons.length : 0;
  if (mediaType === 'tv' && seasons) parts.push(`${seasons} season${seasons === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

async function collectOverseerr(svc, serviceGet) {
  const results = await Promise.allSettled([
    serviceGet(svc, 'api/v1/request?filter=pending&take=30'),
    serviceGet(svc, 'api/v1/request?take=30&sort=added'),
    serviceGet(svc, 'api/v1/issue?filter=open&take=30'),
  ]);
  if (results.every((result) => result.status === 'rejected')) throw results[0].reason;
  const [pendingData, recentData, issueData] = results.map((result) => result.status === 'fulfilled' ? result.value : { results: [] });
  const requests = new Map();
  const addRequest = (r) => {
    const media = r.media || {};
    const pending = Number(r.status) === 1;
    const mediaType = r.type || media.mediaType || null;
    const requester = r.requestedBy?.displayName || r.requestedBy?.username || r.requestedBy?.email || 'unknown';
    const availability = Number.isFinite(Number(media.status)) ? Number(media.status) : null;
    const target = requestTarget(r, mediaType);
    const entry = item({
      id: `${svc.key}:request:${r.id}`, kind: 'seerr-request', severity: pending ? 'warning' : 'info',
      title: media.title || media.name || `Request #${r.id}`,
      detail: `${REQUEST_STATUS[r.status] || 'Requested'} by ${requester}`,
      at: ts(r.createdAt), tab: pending ? 'pending' : 'all',
      action: pending ? { type: 'overseerr-request', requestId: r.id } : null,
    }, svc);
    // Structured fields so the dashboard can lazily fetch TMDB details and
    // render actual title/year/poster without re-deriving anything client-side.
    entry.requestId = r.id;
    entry.media = { tmdbId: media.tmdbId ?? null, mediaType, availability };
    entry.availabilityLabel = availabilityLabel(availability);
    entry.requester = requester;
    entry.target = target;
    requests.set(r.id, entry);
  };
  for (const r of (recentData.results || [])) addRequest(r);
  for (const r of (pendingData.results || [])) addRequest(r); // pending data wins when lists overlap

  const issues = (issueData.results || []).map((issue) => {
    const media = issue.media || {};
    const type = ISSUE_TYPE[issue.issueType] || 'Issue';
    const episode = issue.problemSeason != null
      ? ` · S${pad(issue.problemSeason)}${issue.problemEpisode != null ? `E${pad(issue.problemEpisode)}` : ''}`
      : '';
    const latestComment = Array.isArray(issue.comments) && issue.comments.length
      ? issue.comments[issue.comments.length - 1].message
      : '';
    return item({
      id: `${svc.key}:issue:${issue.id}`, kind: 'seerr-issue', severity: 'warning',
      title: media.title || media.name || `Issue #${issue.id}`,
      detail: `${type} issue${episode} · reported by ${issue.createdBy?.displayName || 'unknown'}${latestComment ? ` · ${latestComment}` : ''}`,
      at: ts(issue.createdAt), tab: 'issues', action: { type: 'overseerr-issue', issueId: issue.id },
    }, svc);
  });
  return { inbox: [], activity: [], seerr: [...requests.values(), ...issues] };
}

async function collectBazarr(svc, serviceGet) {
  const [episodes, movies] = await Promise.all([
    serviceGet(svc, 'api/episodes/wanted').catch(() => ({ data: [] })),
    serviceGet(svc, 'api/movies/wanted').catch(() => ({ data: [] })),
  ]);
  const inbox = [];
  for (const [kind, records] of [['episode', episodes.data || []], ['movie', movies.data || []]]) {
    for (const r of records.slice(0, 20)) inbox.push(item({
      id: `${svc.key}:subtitle:${kind}:${r.sonarrSeriesId || r.radarrId || r.episodeid || r.title}`,
      kind: 'subtitle', severity: 'warning', title: r.seriesTitle || r.title || 'Missing subtitles',
      detail: `Missing ${(r.missing_subtitles || []).map((x) => x.name || x.code2).join(', ') || 'subtitles'}`, tab: 'wanted',
    }, svc));
  }
  return { inbox, activity: [] };
}

export async function collectOperations(cfg, { serviceGet = defaultServiceGet, now = Date.now(), limit = 100 } = {}) {
  const inbox = [];
  const activity = [];
  const seerr = [];
  const errors = [];
  const services = Object.entries(cfg.services || {})
    .filter(([, svc]) => svc.enabled !== false && (svc.baseUrl || svc.sample))
    .map(([key, svc]) => ({ ...svc, key }));
  await Promise.all(services.map(async (svc) => {
    try {
      let result = { inbox: [], activity: [], seerr: [] };
      if (svc.type === 'sonarr' || svc.type === 'radarr') result = await collectArr(svc, serviceGet);
      else if (svc.type === 'readarr') result = await collectBooks(svc, serviceGet);
      else if (svc.type === 'overseerr') result = await collectOverseerr(svc, serviceGet);
      else if (svc.type === 'bazarr') result = await collectBazarr(svc, serviceGet);
      inbox.push(...result.inbox); activity.push(...result.activity); seerr.push(...(result.seerr || []));
    } catch (error) {
      errors.push({ serviceKey: svc.key, serviceLabel: svc.label || svc.key, message: error.message || String(error) });
    }
  }));
  const severityOrder = { critical: 0, warning: 1, info: 2 };
  // Newest first. Rows the apps give no time for: in the inbox they're
  // current problems (health checks, subtitles), so they lead their severity;
  // in the activity feed they go last.
  const newest = (untimed) => (a, b) => (b.at ?? untimed) - (a.at ?? untimed);
  inbox.sort((a, b) => (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3) || newest(now)(a, b));
  activity.sort(newest(0));
  seerr.sort((a, b) => (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3) || newest(0)(a, b));
  const seerrSummary = {
    total: seerr.length,
    requests: seerr.filter((entry) => entry.kind === 'seerr-request').length,
    pending: seerr.filter((entry) => entry.action?.type === 'overseerr-request').length,
    issues: seerr.filter((entry) => entry.kind === 'seerr-issue').length,
  };
  const dashboardSeerr = [
    ...seerr.filter((entry) => entry.kind === 'seerr-request').sort(newest(0)).slice(0, 5),
    ...seerr.filter((entry) => entry.kind === 'seerr-issue').sort(newest(0)),
  ];
  return {
    generatedAt: now,
    summary: summarizeOperations(inbox, errors),
    seerrSummary,
    inbox: inbox.slice(0, limit),
    activity: activity.slice(0, limit),
    seerr: dashboardSeerr.slice(0, limit),
    errors,
  };
}

let cache = null;
export async function getOperations(cfg, opts = {}) {
  const now = Date.now();
  const ttlMs = Number(opts.ttlMs ?? 5000);
  if (cache && cache.cfg === cfg && now - cache.at < ttlMs) return cache.value;
  const value = await collectOperations(cfg, opts);
  cache = { cfg, at: now, value };
  return value;
}

export function clearOperationsCache() { cache = null; }

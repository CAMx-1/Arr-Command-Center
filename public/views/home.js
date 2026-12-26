import { showcaseName } from '../lib/showcase.js';
import { listenarrStats } from './listenarr.js';
import { collapseSeasonDrops } from '../lib/seasonDrops.js';
import { liveRefreshMany } from '../lib/live.js';
import { integrationStats } from '../lib/integrationStats.js';
import { tautulliDecision } from '../lib/playbackDecision.js';
import { h, mount, clear, spinner, empty, fmtBytes, fmtDate, fmtRelative, pct, svcIcon, toast, openModal, confirmModal } from '../lib/ui.js';
import { dismissKeyboardOnEnter } from '../lib/nativeApp.js';
import { statValueParts } from '../lib/statHex.js';
import { SERVICE_META, serviceMeta, attachLongPress, openServiceQuickActions, openInArr } from '../app.js';
import { listFailed, removeFailed } from '../lib/failedRequests.js';
import { visibleServices } from '../lib/servicePrefs.js';
import { loadDashboards, activeDashboard, workspaceServices, widgetServices } from '../lib/dashboardPrefs.js';
import { actionGroup } from '../lib/actions.js';
import { queueActionList } from '../lib/queueActions.js';
import { hiddenUpcoming, setUpcomingHidden, visibleUpcomingServices } from '../lib/upcomingFilter.js';
import { hive, posterHexCard } from '../lib/hive.js';
import { layoutHoneycomb } from '../lib/honeycomb.js';
import { getSysmonPrefs, diskVisible } from '../lib/systemMonitor.js';
import { persistentSWR, cachedGet } from '../lib/cache.js';
import { libraryFetcher } from '../lib/arrLibrary.js';
import { seerrRequestBadge } from '../lib/seerrStatus.js';
import { createBookServiceClient } from '../lib/bookServices.js';
import { setupNeeded, openSetupWizard } from '../lib/setupWizard.js';
import { diskBanner } from '../lib/diskForecastUI.js';
import { recapBanner, openRecapFromLink } from '../lib/recapUI.js';
import { hooksBanner } from '../lib/hooksBanner.js';
import { downloadClientFor } from '../lib/downloadClients.js';
import { autobrrClient, maintainerrClient, tdarrClient, absClient, normalizeTdarrWorkers } from '../lib/extraServices.js';
import { mediaServerFor } from '../lib/mediaServers.js';
import { prefsChanged } from '../lib/prefEvents.js';
import { pageHidden } from '../lib/visibility.js';
import { isLocalMode } from '../lib/connections.js';

// ---- Activity source definitions ----
const ACTIVITY_DEFS = [
  { id: 'failed', label: 'Failed Requests', local: true },
  { id: 'streams', label: 'Active streams', type: 'tautulli' },
  { id: 'sab', label: 'Downloads', type: 'sabnzbd' },
  { id: 'qbittorrent', label: 'Torrents', type: 'qbittorrent' },
  { id: 'sonarr', label: 'Sonarr Queue', type: 'sonarr' },
  { id: 'radarr', label: 'Radarr Queue', type: 'radarr' },
  { id: 'seerr-approval', label: 'Needs Approval', type: 'overseerr' },
  { id: 'seerr-requests', label: 'Recent Requests', type: 'overseerr' },
  { id: 'bazarr', label: 'Wanted Subtitles', type: 'bazarr' },
];
const ACTIVITY_DEFAULTS = { failed: true, streams: true, sab: true, sonarr: true, radarr: true, 'seerr-approval': true, 'seerr-requests': false, bazarr: false, qbittorrent: true };
const REQ_STATUS = { 1: 'Pending', 2: 'Approved', 3: 'Declined' };
// Overseerr media availability codes (media.status).
const MEDIA_AVAILABILITY = { 1: 'Unknown', 2: 'Pending', 3: 'Processing', 4: 'Partial', 5: 'Available' };
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w154';

function loadActivityPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem('activity-sources'));
    if (saved && typeof saved === 'object') return { ...ACTIVITY_DEFAULTS, ...saved };
  } catch { /* ignore */ }
  return { ...ACTIVITY_DEFAULTS };
}
function saveActivityPrefs(prefs) { localStorage.setItem('activity-sources', JSON.stringify(prefs)); prefsChanged(); }

export async function renderHome(root, ctx) {
  const { api, state } = ctx;
  const dashboards = loadDashboards();
  const dashboard = activeDashboard(dashboards);
  ctx.setActions(h('span', { class: 'dim', style: { fontSize: '13px' } }, state.config.mock ? 'Showing mock data' : 'Live'));

  if (setupNeeded(state)) {
    mount(root, h('div', { class: 'card', style: { maxWidth: '560px', margin: '40px auto', textAlign: 'center' } },
      h('h2', { style: { margin: '0 0 8px' } }, 'Welcome to Arr Command Center'),
      h('p', { class: 'dim' }, 'No services are set up yet. Let it look for Sonarr, Radarr, Seerr, Plex and the rest on your network, then paste each API key.'),
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px', flexWrap: 'wrap' } },
        h('button', { class: 'btn primary', onclick: () => openSetupWizard(ctx, { firstRun: true }) }, 'Find my services'),
        h('a', { class: 'btn', href: '#/settings?tab=services&open=services' }, 'Add one by hand'))));
    try { if (!sessionStorage.getItem('acc:setup-shown')) { sessionStorage.setItem('acc:setup-shown', '1'); openSetupWizard(ctx, { firstRun: true }); } } catch { /* storage off */ }
    return;
  }
  mount(root, spinner());
  const status = state.status || {};
  const wantSys = getSysmonPrefs().enabled;
  const sysInit = wantSys ? await api.system().catch(() => null) : null;
  if (sysInit) pushSysSample(sysInit);

  const workspaceState = { ...state, services: workspaceServices(dashboard, state.services) };
  const workspaceCtx = { ...ctx, state: workspaceState, workspace: dashboard };
  const widgetCtx = (id) => ({ ...workspaceCtx, state: { ...workspaceState, services: widgetServices(dashboard, id, workspaceState.services) } });
  const shown = visibleServices(workspaceState.services);
  // Build every tile once (service hexes + optional system-monitor hexes), then
  // lay them into as-wide-as-fits rows via layoutHoneycomb so the honeycomb
  // fills the width before wrapping to another row. The live sampler patches the
  // system hexes in place (by id) without rebuilding the service tiles.
  const sysCells = (sysInit && getSysmonPrefs().enabled) ? buildSystemCells(sysInit, getSysmonPrefs()) : [];
  const tileEls = [...shown.map((svc) => hexCell(svc, status[svc.key], ctx)), ...sysCells];
  const honeycomb = h('div', { class: 'honeycomb', id: 'services-hive' });

  const content = {
    status: h('div', { class: 'ops-summary', id: 'ops-status-panel' }, h('div', { class: 'dim' }, 'Loading operational status…')),
    inbox: h('div', { class: 'card', id: 'inbox-panel' }, h('div', { class: 'dim' }, 'Loading action inbox…')),
    seerr: h('div', { class: 'card panel-bare dashboard-feed-panel', id: 'seerr-panel' }, h('div', { class: 'dim' }, 'Loading Seerr requests and issues…')),
    services: honeycomb,
    activity: h('div', { class: 'dashboard-feed' },
      h('div', { class: 'timeline-tools dashboard-feed-tools' },
        dismissKeyboardOnEnter(h('input', { class: 'input', id: 'timeline-search', type: 'search', enterkeyhint: 'search', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Filter activity…' })),
        h('select', { class: 'input', id: 'timeline-kind' }, h('option', { value: '' }, 'All events')),
      ),
      h('div', { class: 'card panel-bare dashboard-feed-panel', id: 'activity-panel' }, h('div', { class: 'dim' }, 'Loading activity…')),
    ),
    upcoming: h('div', { class: 'dashboard-feed' },
      upcomingHeader(widgetCtx('upcoming')),
      h('div', { class: 'card panel-bare dashboard-feed-panel', id: 'upcoming-panel' }, h('div', { class: 'dim' }, 'Loading calendar…')),
    ),
    links: h('div', { class: 'card', id: 'links-panel' }, h('div', { class: 'dim' }, 'Loading links…')),
    streams: h('div', { class: 'card panel-bare dashboard-feed-panel', id: 'streams-panel' }, h('div', { class: 'dim' }, 'Loading active streams…')),
  };
  const hasTautulli = widgetServices(dashboard, 'streams', workspaceState.services).some((s) => s.type === 'tautulli');
  const widgets = dashboard.widgets
    .filter((widget) => widget.visible && (widget.id !== 'streams' || hasTautulli))
    .map((widget) => h('section', {
      class: `dashboard-widget widget-${widget.id} size-${widget.size}`, dataset: { widget: widget.id },
    }, h('div', { class: 'dashboard-widget-head' }, h('h2', { class: 'section-title' }, widget.label)), content[widget.id]));
  mount(root, diskBanner(ctx), recapBanner(ctx), hooksBanner(), h('div', { class: 'dashboard-grid', dataset: { dashboard: dashboard.id } }, ...widgets));
  // From the December notification: #/home?recap=<year>&play=1
  openRecapFromLink(ctx);

  layoutHoneycomb(honeycomb, tileEls);
  fitHexStatsIn(honeycomb);
  for (const svc of shown) hydrateCardStats(svc, workspaceCtx);
  hydrateOperations(workspaceCtx);
  hydrateUpcoming(widgetCtx('upcoming'));
  hydrateLinks(workspaceCtx);
  hydrateStreams(widgetCtx('streams'));
  hydrateSystem(workspaceCtx);
  // Live updates: when a shown service's queue or sessions change, refresh its
  // hex stats and the activity feed (and streams for media services) at once,
  // instead of waiting for the 30-second refresh.
  const MEDIA = new Set(['tautulli', 'jellyfin', 'emby']);
  liveRefreshMany(root, shown, (keys) => {
    const changed = shown.filter((svc) => keys.has(svc.key));
    for (const svc of changed) hydrateCardStats(svc, workspaceCtx);
    if (changed.length) hydrateOperations(workspaceCtx, true);
    if (changed.some((svc) => MEDIA.has(svc.type))) hydrateStreams(widgetCtx('streams'));
  });
  if (ctx.params.focus) requestAnimationFrame(() => document.querySelector(`.widget-${CSS.escape(ctx.params.focus)}`)?.scrollIntoView({ block: 'start' }));
}

const OVERVIEW_OPERATIONS_TTL = 60000;
const OVERVIEW_OPERATIONS_MAX_AGE = 86400000;
let lastOperations = null;
let lastOperationsKey = '';

function overviewScope(ctx) {
  const user = ctx.state.config?.auth?.user;
  const userId = typeof user === 'string'
    ? user
    : user && (user.id || user.uuid || user.username || user.email || user.title || user.displayName);
  const services = (ctx.state.services || []).map((svc) => `${svc.key}:${svc.type}`).sort().join(',');
  const clean = (value) => String(value || 'local').replace(/[^a-z0-9@._,-]/gi, '_').slice(0, 240);
  return `${clean(userId)}:${clean(services)}`;
}

function operationsCacheKey(ctx) { return `acc:overview:v1:${overviewScope(ctx)}:operations`; }
function operationsFingerprint(value) {
  if (!value || typeof value !== 'object') return '';
  const { generatedAt, ...content } = value;
  return JSON.stringify(content);
}

function renderOperations(ctx, key, data) {
  if (operationsCacheKey(ctx) !== key || !data || typeof data !== 'object') return;
  lastOperations = data;
  lastOperationsKey = key;
  const statusPanel = document.getElementById('ops-status-panel');
  const inboxPanel = document.getElementById('inbox-panel');
  const seerrPanel = document.getElementById('seerr-panel');
  const activityPanel = document.getElementById('activity-panel');
  if (!statusPanel && !inboxPanel && !seerrPanel && !activityPanel) return;
  const summary = lastOperations.summary || {};
  const unavailable = Object.values(ctx.state.status || {}).filter((entry) => entry && !entry.ok).length || summary.serviceErrors || 0;
  if (statusPanel) mount(statusPanel,
    summaryCard(summary.total || 0, 'Needs attention', summary.critical ? 'down' : summary.warning ? 'warn' : 'ok'),
    summaryCard(summary.critical || 0, 'Critical', summary.critical ? 'down' : 'muted'),
    summaryCard(summary.health || 0, 'Health', summary.health ? 'warn' : 'muted'),
    summaryCard(summary.missing || 0, 'Missing', summary.missing ? 'warn' : 'muted'),
    summaryCard(unavailable, 'Unavailable', unavailable ? 'down' : 'ok'),
  );
  if (inboxPanel) {
    const entries = lastOperations.inbox || [];
    mount(inboxPanel, entries.length ? h('div', { class: 'ops-inbox-list' }, ...entries.map((entry) => operationRow(entry, ctx, true))) : empty('', 'All clear', 'No actions currently need attention'));
  }
  if (seerrPanel) renderSeerrWidget(seerrPanel, ctx);
  wireTimeline(ctx);
}

async function hydrateOperations(ctx, silent = false, force = false) {
  const hasPanel = document.getElementById('ops-status-panel')
    || document.getElementById('inbox-panel')
    || document.getElementById('seerr-panel')
    || document.getElementById('activity-panel');
  if (!hasPanel) return;
  const key = operationsCacheKey(ctx);
  try {
    const result = await persistentSWR(key, () => ctx.api.operations({ fresh: force }), {
      ttl: OVERVIEW_OPERATIONS_TTL,
      maxAge: OVERVIEW_OPERATIONS_MAX_AGE,
      force,
      validate: (value) => !!value && typeof value === 'object' && Array.isArray(value.seerr) && Array.isArray(value.activity),
    });
    const renderedFingerprint = operationsFingerprint(result.data);
    renderOperations(ctx, key, result.data);
    if (result.refresh) {
      result.refresh.then((fresh) => {
        if (operationsFingerprint(fresh) !== renderedFingerprint) renderOperations(ctx, key, fresh);
        else if (operationsCacheKey(ctx) === key) { lastOperations = fresh; lastOperationsKey = key; }
      }).catch(() => { /* keep the last good Overview data */ });
    }
  } catch (error) {
    // A failed background/forced check must not replace previously rendered
    // cached data. Only show an error when this browser has no usable snapshot.
    if (lastOperationsKey === key && lastOperations) return;
    const inboxPanel = document.getElementById('inbox-panel');
    const seerrPanel = document.getElementById('seerr-panel');
    const activityPanel = document.getElementById('activity-panel');
    if (!silent && inboxPanel) mount(inboxPanel, empty('', 'Could not load action inbox', error.message));
    if (!silent && seerrPanel) mount(seerrPanel, empty('', 'Could not load Seerr requests and issues', error.message));
    if (!silent && activityPanel) mount(activityPanel, empty('', 'Could not load activity', error.message));
  }
}

function summaryCard(value, label, cls) {
  return h('div', { class: `ops-summary-card ${cls}` }, h('strong', {}, String(value)), h('span', {}, label));
}

function dashboardFeedEmpty(title, detail = '') {
  return h('div', { class: 'dashboard-feed-list' },
    h('div', { class: 'row dashboard-feed-row dashboard-feed-empty' },
      h('div', { class: 'poster dashboard-feed-icon' }, '✓'),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, title),
        detail ? h('div', { class: 'row-sub' }, detail) : null,
      ),
    ),
  );
}

// A widget renders its flowing poster-hex honeycomb when the user picks the
// "Hexagons" size in the dashboard builder — matching the Services tiles.
function isHexWidget(panel) {
  return !!panel?.closest('.dashboard-widget')?.classList.contains('size-hex');
}

function severityPillClass(severity) {
  return severity === 'critical' ? 'down' : severity === 'warning' ? 'warn' : 'muted';
}

function seerrEntryActions(entry, ctx) {
  if (entry.action?.type !== 'overseerr-request') return null;
  const act = async (verb, event) => {
    event.stopPropagation();
    try { await ctx.api.seerr(entry.serviceKey).post(`request/${entry.action.requestId}/${verb}`); toast(`Request ${verb}d`, 'success'); await hydrateOperations(ctx, false, true); }
    catch (error) { toast(error.message, 'error'); }
  };
  return actionGroup([
    { label: 'Approve', variant: 'primary', primary: true, onClick: (event) => act('approve', event) },
    { label: 'Decline', variant: 'danger', onClick: (event) => act('decline', event) },
  ], { sheetTitle: entry.title });
}

function renderSeerrWidget(panel, ctx) {
  const entries = lastOperations?.seerr || [];
  const summary = lastOperations?.seerrSummary || { requests: 0, pending: 0, issues: 0 };
  const badges = h('div', { class: 'seerr-widget-summary' },
    h('span', { class: 'pill muted' }, `${summary.requests || 0} requests`),
    h('span', { class: summary.pending ? 'pill warn' : 'pill muted' }, `${summary.pending || 0} pending`),
    h('span', { class: summary.issues ? 'pill down' : 'pill muted' }, `${summary.issues || 0} open issues`),
    approveAllButton(ctx, entries),
  );
  if (!entries.length) {
    mount(panel, badges, dashboardFeedEmpty('No Seerr requests or open issues', 'New requests and reported issues will appear here'));
    return;
  }
  // Hexagons size → flowing poster-hex honeycomb; otherwise a list.
  if (isHexWidget(panel)) {
    const rendered = entries.map((entry) => {
      const requestBadge = seerrRequestBadge(entry);
      const card = posterHexCard({
        title: entry.title,
        sub: entry.serviceLabel || '',
        pills: [requestBadge || {
          label: (entry.kind || 'event').replace('seerr-', ''),
          cls: severityPillClass(entry.severity),
        }],
        actions: seerrEntryActions(entry, ctx),
        onClick: () => entry.serviceKey && ctx.go(entry.serviceKey, entry.tab ? { tab: entry.tab } : {}),
      });
      return { entry, el: card };
    });
    mount(panel, badges, hive(rendered.map((r) => r.el), panel.clientWidth));
    enrichSeerrHexes(ctx, rendered);
    return;
  }
  // Render immediately with server-provided fallbacks (title or "Request #id"),
  // keeping the element handles so we can patch each row in place once the
  // matching TMDB detail resolves.
  const rendered = entries.map((entry) => ({ entry, el: operationRow(entry, ctx, true) }));
  mount(panel, badges, h('div', { class: 'seerr-widget-list dashboard-feed-list' }, ...rendered.map((r) => r.el)));
  enrichSeerrRequests(ctx, rendered);
}

// Hex-tile variant of the Seerr enrichment: patch the poster background and
// title text of each hex once its TMDB detail resolves.
async function enrichSeerrHexes(ctx, rendered) {
  const targets = rendered.filter(({ entry }) => entry.media?.tmdbId).slice(0, 8);
  await Promise.all(targets.map(async ({ entry, el }) => {
    if (!el.isConnected) return;
    try {
      const detail = await seerrDetail(ctx, entry.serviceKey, entry.media.mediaType, entry.media.tmdbId);
      if (!detail || !el.isConnected) return;
      const title = detail.title || detail.name || detail.originalTitle || detail.originalName;
      const titleEl = el.querySelector('.hx-title');
      if (titleEl && title) titleEl.textContent = title;
      if (detail.posterPath) {
        const face = el.querySelector('.hx-face');
        if (face) face.style.backgroundImage = `url(https://image.tmdb.org/t/p/w300${detail.posterPath})`;
      }
    } catch { /* keep fallback */ }
  }));
}

// Lazily fetch up to five movie/tv detail records (deduped/cached via
// seerrDetail) and update the dashboard rows with real title/year/poster and
// the structured media-type/requester/target line. Failed lookups gracefully
// retain the server "Request #id" fallback already on screen.
async function enrichSeerrRequests(ctx, rendered) {
  const targets = rendered
    .filter(({ entry }) => entry.kind === 'seerr-request' && entry.media?.tmdbId)
    .slice(0, 5);
  await Promise.all(targets.map(async ({ entry, el }) => {
    if (!el.isConnected) return;
    try {
      const detail = await seerrDetail(ctx, entry.serviceKey, entry.media.mediaType, entry.media.tmdbId);
      if (detail && el.isConnected) applySeerrDetail(el, entry, detail);
    } catch { /* keep fallback */ }
  }));
}

function applySeerrDetail(el, entry, detail) {
  const title = detail.title || detail.name || detail.originalTitle || detail.originalName;
  const date = detail.releaseDate || detail.firstAirDate || '';
  const year = date && Number.isFinite(new Date(date).getFullYear()) ? new Date(date).getFullYear() : '';
  const titleEl = el.querySelector('.row-title');
  if (titleEl && title) {
    clear(titleEl);
    titleEl.appendChild(document.createTextNode(title));
    if (year) titleEl.appendChild(h('span', { class: 'dim nowrap' }, ` (${year})`));
  }
  const posterEl = el.querySelector('.poster');
  if (posterEl && detail.posterPath) {
    const fallback = posterEl.firstChild ? posterEl.firstChild.cloneNode(true) : document.createTextNode('•');
    const img = h('img', {
      src: `${TMDB_POSTER_BASE}${detail.posterPath}`, loading: 'lazy', alt: '',
      style: { width: '100%', height: '100%', objectFit: 'cover', borderRadius: '8px' },
      onerror: function () { this.replaceWith(fallback); },
    });
    clear(posterEl);
    posterEl.appendChild(img);
  }
  const subEl = el.querySelector('.row-sub');
  if (subEl) {
    const mt = entry.media.mediaType === 'tv' ? 'TV' : 'Movie';
    const availability = entry.availabilityLabel || MEDIA_AVAILABILITY[entry.media.availability] || '';
    const parts = [mt, availability, entry.requester ? `by ${entry.requester}` : null, entry.target].filter(Boolean);
    subEl.textContent = parts.join(' · ');
  }
}

function operationRow(entry, ctx, actionable = false) {
  const navigate = () => entry.serviceKey && ctx.go(entry.serviceKey, entry.tab ? { tab: entry.tab } : {});
  const entrySvc = (ctx.state?.services || []).find((s) => s.key === entry.serviceKey);
  const meta = entrySvc ? serviceMeta(entrySvc) : (SERVICE_META[entry.serviceType] || {});
  const requestBadge = seerrRequestBadge(entry);
  let actions = null;
  let row = null;
  if (actionable && entry.action?.type === 'overseerr-request') {
    actions = seerrDecisionButtons(entry, ctx, () => row);
  } else if (actionable && entry.action?.type === 'arr-queue' && entry.queue && (entry.serviceType === 'sonarr' || entry.serviceType === 'radarr')) {
    // Fix import / Remove… / Blocklist & search, right in the inbox.
    const kind = entry.serviceType === 'sonarr' ? 'series' : 'movie';
    const list = queueActionList(ctx.api.arr(entry.serviceKey), kind, entry.queue, { onDone: () => hydrateOperations(ctx, false, true) })
      .map((a) => ({ ...a, onClick: (e) => { e?.stopPropagation?.(); return a.onClick(e); } }));
    actions = actionGroup(list, { sheetTitle: entry.title });
  }
  row = h('div', { class: `row dashboard-feed-row operation-row severity-${entry.severity || 'info'}${entry.serviceKey ? ' clickable' : ''}`, onclick: navigate },
    h('div', { class: 'poster dashboard-feed-icon' }, svcIcon(meta.logo, meta.emoji || '•', 22)),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, entry.title),
      h('div', { class: 'row-sub' }, `${entry.serviceLabel || ''}${entry.detail ? ` · ${entry.detail}` : ''}`),
      h('div', { class: 'meta-line' }, h('span', { class: `pill ${requestBadge?.cls || 'muted'}` }, requestBadge?.label || entry.kind || 'event'), entry.at ? h('span', {}, fmtRelative(entry.at)) : null)),
    actions,
  );
  return row;
}

// Approve / Decline as two always-visible buttons (also on phones, where an
// action group would hide Decline behind "⋯"). The row updates in place —
// status pill flips, buttons give way to a result — instead of reloading the
// whole feed, so the list doesn't jump while you work through it.
function seerrDecisionButtons(entry, ctx, getRow) {
  const wrap = h('div', { class: 'row-actions seerr-decide' });
  const decide = async (verb, event) => {
    event.stopPropagation();
    const btns = [...wrap.querySelectorAll('button')];
    btns.forEach((b) => { b.disabled = true; });
    try {
      await ctx.api.seerr(entry.serviceKey).post(`request/${entry.action.requestId}/${verb}`);
      markSeerrDecided(getRow(), wrap, verb);
      toast(`Request ${verb}d`, 'success');
      setTimeout(() => hydrateOperations(ctx, true, true), 1600); // refresh counts after the row settles
    } catch (error) {
      btns.forEach((b) => { b.disabled = false; });
      toast(error.message, 'error');
    }
  };
  wrap.append(
    h('button', { class: 'btn sm primary', type: 'button', 'aria-label': `Approve ${entry.title}`, onclick: (e) => decide('approve', e) }, '✓ Approve'),
    h('button', { class: 'btn sm danger', type: 'button', 'aria-label': `Decline ${entry.title}`, onclick: (e) => decide('decline', e) }, '× Decline'),
  );
  return wrap;
}

function markSeerrDecided(row, wrap, verb) {
  if (!row) return;
  const approved = verb === 'approve';
  const pill = row.querySelector('.meta-line .pill');
  if (pill) { pill.className = `pill ${approved ? 'ok' : 'down'}`; pill.textContent = approved ? 'Approved' : 'Declined'; }
  wrap.replaceChildren(h('span', { class: `seerr-decided ${approved ? 'ok' : 'down'}` }, approved ? '✓ Approved' : '× Declined'));
  row.classList.add('decided');
}

// "Approve all" for the Seerr widget header (pending requests only).
function approveAllButton(ctx, entries) {
  const pending = entries.filter((e) => e.action?.type === 'overseerr-request');
  if (pending.length < 2) return null;
  return h('button', { class: 'btn sm primary seerr-approve-all', type: 'button', onclick: () => confirmModal({
    title: `Approve ${pending.length} requests?`,
    message: pending.slice(0, 8).map((e) => e.title).join(' · ') + (pending.length > 8 ? ` · and ${pending.length - 8} more` : ''),
    confirmLabel: `Approve ${pending.length}`,
    onConfirm: async () => {
      const results = await Promise.allSettled(pending.map((e) => ctx.api.seerr(e.serviceKey).post(`request/${e.action.requestId}/approve`)));
      const failed = results.filter((r) => r.status === 'rejected').length;
      toast(failed ? `Approved ${pending.length - failed}, ${failed} failed` : `Approved ${pending.length} requests`, failed ? 'error' : 'success');
      hydrateOperations(ctx, false, true);
    },
  }) }, `✓ Approve all (${pending.length})`);
}

function wireTimeline(ctx) {
  const panel = document.getElementById('activity-panel');
  if (!panel || !lastOperations) return;
  const search = document.getElementById('timeline-search');
  const kind = document.getElementById('timeline-kind');
  const events = lastOperations.activity || [];
  if (kind && kind.options.length <= 1) {
    for (const value of [...new Set(events.map((entry) => entry.kind))].sort()) kind.appendChild(h('option', { value }, value.replace(/(^|-)(\w)/g, (_, a, b) => `${a ? ' ' : ''}${b.toUpperCase()}`)));
  }
  const render = () => {
    const term = (search?.value || '').trim().toLowerCase();
    const selectedKind = kind?.value || '';
    const shown = events.filter((entry) => (!selectedKind || entry.kind === selectedKind) && (!term || `${entry.title} ${entry.detail} ${entry.serviceLabel}`.toLowerCase().includes(term)));
    mount(panel, shown.length
      ? h('div', { class: 'timeline-list dashboard-feed-list' }, ...shown.map((entry) => operationRow(entry, ctx)))
      : dashboardFeedEmpty('No matching activity'));
  };
  search?.addEventListener('input', render);
  kind?.addEventListener('change', render);
  render();
}

async function hydrateLinks(ctx) {
  const panel = document.getElementById('links-panel');
  if (!panel) return;
  let links = [];
  try { links = await ctx.api.links(); } catch { /* ignore */ }
  if (!links.length) { mount(panel, h('div', { class: 'dim' }, 'No custom links yet — add them in Settings → Custom Links.')); return; }
  mount(panel, h('div', { class: 'link-grid' }, ...links.map((l) => h('a', {
    class: 'link-tile', href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.url,
  },
    h('span', { class: 'link-ico' }, l.icon ? h('img', { src: l.icon, alt: '', style: { width: '30px', height: '30px', objectFit: 'contain' } }) : (l.label || '?').slice(0, 1).toUpperCase()),
    h('span', { class: 'link-label' }, l.label),
  ))));
}

const pad2 = (n) => String(n ?? 0).padStart(2, '0');

function fmtStreamBandwidth(kbps) {
  const n = Number(kbps) || 0;
  return n >= 1000 ? `${(n / 1000).toFixed(1)} Mbps` : `${n} kbps`;
}

// Tautulli "Active Streams" Overview widget: a summary line (streaming /
// direct-play / bandwidth) plus a now-playing list, aggregated across every
// configured Tautulli instance. Posters stream through the proxy so the Plex
// token stays server-side. The section itself is only rendered when at least
// one Tautulli service exists (see the render filter above).
async function hydrateStreams(ctx) {
  const panel = document.getElementById('streams-panel');
  if (!panel) return;
  const { api } = ctx;
  const services = (ctx.state.services || []).filter((svc) => svc.type === 'tautulli');
  if (!services.length) return;
  try {
    const results = (await Promise.all(services.map((svc) =>
      api.tautulli(svc.key).get('get_activity').then((d) => ({ svc, d })).catch(() => null)
    ))).filter(Boolean);
    let streamCount = 0; let directPlay = 0; let bandwidth = 0;
    const items = [];
    for (const { svc, d } of results) {
      const sessions = d.sessions || [];
      streamCount += Number(d.stream_count ?? sessions.length) || 0;
      directPlay += Number(d.stream_count_direct_play) || 0;
      bandwidth += Number(d.total_bandwidth) || 0;
      for (const s of sessions) items.push({ svc, s });
    }
    const badges = h('div', { class: 'seerr-widget-summary' },
      h('span', { class: streamCount ? 'pill ok' : 'pill muted' }, `${streamCount} streaming`),
      h('span', { class: 'pill muted' }, `${directPlay} direct play`),
      h('span', { class: 'pill muted' }, fmtStreamBandwidth(bandwidth)),
    );
    const hex = isHexWidget(panel);
    if (!items.length) {
      if (hex) {
        // Match the hex layout even when idle: a single "no streams" hexagon.
        const idle = posterHexCard({ title: 'No active streams', sub: 'Nobody is watching right now' });
        mount(panel, badges, hive([idle], panel.clientWidth));
      } else {
        mount(panel, badges, dashboardFeedEmpty('No active streams', 'Nobody is watching right now'));
      }
      return;
    }

    const proxyPoster = (svc, s, w, ht) => {
      const thumb = s.grandparent_thumb || s.thumb;
      return thumb
        ? `/api/proxy/${svc.key}/api/v2?${new URLSearchParams({ cmd: 'pms_image_proxy', img: thumb, width: String(w), height: String(ht), fallback: 'poster' }).toString()}`
        : null;
    };

    // Hexagons size → flowing poster-hex honeycomb (like the Tautulli page); otherwise a list.
    if (hex) {
      const cards = items.map(({ svc, s }) => {
        const decision = tautulliDecision(s.transcode_decision);
        return posterHexCard({
          posterUrl: proxyPoster(svc, s, 300, 450),
          title: s.full_title || s.title,
          sub: `${showcaseName(s.friendly_name || s.user || 'unknown')} · ${s.state || 'playing'}`,
          pills: [{ label: decision.label, cls: decision.cls }],
          progress: Number(s.progress_percent) || 0,
          onClick: () => goTo(svc.key, 'streams'),
        });
      });
      mount(panel, badges, hive(cards, panel.clientWidth));
      return;
    }

    const rows = items.map(({ svc, s }) => {
      const decision = tautulliDecision(s.transcode_decision);
      return activityRow({
        posterUrl: proxyPoster(svc, s, 80, 80), title: s.full_title || s.title,
        sub: `${showcaseName(s.friendly_name || s.user || 'unknown')} · ${s.state || 'playing'} · ${decision.label}`,
        progress: Number(s.progress_percent) || 0,
        nav: { key: svc.key, tab: 'streams' },
      });
    });
    mount(panel, badges, h('div', { class: 'dashboard-feed-list' }, ...rows));
  } catch (error) {
    mount(panel, empty('', 'Could not load active streams', error.message));
  }
}

// Upcoming widget view mode: a chronological list (default) or a month calendar.
function getUpcomingView() { try { return localStorage.getItem('upcoming-view') === 'calendar' ? 'calendar' : 'list'; } catch { return 'list'; } }
function setUpcomingView(v) { try { localStorage.setItem('upcoming-view', v === 'calendar' ? 'calendar' : 'list'); prefsChanged(); } catch { /* ignore */ } }

// Header: a window label + a List/Calendar segmented toggle. Switching re-runs
// hydrateUpcoming (which refetches for the mode's date range) without a reload.
function upcomingHeader(ctx) {
  const mode = getUpcomingView();
  const label = h('div', { class: 'upcoming-window', id: 'upcoming-window' }, mode === 'calendar' ? '' : 'Next 14 days');
  const seg = (id, text) => {
    const b = h('button', { class: `view-seg ${mode === id ? 'active' : ''}`, dataset: { v: id } }, text);
    b.addEventListener('click', () => {
      if (getUpcomingView() === id) return;
      setUpcomingView(id);
      for (const x of toggle.children) x.classList.toggle('active', x.dataset.v === id);
      hydrateUpcoming(ctx);
    });
    return b;
  };
  const toggle = h('div', { class: 'view-toggle upcoming-toggle' }, seg('list', 'List'), seg('calendar', 'Calendar'));
  return h('div', { class: 'upcoming-tools-wrap' },
    h('div', { class: 'upcoming-tools dashboard-feed-tools' }, label, toggle),
    upcomingInstanceChips(ctx));
}

// One toggle chip per calendar instance (only shown with 2+ instances).
// Hidden instances aren't fetched at all; the choice persists per browser.
const CALENDAR_TYPES = new Set(['sonarr', 'radarr', 'lidarr', 'readarr', 'bindery']);
function upcomingArrs(ctx) {
  return (ctx.state.services || []).filter((x) => CALENDAR_TYPES.has(x.type) && x.configured);
}
export function upcomingInstanceChips(ctx, onChange = () => hydrateUpcoming(ctx)) {
  const arrs = upcomingArrs(ctx);
  if (arrs.length < 2) return null;
  const bar = h('div', { class: 'upcoming-instances', role: 'group', 'aria-label': 'Show calendar instances' });
  const paint = () => {
    const hidden = hiddenUpcoming();
    const allHidden = arrs.every((s) => hidden.has(s.key));
    for (const b of bar.children) {
      const on = allHidden || !hidden.has(b.dataset.key);
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  for (const svc of arrs) {
    const meta = serviceMeta(svc);
    bar.appendChild(h('button', {
      type: 'button', class: 'upcoming-chip', dataset: { key: svc.key }, title: `Show or hide ${svc.label}`,
      onclick: () => {
        const hidden = hiddenUpcoming();
        const visible = arrs.filter((s) => !hidden.has(s.key));
        const isOn = !hidden.has(svc.key);
        if (isOn && visible.length === 1) { toast('At least one instance stays visible', 'info', 1800); return; }
        setUpcomingHidden(svc.key, isOn);
        paint();
        onChange();
      },
    }, h('span', { class: 'upcoming-chip-ico' }, svcIcon(meta.logo, meta.emoji || '', 14)), svc.label));
  }
  paint();
  return bar;
}

// Month grid for the current month with per-day release chips. Days outside the
// month are blank; today is highlighted; a chip deep-links to the service's
// Calendar tab.
export function renderUpcomingCalendar(panel, items, { year, month, today }) {
  const byDay = new Map();
  for (const it of items) {
    const d = new Date(it.when);
    if (d.getFullYear() !== year || d.getMonth() !== month) continue;
    const k = d.getDate();
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(it);
  }
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDow = new Date(year, month, 1).getDay();
  const todayDate = (today.getFullYear() === year && today.getMonth() === month) ? today.getDate() : -1;
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const head = h('div', { class: 'up-cal-head' }, ...WD.map((d) => h('div', { class: 'up-cal-wd' }, d)));
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(h('div', { class: 'up-cal-day is-empty' }));
  for (let day = 1; day <= daysInMonth; day++) {
    const evs = byDay.get(day) || [];
    const attrs = { class: `up-cal-day${day === todayDate ? ' is-today' : ''}${evs.length ? ' has-events is-clickable' : ''}` };
    if (evs.length) {
      const open = () => openUpcomingDayModal(new Date(year, month, day), evs);
      attrs.role = 'button';
      attrs.tabindex = '0';
      attrs.title = `${evs.length} release${evs.length > 1 ? 's' : ''} — tap to view`;
      attrs.onclick = open;
      attrs.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
    }
    cells.push(h('div', attrs,
      h('div', { class: 'up-cal-daynum' }, String(day)),
      ...evs.slice(0, 3).map((it) => {
        const meta = serviceMeta(it.svc);
        return h('div', { class: 'up-cal-ev', title: `${it.title}${it.sub ? ` — ${it.sub}` : ''}` },
          h('span', { class: 'up-cal-ev-ico' }, svcIcon(meta.logo, meta.emoji || '', 14)),
          h('span', { class: 'up-cal-ev-t' }, it.title),
        );
      }),
      evs.length > 3 ? h('div', { class: 'up-cal-more' }, `+${evs.length - 3} more`) : null,
    ));
  }
  while (cells.length % 7 !== 0) cells.push(h('div', { class: 'up-cal-day is-empty' }));
  mount(panel, h('div', { class: 'up-cal' }, head, h('div', { class: 'up-cal-grid' }, ...cells)));
}

// Expanded day view: lists every release on a given day (full titles, service,
// sub-line and air time), each row deep-linking to that service's Calendar tab.
// Upcoming rows (list and calendar day view) open the item's library filtered
// to that title. Rows are divs, so give them button semantics + Enter/Space.
export function upcomingRowProps(it) {
  const open = () => openInArr({ svc: it.svc, title: it.filterTitle || it.title });
  return {
    class: 'row up-row dashboard-feed-row clickable', role: 'button', tabindex: '0',
    title: `Open in ${it.svc.label}`, onclick: open,
    onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); open(); } },
  };
}

export function openUpcomingDayModal(date, evs) {
  const sorted = [...evs].sort((a, b) => new Date(a.when) - new Date(b.when));
  const rows = sorted.map((it) => {
    const meta = serviceMeta(it.svc);
    return h('div', upcomingRowProps(it),
      h('div', { class: 'poster dashboard-feed-icon' }, svcIcon(meta.logo, meta.emoji || '', 22)),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title', style: { fontSize: '14px' } }, it.title),
        h('div', { class: 'meta-line', style: { marginTop: '2px' } },
          h('span', { class: 'pill muted' }, it.svc.label),
          it.sub ? h('span', { class: 'dim' }, it.sub) : null,
          it.allDay ? null : h('span', {}, new Date(it.when).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
        ),
      ),
    );
  });
  const title = date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  openModal({ title, body: h('div', { class: 'list dashboard-feed-list' }, ...rows) });
}

// Releases between start and end across the visible (not hidden via the
// instance chips) calendar instances: Sonarr episodes at their air time;
// Radarr, Lidarr and book releases as all-day items on their date. Those
// dates come as midnight UTC, which would land on the day before west of
// UTC, so they're placed on their UTC date in local time.
export const releaseDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).toISOString();
};
export async function fetchUpcomingItems(ctx, start, end) {
  const s = start.toISOString(), e = end.toISOString();
  const arrs = visibleUpcomingServices(upcomingArrs(ctx));
  const items = [];
  const allDay = (when, x) => { const day = releaseDay(when); if (day) items.push({ ...x, when: day, allDay: true }); };
  await Promise.all(arrs.map(async (svc) => {
    try {
      if (svc.type === 'sonarr') {
        const eps = await ctx.api.arr(svc.key).get(`calendar?start=${s}&end=${e}&includeSeries=true`);
        for (const ep of (eps || [])) if (ep.airDateUtc) items.push({ when: ep.airDateUtc, title: `${(ep.series && ep.series.title) || 'Unknown'} · S${pad2(ep.seasonNumber)}E${pad2(ep.episodeNumber)}`, filterTitle: (ep.series && ep.series.title) || '', sub: ep.title || '', svc, episode: { seriesId: ep.seriesId, seriesTitle: (ep.series && ep.series.title) || '', seasonNumber: ep.seasonNumber, episodeNumber: ep.episodeNumber } });
      } else if (svc.type === 'radarr') {
        const movies = await ctx.api.arr(svc.key).get(`calendar?start=${s}&end=${e}`);
        for (const m of (movies || [])) { const when = m.digitalRelease || m.physicalRelease || m.inCinemas; if (when) allDay(when, { title: `${m.title}${m.year ? ` (${m.year})` : ''}`, filterTitle: m.title || '', sub: 'Release', svc }); }
      } else if (svc.type === 'lidarr') {
        const albums = await ctx.api.arrV1(svc.key).get(`calendar?start=${s}&end=${e}&includeArtist=true`);
        for (const a of (albums || [])) { const artist = (a.artist && a.artist.artistName) || ''; if (a.releaseDate) allDay(a.releaseDate, { title: `${artist ? `${artist} — ` : ''}${a.title}`, filterTitle: artist, sub: a.albumType || 'Album', svc }); }
      } else {
        // Readarr-type apps (Chaptarr) and Bindery.
        const books = svc.type === 'bindery'
          ? await createBookServiceClient(ctx.api, svc).calendar(s, e)
          : await ctx.api.arrV1(svc.key).get(`calendar?start=${s}&end=${e}&includeAuthor=true`);
        for (const b of (books || [])) { const author = (b.author && b.author.authorName) || b.authorName || ''; if (b.releaseDate) allDay(b.releaseDate, { title: `${author ? `${author} — ` : ''}${b.title}`, filterTitle: author, sub: 'Book', svc }); }
      }
    } catch { /* ignore per-service */ }
  }));
  return collapseSeasonDrops(items);
}

// Merged upcoming calendar across all configured Sonarr + Radarr instances.
async function hydrateUpcoming(ctx) {
  const panel = document.getElementById('upcoming-panel');
  if (!panel) return;
  const mode = getUpcomingView();
  const label = document.getElementById('upcoming-window');
  const today = new Date();
  let start; let end;
  if (mode === 'calendar') {
    // Whole current month, so the grid shows the full month's releases.
    start = new Date(today.getFullYear(), today.getMonth(), 1);
    end = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    if (label) label.textContent = today.toLocaleDateString([], { month: 'long', year: 'numeric' });
  } else {
    start = new Date();
    end = new Date(); end.setDate(end.getDate() + 14);
    if (label) label.textContent = 'Next 14 days';
  }
  const items = await fetchUpcomingItems(ctx, start, end);
  if (mode === 'calendar') {
    return renderUpcomingCalendar(panel, items, { year: today.getFullYear(), month: today.getMonth(), today });
  }
  if (!items.length) { mount(panel, dashboardFeedEmpty('Nothing upcoming', 'No releases in the next 2 weeks')); return; }
  items.sort((a, b) => new Date(a.when) - new Date(b.when));
  const blocks = upcomingListBlocks(items);
  mount(panel, h('div', { class: 'list dashboard-feed-list' }, ...blocks));
}

// Day headers + rows for a chronological list of upcoming items.
export function upcomingListBlocks(items) {
  items = [...items].sort((a, b) => new Date(a.when) - new Date(b.when));
  const byDay = new Map();
  for (const it of items) {
    const key = new Date(it.when).toDateString();
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(it);
  }
  const blocks = [];
  for (const [day, list] of byDay) {
    blocks.push(h('div', { class: 'up-day dashboard-feed-day' }, fmtDate(day)));
    for (const it of list) {
      const meta = serviceMeta(it.svc);
      blocks.push(h('div', upcomingRowProps(it),
        h('div', { class: 'poster dashboard-feed-icon' }, svcIcon(meta.logo, meta.emoji || '', 22)),
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title', style: { fontSize: '14px' } }, it.title),
          h('div', { class: 'meta-line', style: { marginTop: '2px' } },
            h('span', { class: 'pill muted' }, it.svc.label),
            it.sub ? h('span', { class: 'dim' }, it.sub) : null,
            it.allDay ? null : h('span', {}, new Date(it.when).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
          ),
        ),
      ));
    }
  }
  return blocks;
}

// Silent refresh used by the auto-refresh interval (no loading flash).
export function refreshHome(ctx) {
  hydrateOperations(ctx, true);
  hydrateStreams(ctx);
  hydrateSystem(ctx);
  for (const svc of ctx.state.services) hydrateCardStats(svc, ctx);
}

// ---- Optional system-monitor hexes (attach to the services honeycomb) ----
function usageDot(pct) { const n = Number(pct) || 0; return n >= 90 ? 'down' : n >= 70 ? 'warn' : 'ok'; }
function diskName(p) {
  const s = String(p || '');
  if (s === '/' || s === '\\') return 'Root';
  return s.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || s;
}
function netRate(v) { return v == null ? '—' : `${fmtBytes(v)}/s`; }
function dotColor(cls) { return cls === 'down' ? '#ef4444' : cls === 'warn' ? '#f59e0b' : 'var(--accent)'; }

// Rolling ~60s history of CPU% and memory% for the sparkline graphs.
const SYS_WINDOW_MS = 60000;
const SYS_SAMPLE_MS = 3000;
const sysHistory = { cpu: [], mem: [] };
function pushSysSample(sys) {
  const t = Date.now();
  if (sys.cpu) sysHistory.cpu.push({ t, v: Number(sys.cpu.percent) || 0 });
  if (sys.mem) sysHistory.mem.push({ t, v: Number(sys.mem.percent) || 0 });
  const cutoff = t - SYS_WINDOW_MS - SYS_SAMPLE_MS;
  sysHistory.cpu = sysHistory.cpu.filter((p) => p.t >= cutoff);
  sysHistory.mem = sysHistory.mem.filter((p) => p.t >= cutoff);
}

// A small SVG sparkline built as an HTML string (so it lands in the SVG
// namespace via innerHTML). The wrapper sets `color`, so `currentColor` tints
// the line/fill by severity.
function sparkline(points, cls) {
  const W = 116; const H = 30; const pad = 2;
  const vals = (points || []).map((p) => Math.max(0, Math.min(100, Number(p.v) || 0)));
  let inner;
  if (vals.length < 2) {
    inner = `<line x1="0" y1="${H - pad}" x2="${W}" y2="${H - pad}" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.5"/>`;
  } else {
    const n = vals.length;
    const xs = (i) => (pad + (i / (n - 1)) * (W - pad * 2));
    const ys = (v) => (H - pad - (v / 100) * (H - pad * 2));
    let line = '';
    vals.forEach((v, i) => { line += `${i ? 'L' : 'M'}${xs(i).toFixed(1)} ${ys(v).toFixed(1)} `; });
    const area = `${line}L${xs(n - 1).toFixed(1)} ${H} L${xs(0).toFixed(1)} ${H} Z`;
    inner = `<path d="${area}" fill="currentColor" fill-opacity="0.16"/>`
      + `<path d="${line.trim()}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  return h('div', { class: 'hex-spark', style: { color: dotColor(cls) }, html: `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="${H}">${inner}</svg>` });
}

// Stat-style system hex (disk / network): icon, name, two stats.
// Disk cells optionally get a bottom-up percentage fill inside the clipped face.
function systemHex({ icon, name, stats, dotClass, title, fillPercent = null }) {
  const hasFill = fillPercent !== null && fillPercent !== undefined;
  return h('div', { class: `hex-cell hex-static hex-system${hasFill ? ' hex-disk' : ''}`, title: title || name },
    h('div', { class: 'hex-border' }),
    h('div', { class: 'hex-face' },
      hasFill ? h('div', { class: 'hex-disk-fill', 'aria-hidden': 'true', style: { height: pct(fillPercent) } }) : null,
      h('div', { class: 'hex-inner' },
        h('span', { class: `hex-dot ${dotClass || ''}` }),
        h('span', { class: 'hex-sys-ico' }, icon),
        h('div', { class: 'hex-name' }, name),
        h('div', { class: 'hex-stats' }, ...stats.map(([v, l]) => stat(v, l))),
      ),
    ),
  );
}

// Graph-style system hex (CPU / memory): name, big value, 60s sparkline.
function systemGraphHex({ icon, name, value, dotClass, history, title }) {
  return h('div', { class: 'hex-cell hex-static hex-system hex-graph', title: title || name },
    h('div', { class: 'hex-border' }),
    h('div', { class: 'hex-face' },
      h('div', { class: 'hex-inner' },
        h('span', { class: `hex-dot ${dotClass || ''}` }),
        h('div', { class: 'hex-name' }, `${icon} ${name}`),
        h('div', { class: 'hex-graph-val' }, `${value}%`),
        sparkline(history, dotClass),
      ),
    ),
  );
}

function systemCpuHex(sys) {
  const cpu = (sys.cpu && sys.cpu.percent) || 0;
  return systemGraphHex({
    icon: '🖥', name: 'CPU', value: cpu, dotClass: usageDot(cpu), history: sysHistory.cpu,
    title: `CPU ${cpu}%${sys.cpu && sys.cpu.cores ? ` · ${sys.cpu.cores} cores` : ''} · last 60s`,
  });
}
function systemMemHex(sys) {
  const mem = (sys.mem && sys.mem.percent) || 0;
  const detail = sys.mem ? ` · ${fmtBytes(sys.mem.used)} / ${fmtBytes(sys.mem.total)}` : '';
  return systemGraphHex({
    icon: '🧠', name: 'Memory', value: mem, dotClass: usageDot(mem), history: sysHistory.mem,
    title: `Memory ${mem}%${detail} · last 60s`,
  });
}

function systemDiskHex(d) {
  if (d.error) {
    return systemHex({ icon: '💾', name: diskName(d.path), stats: [['—', 'Used'], ['error', d.error]], dotClass: 'down', fillPercent: 0, title: `${d.path}: ${d.error}` });
  }
  return systemHex({
    icon: '💾', name: diskName(d.path),
    stats: [[`${d.percent}%`, 'Used'], [fmtBytes(d.free), 'Free']],
    dotClass: usageDot(d.percent),
    fillPercent: d.percent,
    title: `${d.path} · ${fmtBytes(d.used)} / ${fmtBytes(d.total)} used`,
  });
}

function systemNetHex(net) {
  return systemHex({
    icon: '🌐', name: 'Network',
    stats: [[netRate(net.rxSec), '↓ Down'], [netRate(net.txSec), '↑ Up']],
    dotClass: 'ok',
    title: 'Network throughput',
  });
}

// Stable per-disk hex id derived from the mount path (so selection/filtering
// never desyncs the in-place value updates from the rendered hexes).
const diskHexId = (p) => 'sys-hex-disk-' + (String(p).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'root');

function buildSystemCells(sys, prefs) {
  const cells = [];
  if (prefs.cpu) { const el = systemCpuHex(sys); el.id = 'sys-hex-cpu'; cells.push(el); }
  if (prefs.memory) { const el = systemMemHex(sys); el.id = 'sys-hex-mem'; cells.push(el); }
  if (prefs.disk) (sys.disks || []).filter((d) => diskVisible(d.path, prefs)).forEach((d) => { const el = systemDiskHex(d); el.id = diskHexId(d.path); cells.push(el); });
  if (prefs.network && sys.net) { const el = systemNetHex(sys.net); el.id = 'sys-hex-net'; cells.push(el); }
  return cells;
}

// Patch a CPU/memory graph hex (dot severity + value + sparkline) in place.
function patchGraphHex(id, value, history) {
  const el = document.getElementById(id);
  if (!el) return;
  const cls = usageDot(value);
  const dot = el.querySelector('.hex-dot'); if (dot) dot.className = `hex-dot ${cls}`;
  const val = el.querySelector('.hex-graph-val'); if (val) val.textContent = `${value}%`;
  const spark = el.querySelector('.hex-spark'); if (spark) spark.replaceWith(sparkline(history, cls));
}

// Update the folded-in system hexes in place from a stats payload (no row
// rebuild, so the service tiles and their hydration are never disturbed).
function updateSystemHexes(sys) {
  patchGraphHex('sys-hex-cpu', (sys.cpu && sys.cpu.percent) || 0, sysHistory.cpu);
  patchGraphHex('sys-hex-mem', (sys.mem && sys.mem.percent) || 0, sysHistory.mem);
  (sys.disks || []).forEach((d) => {
    const el = document.getElementById(diskHexId(d.path));
    if (!el) return;
    const dot = el.querySelector('.hex-dot');
    const vals = el.querySelectorAll('.stat-value');
    const fill = el.querySelector('.hex-disk-fill');
    if (fill) fill.style.height = pct(d.error ? 0 : d.percent);
    if (d.error) { if (dot) dot.className = 'hex-dot down'; return; }
    if (dot) dot.className = `hex-dot ${usageDot(d.percent)}`;
    if (vals[0]) vals[0].textContent = `${d.percent}%`;
    setStatValue(vals[1], fmtBytes(d.free));
  });
  if (sys.net) {
    const el = document.getElementById('sys-hex-net');
    if (el) { const vals = el.querySelectorAll('.stat-value'); setStatValue(vals[0], netRate(sys.net.rxSec)); setStatValue(vals[1], netRate(sys.net.txSec)); }
  }
}

// Dedicated fast sampler (only while the Overview + monitor are active) so the
// CPU/memory graphs trace a live last-60s window. Self-stops when the system
// hexes leave the DOM (navigation) or the feature is turned off.
let sysTimer = null;
function stopSystemSampler() { if (sysTimer) { clearInterval(sysTimer); sysTimer = null; } }
function startSystemSampler(ctx) {
  if (sysTimer) return;
  sysTimer = setInterval(async () => {
    const hive = document.getElementById('services-hive');
    if (!hive || !getSysmonPrefs().enabled || !hive.querySelector('.hex-system')) { stopSystemSampler(); return; }
    if (pageHidden()) return; // nobody is looking: skip the sample
    let sys; try { sys = await ctx.api.system(); } catch { return; }
    pushSysSample(sys);
    updateSystemHexes(sys);
  }, SYS_SAMPLE_MS);
}

// The system hexes are built into the honeycomb by renderHome (folded into the
// 2-row band); here we just keep the live sampler running while they're shown.
function hydrateSystem(ctx) {
  const hive = document.getElementById('services-hive');
  if (!hive || !getSysmonPrefs().enabled || !hive.querySelector('.hex-system')) { stopSystemSampler(); return; }
  startSystemSampler(ctx);
}

function hexCell(svc, st, ctx) {
  const meta = serviceMeta(svc);
  const online = st && st.ok;
  const dotClass = online ? 'ok' : (st ? 'down' : '');
  const statsEl = h('div', { class: 'hex-stats', id: `stats-${svc.key}` });
  const cell = h('div', { class: 'hex-cell', title: svc.label, dataset: { statusKey: svc.key }, onclick: () => { location.hash = `#/${svc.key}`; } },
    h('div', { class: 'hex-border' }),
    h('div', { class: 'hex-face' },
      h('div', { class: 'hex-inner' },
        h('span', { class: `hex-dot ${dotClass}` }),
        svcIcon(meta.logo, meta.emoji || '', 34),
        h('div', { class: 'hex-name' }, svc.label),
        statsEl,
      ),
    ),
  );
  // Long-press (touch) / long-click (mouse) opens the same quick-actions sheet
  // as the bottom nav, deep-linking to a service tab.
  return attachLongPress(cell, () => openServiceQuickActions(svc));
}

// "29.0 Mbps" → 29.0 with a smaller "Mbps", so rates and sizes fit the tile
// (lib/statHex.js, shared with the service pages' stat hexagons).
function stat(value, label) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, ...statValueParts(value)), h('span', { class: 'stat-label' }, label));
}
function setStatValue(el, value) { if (el) mount(el, ...statValueParts(value)); }

// The hexagon is full width only in its middle half and narrows to its points,
// so a stats row there has less room. A row still wider than the hexagon at its
// height is scaled down a little (--fit) instead of being cut off by the sides.
function fitHexStats(row) {
  const face = row && row.isConnected ? row.closest('.hex-face') : null;
  if (!face) return;
  row.style.removeProperty('--fit');
  const f = face.getBoundingClientRect(); const r = row.getBoundingClientRect();
  if (!f.width || !r.width) return;
  const widthAt = (fromPoint) => f.width * Math.min(1, Math.max(0, fromPoint / (f.height / 4)));
  const room = Math.min(widthAt(r.top - f.top), widthAt(f.bottom - r.bottom)) - 8;
  if (room > 0 && r.width > room) row.style.setProperty('--fit', Math.max(0.8, room / r.width).toFixed(3));
}
// Re-fit a tile's row when anything in the tile changes (its stats arrive or
// update, a logo falls back to its emoji), and every row when the honeycomb
// changes size. Leaving the Overview also changes its size (to nothing), which
// stops both observers, as layoutHoneycomb does.
function fitHexStatsIn(hiveEl) {
  const dirty = new Set(); let frame = 0;
  const all = () => { for (const row of hiveEl.querySelectorAll('.hex-stats')) dirty.add(row); queue(null); };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(all) : null;
  const stop = () => { mo.disconnect(); if (ro) ro.disconnect(); else window.removeEventListener('resize', all); };
  const flush = () => { frame = 0; if (!hiveEl.isConnected) { stop(); return; } for (const row of dirty) fitHexStats(row); dirty.clear(); };
  const queue = (row) => { if (row) dirty.add(row); if (!frame) frame = requestAnimationFrame(flush); };
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const inner = el && el.closest('.hex-inner');
      if (inner) queue(inner.querySelector('.hex-stats'));
    }
  });
  mo.observe(hiveEl, { childList: true, subtree: true, characterData: true });
  if (ro) ro.observe(hiveEl); else window.addEventListener('resize', all);
  all();
}

// How many series, movies, artists or authors a service has, as
// { count, refresh }. The server counts them (GET /api/library-count/<key>),
// so the page never downloads a whole library (Radarr's can be several MB)
// for one number. The last count is kept on this device, shows at once, and
// is asked for again once it's 15 seconds old. Local-only mode has no server
// and counts the list itself.
const LIBRARY_COUNT_TTL = 15000;
async function libraryCount(ctx, svc, countList) {
  if (isLocalMode()) return { count: await countList(), refresh: null };
  const result = await persistentSWR(`acc:overview:v1:${overviewScope(ctx)}:library-count:${svc.key}`,
    () => ctx.api.getJson(`/api/library-count/${encodeURIComponent(svc.key)}`), {
      ttl: LIBRARY_COUNT_TTL,
      maxAge: 7 * 86400000,
      validate: (value) => !!value && Number.isFinite(value.count),
    });
  const refresh = result.refresh ? result.refresh.then((fresh) => fresh.count) : null;
  refresh?.catch(() => { /* the caller keeps the last count */ });
  return { count: result.data.count, refresh };
}

// A library app's hexagon: how many it has, and its queue. Each number shows
// as soon as it's known (the count is usually instant, from this device or
// the server's memory, while the queue asks the app), so a slow queue doesn't
// leave the count blank. A refresh keeps the numbers until new ones arrive.
// A count that fails rejects, and the tile says its stats are unavailable.
function pendingStat(label) {
  const node = stat('…', label);
  node.querySelector('.stat-value').classList.add('stat-pending');
  return node;
}
async function libraryTile(el, label, countP, queueP) {
  if (el.dataset.tile !== 'library' || el.querySelectorAll('.stat-value').length !== 2) {
    el.dataset.tile = 'library';
    mount(el, pendingStat(label), pendingStat('Queue'));
  }
  const [countEl, queueEl] = el.querySelectorAll('.stat-value');
  const show = (node, value) => { node.classList.remove('stat-pending'); setStatValue(node, value); };
  const queued = queueP.then((n) => show(queueEl, n));
  const lib = await countP;
  show(countEl, lib.count);
  lib.refresh?.then((n) => show(countEl, n)).catch(() => { /* keep the last count */ });
  await queued;
}

async function hydrateCardStats(svc, ctx) {
  const { api } = ctx;
  const el = document.getElementById(`stats-${svc.key}`);
  if (!el) return;
  try {
    if (svc.type === 'sonarr' || svc.type === 'radarr' || svc.type === 'whisparr') {
      const arr = api.arr(svc.key);
      const path = svc.type === 'radarr' ? 'movie' : 'series';
      await libraryTile(el, svc.type === 'radarr' ? 'Movies' : 'Series',
        // Local-only mode counts the library it shares (and persists) with
        // the Sonarr/Radarr views and Search.
        libraryCount(ctx, svc, async () => {
          const items = await cachedGet(`arr:${svc.key}:${path}`, libraryFetcher(api, svc.key, path), 300000);
          return Array.isArray(items) ? items.length : 0;
        }),
        arr.get('queue').then((queue) => ((queue && queue.records) ? queue.records.length : 0), () => 0));
    } else if (svc.type === 'lidarr' || svc.type === 'readarr' || svc.type === 'bindery') {
      const manager = createBookServiceClient(api, svc);
      await libraryTile(el, svc.type === 'lidarr' ? 'Artists' : 'Authors',
        libraryCount(ctx, svc, async () => { const items = await manager.library(); return Array.isArray(items) ? items.length : 0; }),
        manager.queue().then((queue) => (Array.isArray(queue) ? queue.length : 0), () => 0));
    } else if (svc.type === 'overseerr') {
      const cacheKey = `acc:overview:v1:${overviewScope(ctx)}:seerr-count:${svc.key}`;
      const renderCounts = (counts) => {
        if (!el.isConnected || !counts) return;
        mount(el, stat(counts.pending ?? 0, 'Pending'), stat(counts.total ?? 0, 'Requests'));
      };
      const result = await persistentSWR(cacheKey, () => api.seerr(svc.key).get('request/count'), {
        ttl: 2 * 60 * 1000,
        maxAge: 86400000,
        validate: (value) => !!value && typeof value === 'object',
      });
      renderCounts(result.data);
      result.refresh?.then(renderCounts).catch(() => { /* retain cached counts */ });
    } else if (svc.type === 'sabnzbd') {
      const data = await api.sab(svc.key, { mode: 'queue' });
      const q = data.queue || {};
      mount(el, stat((q.slots || []).length, 'In Queue'), stat(q.status === 'Paused' ? '' : (q.speed || '0'), 'Speed'));
    } else if (svc.type === 'tautulli') {
      const data = await api.tautulli(svc.key).get('get_activity');
      const bw = Number(data.total_bandwidth) || 0;
      const bwLabel = bw >= 1000 ? `${(bw / 1000).toFixed(1)} Mbps` : `${bw} kbps`;
      mount(el, stat(data.stream_count ?? (data.sessions || []).length, 'Streams'), stat(bwLabel, 'Bandwidth'));
    } else if (svc.type === 'bazarr') {
      const badges = await api.bazarr(svc.key).get('badges');
      const wanted = (badges.episodes || 0) + (badges.movies || 0);
      mount(el, stat(wanted, 'Wanted'), stat(badges.providers ?? 0, 'Throttled'));
    } else if (svc.type === 'qbittorrent') {
      const [info, torrents] = await Promise.all([
        api.qbit(svc.key).get('transfer/info').catch(() => ({})),
        api.qbit(svc.key).get('torrents/info').catch(() => []),
      ]);
      const active = (Array.isArray(torrents) ? torrents : []).filter((t) => (t.dlspeed || 0) > 0 || (t.upspeed || 0) > 0).length;
      const dl = Number(info.dl_info_speed) || 0;
      mount(el, stat(active, 'Active'), stat(dl > 0 ? `${fmtBytes(dl)}/s` : '0', 'Down'));
    } else if (svc.type === 'autobrr') {
      const stats = await autobrrClient(api, svc.key).stats();
      mount(el, stat(stats.push_approved_count ?? 0, 'Pushed'), stat(stats.push_error_count ?? 0, 'Errors'));
    } else if (svc.type === 'maintainerr') {
      const client = maintainerrClient(api, svc.key);
      const collections = (await client.collections()).filter((c) => c.isActive);
      const pages = await Promise.all(collections.filter((c) => c.deleteAfterDays != null).map((c) => client.media(c).then((r) => r.items).catch(() => [])));
      const soon = pages.flat().filter((i) => i.daysLeft != null && i.daysLeft <= 7).length;
      mount(el, stat(pages.flat().length, 'Scheduled'), stat(soon, 'This week'));
    } else if (svc.type === 'tdarr') {
      const client = tdarrClient(api, svc.key);
      const [stats, nodes] = await Promise.all([client.stats().catch(() => null), client.nodes()]);
      mount(el, stat(normalizeTdarrWorkers(nodes).length, 'Workers'), stat(stats ? fmtBytes(stats.spaceSaved) : '—', 'Saved'));
    } else if (svc.type === 'listenarr') {
      const s = await listenarrStats(api, svc);
      mount(el, stat(s.books, 'Books'), stat(s.queue, 'Queue'));
    } else if (svc.type === 'audiobookshelf') {
      const client = absClient(api, svc.key);
      const [libraries, sessions] = await Promise.all([client.libraries(), client.sessions().catch(() => null)]);
      mount(el, stat(sessions ? sessions.length : '—', 'Listening'), stat(libraries.length, 'Libraries'));
    } else if (['transmission', 'deluge', 'nzbget', 'flood'].includes(svc.type)) {
      const adapter = downloadClientFor(api, svc);
      const data = await adapter.load(svc.type === 'nzbget' ? 'queue' : 'active');
      const dl = Number(data.session?.dlSpeed) || 0;
      mount(el, stat(data.session?.activeCount || 0, 'Active'), stat(dl > 0 ? `${fmtBytes(dl)}/s` : '0', 'Down'));
    } else if (integrationStats[svc.type]) {
      const [a, b] = await integrationStats[svc.type](api, svc.key);
      mount(el, stat(a[0], a[1]), stat(b[0], b[1]));
    } else if (svc.type === 'jellyfin' || svc.type === 'emby') {
      const media = mediaServerFor(api, svc);
      const [sessions, libraries] = await Promise.all([media.sessions(), media.libraries()]);
      mount(el, stat(sessions.length, 'Streams'), stat(libraries.length, 'Libraries'));
    } else {
      clear(el);
    }
  } catch (err) {
    mount(el, h('span', { class: 'dim' }, 'Stats unavailable'));
  }
}

// ---- Activity toggles ----
function buildActivityToggles(ctx) {
  const { state } = ctx;
  const container = document.getElementById('activity-toggles');
  if (!container) return;
  const prefs = loadActivityPrefs();
  const available = ACTIVITY_DEFS.filter((d) => d.local || state.services.some((s) => s.type === d.type));

  const chips = available.map((def) => {
    const meta = SERVICE_META[def.type] || {};
    const chip = h('button', {
      class: `toggle-chip ${prefs[def.id] ? 'active' : ''}`,
      title: `Toggle ${def.label}`,
      onclick: () => {
        const p = loadActivityPrefs();
        p[def.id] = !p[def.id];
        saveActivityPrefs(p);
        chip.classList.toggle('active', p[def.id]);
        hydrateActivity(ctx);
      },
    }, svcIcon(meta.logo, meta.emoji || '•', 16), h('span', {}, def.label));
    return chip;
  });
  mount(container, ...chips);
}

// ---- Activity list ----
async function seerrDetail(ctx, key, mediaType, tmdbId) {
  if (!tmdbId) return null;
  const cacheKey = `acc:overview:v1:${overviewScope(ctx)}:seerr-detail:${key}:${mediaType}:${tmdbId}`;
  const result = await persistentSWR(cacheKey,
    () => ctx.api.seerr(key).get(`${mediaType === 'tv' ? 'tv' : 'movie'}/${tmdbId}`), {
      ttl: 24 * 60 * 60 * 1000,
      maxAge: 30 * 86400000,
      validate: (value) => !!value && typeof value === 'object',
    });
  result.refresh?.catch(() => { /* keep cached title/poster details */ });
  return result.data;
}

async function hydrateActivity(ctx, silent = false) {
  const { state } = ctx;
  const panel = document.getElementById('activity-panel');
  if (!panel) return;
  if (!silent) mount(panel, h('div', { class: 'dim' }, 'Loading activity…'));

  const prefs = loadActivityPrefs();
  const groups = [];
  for (const def of ACTIVITY_DEFS) {
    if (!prefs[def.id]) continue;
    if (def.local) { groups.push({ id: def.id, p: Promise.resolve(failedRows(ctx)) }); continue; }
    // Include every configured instance of the type (supports multiple
    // Sonarr/Radarr instances, e.g. a separate Anime instance).
    const svcs = state.services.filter((s) => s.type === def.type && s.configured !== false);
    for (const svc of svcs) groups.push({ id: def.id, p: fetchSource(def, svc, ctx) });
  }

  if (!groups.length) {
    return mount(panel, h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, ''), 'No activity sources selected', 'Use the toggles above to choose what appears here'));
  }

  const results = await Promise.all(groups.map((g) => g.p));
  // Pending approvals jump to the top when present (so you don't have to scroll
  // to find them); everything else keeps its configured order.
  const approvals = [];
  const other = [];
  groups.forEach((g, i) => { const r = results[i] || []; (g.id === 'seerr-approval' ? approvals : other).push(...r); });
  const rows = [...approvals, ...other];
  if (!rows.length) {
    mount(panel, h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, ''), 'Nothing to show right now'));
  } else {
    mount(panel, h('div', { class: 'list' }, ...rows));
  }
}

async function fetchSource(def, svc, ctx) {
  const { api } = ctx;
  const rows = [];
  try {
    if (def.id === 'streams') {
      const data = await api.tautulli(svc.key).get('get_activity');
      for (const s of (data.sessions || [])) {
        const state = s.state || 'playing';
        const thumb = s.grandparent_thumb || s.thumb;
        const url = thumb ? `/api/proxy/${svc.key}/api/v2?${new URLSearchParams({ cmd: 'pms_image_proxy', img: thumb, width: '80', height: '80', fallback: 'poster' }).toString()}` : null;
        rows.push(activityRow({ posterUrl: url, title: s.full_title || s.title,
          sub: `Tautulli · ${state} · ${showcaseName(s.friendly_name || s.user || 'unknown')} · ${s.player || ''}`, progress: Number(s.progress_percent) || 0,
          nav: { key: svc.key, tab: 'streams' } }));
      }
    } else if (def.id === 'sab') {
      const data = await api.sab(svc.key, { mode: 'queue' });
      for (const s of ((data.queue || {}).slots || [])) {
        rows.push(activityRow({ icon: '⬇', title: s.filename, sub: `Downloads · ${s.status} · ${s.percentage}% · ${s.sizeleft} left`, progress: Number(s.percentage),
          nav: { key: svc.key, tab: 'queue' } }));
      }
    } else if (def.id === 'qbittorrent') {
      const meta = SERVICE_META.qbittorrent || {};
      const torrents = await api.qbit(svc.key).get('torrents/info').catch(() => []);
      for (const t of (Array.isArray(torrents) ? torrents : []).filter((x) => (x.progress || 0) < 1).slice(0, 20)) {
        rows.push(activityRow({ icon: svcIcon(meta.logo, meta.emoji || '⬇', 22), title: t.name,
          sub: `${svc.label} · ${t.state} · ${fmtBytes((t.size || 0) - (t.amount_left || 0))} / ${fmtBytes(t.size || 0)}`,
          progress: (t.progress || 0) * 100, nav: { key: svc.key, tab: 'downloading' } }));
      }
    } else if (def.id === 'sonarr' || def.id === 'radarr') {
      const queue = await api.arr(svc.key).get('queue');
      const meta = SERVICE_META[def.type] || {};
      for (const r of (queue.records || [])) {
        const prog = r.size ? ((r.size - (r.sizeleft || 0)) / r.size) * 100 : 0;
        rows.push(activityRow({ icon: svcIcon(meta.logo, meta.emoji || '', 22), title: r.title, sub: `${svc.label} · ${r.status} · ${fmtBytes(r.sizeleft || 0)} left`, progress: prog,
          nav: { key: svc.key, tab: 'queue' } }));
      }
    } else if (def.id === 'bazarr') {
      const meta = SERVICE_META.bazarr || {};
      const [epResp, mvResp] = await Promise.all([
        api.bazarr(svc.key).get('episodes/wanted').catch(() => ({ data: [] })),
        api.bazarr(svc.key).get('movies/wanted').catch(() => ({ data: [] })),
      ]);
      const langNames = (list) => (list || []).map((l) => l.name || l.code2).join(', ');
      for (const e of ((epResp && epResp.data) || [])) {
        rows.push(activityRow({ icon: svcIcon(meta.logo, meta.emoji || '', 22), title: `${e.seriesTitle}${e.episode_number ? ` · ${e.episode_number}` : ''}`,
          sub: `${svc.label} · Missing ${langNames(e.missing_subtitles)}`, progress: 0, nav: { key: svc.key, tab: 'wanted' } }));
      }
      for (const m of ((mvResp && mvResp.data) || [])) {
        rows.push(activityRow({ icon: svcIcon(meta.logo, meta.emoji || '', 22), title: `${m.title}${m.year ? ` (${m.year})` : ''}`,
          sub: `${svc.label} · Missing ${langNames(m.missing_subtitles)}`, progress: 0, nav: { key: svc.key, tab: 'wanted' } }));
      }
    } else if (def.id === 'seerr-approval' || def.id === 'seerr-requests') {
      const q = def.id === 'seerr-approval' ? 'request?filter=pending&take=10' : 'request?take=10&sort=added';
      const data = await api.seerr(svc.key).get(q);
      for (const r of (data.results || [])) {
        const media = r.media || {};
        const mt = r.type || media.mediaType;
        const isTv = mt === 'tv';
        const detail = await seerrDetail(ctx, svc.key, mt, media.tmdbId);
        const title = (detail && (detail.title || detail.name)) || `#${media.tmdbId || '?'}`;
        const posterUrl = detail && detail.posterPath ? `https://image.tmdb.org/t/p/w154${detail.posterPath}` : null;
        const label = def.id === 'seerr-approval' ? 'Needs approval' : (REQ_STATUS[r.status] || 'Requested');
        const actions = def.id === 'seerr-approval' ? approvalActions(ctx, svc.key, r.id) : null;
        rows.push(activityRow({ posterUrl, icon: isTv ? '' : '', title, sub: `Seerr · ${label} · by ${showcaseName(r.requestedBy?.displayName || r.requestedBy?.username || 'unknown')}`, progress: 0, actions,
          nav: { key: svc.key, tab: def.id === 'seerr-approval' ? 'pending' : 'all' } }));
      }
    }
  } catch { /* ignore per-source errors */ }
  return rows;
}

function approvalActions(ctx, key, id) {
  const doAct = async (action, ev) => {
    ev.stopPropagation();
    try { await ctx.api.seerr(key).post(`request/${id}/${action}`); toast(`Request ${action}d`, 'success'); hydrateActivity(ctx); }
    catch (e) { toast(e.message, 'error'); }
  };
  return actionGroup([
    { label: '\u2713', title: 'Approve', variant: 'primary', primary: true, onClick: (e) => doAct('approve', e) },
    { label: '\u00d7', title: 'Decline', variant: 'danger', onClick: (e) => doAct('decline', e) },
  ], { sheetTitle: 'Request' });
}
function failedRows(ctx) {
  const list = listFailed();
  return list.map((e) => {
    const retry = async (ev) => {
      ev.stopPropagation();
      const btn = ev.currentTarget; btn.disabled = true; btn.textContent = '…';
      try {
        await ctx.api.seerr(e.svcKey).post('request', e.payload);
        toast(`Requested ${e.title}`, 'success');
        removeFailed(e.id);
        hydrateActivity(ctx, true);
      } catch (err) { btn.disabled = false; btn.textContent = 'Retry'; toast(`Retry failed: ${err.message}`, 'error'); }
    };
    const dismiss = (ev) => { ev.stopPropagation(); removeFailed(e.id); hydrateActivity(ctx, true); };
    const actions = h('div', { class: 'row-actions' },
      h('button', { class: 'btn sm primary', onclick: retry }, 'Retry'),
      h('button', { class: 'btn sm', onclick: dismiss }, 'Dismiss'),
    );
    const when = e.at ? new Date(e.at).toLocaleString() : '';
    return activityRow({ icon: '', title: e.title || 'Request', sub: `Seerr · Failed · ${e.error || 'error'}${when ? ' · ' + when : ''}`, progress: 0, actions,
      nav: { key: e.svcKey, tab: 'all' } });
  });
}

function activityPoster(url, fallbackIcon) {
  if (url) {
    return h('img', {
      src: url, loading: 'lazy',
      style: { width: '40px', height: '40px', borderRadius: '8px', objectFit: 'cover' },
      onerror: function () { this.replaceWith(document.createTextNode(fallbackIcon)); },
    });
  }
  return fallbackIcon;
}

// Navigate to a service page, optionally pre-selecting one of its tabs.
// tabs() reads the active tab from localStorage key `tabs-<svcKey>` on render.
function goTo(svcKey, tab) {
  if (tab) localStorage.setItem(`tabs-${svcKey}`, tab);
  location.hash = `#/${svcKey}`;
}

function activityRow(opts) {
  const { posterUrl = null, icon = '', title, sub, progress = 0, actions = null, nav = null } = opts;
  const onClick = nav ? () => goTo(nav.key, nav.tab) : undefined;
  const iconEl = posterUrl ? activityPoster(posterUrl, typeof icon === 'string' ? icon : '') : icon;
  return h('div', { class: `row${nav ? ' clickable' : ''}`, onclick: onClick },
    h('div', { class: 'poster', style: { width: '40px', height: '40px', fontSize: '20px' } }, iconEl),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, title),
      h('div', { class: 'row-sub' }, sub),
      progress > 0 ? h('div', { class: 'progress' }, h('span', { style: { width: pct(progress) } })) : null,
    ),
    actions || null,
  );
}

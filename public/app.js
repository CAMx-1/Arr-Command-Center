import { api } from './lib/api.js';
import { h, mount, clear, toast, svcIcon, confirmModal, openModal, closeModal, spinner, empty, poster, fmtBytes, copyable, registerOverlay, closeOverlay, unregisterOverlay, overlayOpen } from './lib/ui.js';
import { haptic, installHapticFeedback } from './lib/haptics.js';
import { reliableActivation } from './lib/tapActivation.js';
// Local (direct) mode: installs a fetch shim that services /api/* on-device
// when enabled. Imported first so it wraps fetch before any request is made.
import './lib/localBackend.js';
import { orderServices, isHidden, pinnedServices, CALENDAR_PIN } from './lib/servicePrefs.js';

// Calendar glyph shared by the bottom bar and the all-services sheet.
export const calendarIcon = () => h('span', { class: 'cal-nav-ic', html: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><circle cx="8" cy="14" r="1" fill="currentColor"/><circle cx="12" cy="14" r="1" fill="currentColor"/><circle cx="16" cy="14" r="1" fill="currentColor"/></svg>' });
const CALENDAR_ENTRY = { key: 'calendar', pin: CALENDAR_PIN, label: 'Calendar', isCalendar: true };
// Compass glyph for Discover (sidebar and the all-services sheet).
const discoverIcon = (size = 30) => h('span', { class: 'cal-nav-ic discover-ic', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3z"/></svg>` });
import { splitHive, flyoutLayout } from './lib/hiveLayout.js';
import { hiveSignature, statusDotClass } from './lib/hiveState.js';
import { cachedGet, configurePersistence, indexedDbBackend, revalidating, clearPersistedCache } from './lib/cache.js';
import { libraryFetcher } from './lib/arrLibrary.js';
// The Overview is the usual first screen, so it loads with the app. Every
// other screen loads when it's first opened, or in the background once the
// first screen is up (see VIEW_MODULES and prefetchViews).
import { renderHome, refreshHome } from './views/home.js';
import { fetchNotifications, getLastSeen, markSeen, notifKind } from './lib/notifications.js';
import * as push from './lib/push.js';
import { initAppearance, applyTheme, applyAccent } from './lib/theme.js';
import { initDensity, applyDensity } from './lib/density.js';
import { isLocalMode } from './lib/connections.js';
import { startPrefSync, describeNames } from './lib/prefSync.js';
import { initUpdateBanner } from './lib/updateBanner.js';
import { dismissNativeKeyboard, finishNativeLaunch, installNativeKeyboardHandling, onNativeAppStateChange, isNativeApp } from './lib/nativeApp.js';
import { installDeepLinks, refreshQuickActions } from './lib/deepLinks.js';
import { installClientDiagnostics, recordClientEvent } from './lib/clientDiagnostics.js';
import { hydrateCredentialVault } from './lib/credentialVault.js';
import { openCommandPalette } from './lib/commandPalette.js';
import { quickAddControls, seerrResolver } from './lib/quickAdd.js';
import { installShowcase } from './lib/showcase.js';
import { preferredInstance, getPreferredInstanceKey, notInLibrary } from './lib/addDefaults.js';
import { setDashboardScope } from './lib/dashboardPrefs.js';
import { mergeState, classifyNavigation, targetScrollFor, createScrollStore } from './lib/scrollHistory.js';
import { parseHash, buildHash, patchParams } from './lib/urlState.js';
import { visibleInterval } from './lib/visibility.js';

// Each service type's screen: the module under views/ and its render
// function, loaded when the screen is first opened (see showView).
export const SERVICE_META = {
  sonarr: { logo: '/icons/sonarr.svg', emoji: '', renderer: { view: 'sonarr', name: 'renderSonarr' } },
  radarr: { logo: '/icons/radarr.svg', emoji: '', renderer: { view: 'radarr', name: 'renderRadarr' } },
  lidarr: { logo: '/icons/lidarr.svg', emoji: '🎵', renderer: { view: 'musicbooks', name: 'renderLidarr' } },
  readarr: { logo: '/icons/readarr.svg', emoji: '📚', renderer: { view: 'readarr', name: 'renderReadarr' } },
  bindery: { logo: '/icons/bindery.svg', emoji: '📚', renderer: { view: 'musicbooks', name: 'renderBindery' } },
  listenarr: { logo: '/icons/listenarr.svg', emoji: '🎧', renderer: { view: 'listenarr', name: 'renderListenarr' } },
  overseerr: { logo: '/icons/overseerr.svg', emoji: '', renderer: { view: 'overseerr', name: 'renderOverseerr' } },
  sabnzbd: { logo: '/icons/sabnzbd.svg', emoji: '⬇', renderer: { view: 'sabnzbd', name: 'renderSabnzbd' } },
  tautulli: { logo: '/icons/tautulli.svg', emoji: '', renderer: { view: 'tautulli', name: 'renderTautulli' } },
  prowlarr: { logo: '/icons/prowlarr.png', emoji: '', renderer: { view: 'prowlarr', name: 'renderProwlarr' } },
  bazarr: { logo: '/icons/bazarr.svg', emoji: '', renderer: { view: 'bazarr', name: 'renderBazarr' } },
  qbittorrent: { logo: '/icons/qbittorrent.svg', emoji: '⬇', renderer: { view: 'qbittorrent', name: 'renderQbittorrent' } },
  transmission: { logo: '/icons/transmission.svg', emoji: '🧲', renderer: { view: 'downloadClient', name: 'renderDownloadClient' } },
  deluge: { logo: '/icons/deluge.svg', emoji: '🧲', renderer: { view: 'downloadClient', name: 'renderDownloadClient' } },
  nzbget: { logo: '/icons/nzbget.svg', emoji: '⬇', renderer: { view: 'downloadClient', name: 'renderDownloadClient' } },
  flood: { logo: '/icons/flood.svg', emoji: '🌊', renderer: { view: 'downloadClient', name: 'renderDownloadClient' } },
  autobrr: { logo: '/icons/autobrr.svg', emoji: '📡', renderer: { view: 'extraServices', name: 'renderAutobrr' } },
  maintainerr: { logo: '/icons/maintainerr.svg', emoji: '🧹', renderer: { view: 'extraServices', name: 'renderMaintainerr' } },
  tdarr: { logo: '/icons/tdarr.svg', emoji: '🎞', renderer: { view: 'extraServices', name: 'renderTdarr' } },
  audiobookshelf: { logo: '/icons/audiobookshelf.svg', emoji: '🎧', renderer: { view: 'extraServices', name: 'renderAudiobookshelf' } },
  indexer: { logo: '/icons/indexer.svg', emoji: '🔍', renderer: { view: 'indexer', name: 'renderIndexer' } },
  plex: { logo: '/icons/plex.svg', emoji: '▶', renderer: { view: 'plex', name: 'renderPlex' } },
  jellyfin: { logo: '/icons/jellyfin.svg', emoji: '▶', renderer: { view: 'mediaServer', name: 'renderMediaServer' } },
  emby: { logo: '/icons/emby.svg', emoji: '▶', renderer: { view: 'mediaServer', name: 'renderMediaServer' } },
  portainer: { logo: '/icons/portainer.svg', emoji: '🐳', renderer: { view: 'integrations', name: 'renderPortainer' } },
  glances: { logo: '/icons/glances.svg', emoji: '📈', renderer: { view: 'integrations', name: 'renderGlances' } },
  pihole: { logo: '/icons/pihole.svg', emoji: '🛡', renderer: { view: 'integrations', name: 'renderPihole' } },
  adguard: { logo: '/icons/adguard.svg', emoji: '🛡', renderer: { view: 'integrations', name: 'renderAdguard' } },
  syncthing: { logo: '/icons/syncthing.svg', emoji: '🔄', renderer: { view: 'integrations', name: 'renderSyncthing' } },
  navidrome: { logo: '/icons/navidrome.svg', emoji: '🎶', renderer: { view: 'integrations', name: 'renderNavidrome' } },
  pulsarr: { logo: '/icons/pulsarr.svg', emoji: '📝', renderer: { view: 'integrations', name: 'renderPulsarr' } },
  unpackerr: { logo: '/icons/unpackerr.svg', emoji: '📦', renderer: { view: 'unpackSpeed', name: 'renderUnpackerr' } },
  speedtest: { logo: '/icons/speedtest.svg', emoji: '⏱', renderer: { view: 'unpackSpeed', name: 'renderSpeedtest' } },
  truenas: { logo: '/icons/truenas.svg', emoji: '🗄', renderer: { view: 'integrations', name: 'renderTruenas' } },
  unraid: { logo: '/icons/unraid.svg', emoji: '🗄', renderer: { view: 'integrations', name: 'renderUnraid' } },
  // Whisparr v2 speaks the Sonarr v3 API, so it uses the Sonarr screens.
  whisparr: { logo: '/icons/whisparr.svg', emoji: '', renderer: { view: 'sonarr', name: 'renderSonarr' } },
};

// Icons shipped for apps that reuse another type's API (config "icon": "<name>").
const ICON_OVERRIDES = { chaptarr: '/icons/chaptarr.svg' };

// Screens that load on demand. A cold start then fetches the Overview's code
// (about 30% of the app's) instead of every screen's, and the rest follows
// in the background (prefetchViews).
const VIEW_MODULES = {
  sonarr: () => import('./views/sonarr.js'),
  radarr: () => import('./views/radarr.js'),
  musicbooks: () => import('./views/musicbooks.js'),
  readarr: () => import('./views/readarr.js'),
  listenarr: () => import('./views/listenarr.js'),
  overseerr: () => import('./views/overseerr.js'),
  sabnzbd: () => import('./views/sabnzbd.js'),
  tautulli: () => import('./views/tautulli.js'),
  prowlarr: () => import('./views/prowlarr.js'),
  bazarr: () => import('./views/bazarr.js'),
  qbittorrent: () => import('./views/qbittorrent.js'),
  downloadClient: () => import('./views/downloadClient.js'),
  extraServices: () => import('./views/extraServices.js'),
  indexer: () => import('./views/indexer.js'),
  plex: () => import('./views/plex.js'),
  mediaServer: () => import('./views/mediaServer.js'),
  integrations: () => import('./views/integrations.js'),
  unpackSpeed: () => import('./views/unpackSpeed.js'),
  embed: () => import('./views/embed.js'),
  settings: () => import('./views/settings.js'),
  calendar: () => import('./views/calendar.js'),
  cleanup: () => import('./views/cleanup.js'),
  discover: () => import('./views/discover.js'),
  detail: () => import('./views/detail.js'),
};
const loadedViews = new Map(); // view -> module, once loaded

function loadView(view) {
  const load = VIEW_MODULES[view];
  if (!load) return Promise.reject(new Error(`Unknown screen: ${view}`));
  return load().then((mod) => { loadedViews.set(view, mod); return mod; });
}

// Open a dialog that lives in a lazily loaded screen module.
function withView(view, fn) {
  return loadView(view).then(fn, (err) => {
    recordClientEvent('warn', 'Screen failed to load', `${view}: ${err?.message || err}`);
    toast('That didn’t load. Check the connection, or reload the app.', 'error');
  });
}

// Load the other screens' code in the background once the first screen is
// up, so they open at once later: only screens this server uses, bottom-bar
// shortcuts first, one at a time when the page is idle, starting a few
// seconds in so the first screen's own requests go first. Skipped when the
// browser asks to save data (they then load when opened).
function prefetchViews() {
  if (navigator.connection && navigator.connection.saveData) return;
  const views = [];
  const add = (view) => { if (view && VIEW_MODULES[view] && !views.includes(view)) views.push(view); };
  const viewOf = (svc) => (svc.embed && svc.embedUrl ? 'embed' : SERVICE_META[svc.type]?.renderer?.view);
  for (const key of pinnedServices()) {
    if (key === CALENDAR_PIN) add('calendar');
    else { const svc = state.services.find((s) => s.key === key); if (svc) add(viewOf(svc)); }
  }
  for (const svc of orderServices(state.services).filter((s) => !isHidden(s.key))) add(viewOf(svc));
  ['settings', 'calendar', 'detail', 'cleanup'].forEach(add);
  if (!isLocalMode()) add('discover');
  const idle = (fn) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 300));
  const next = () => {
    const view = views.shift();
    if (!view) return;
    if (loadedViews.has(view)) { next(); return; }
    idle(() => loadView(view).catch(() => { /* loads again when opened */ }).finally(() => setTimeout(next, 100)));
  };
  setTimeout(next, 3000);
}

// The type's metadata, with the service's own icon when it sets one.
export function serviceMeta(svc) {
  const meta = (svc && SERVICE_META[svc.type]) || {};
  const logo = svc && ICON_OVERRIDES[svc.icon];
  return logo ? { ...meta, logo, emoji: '' } : meta;
}

const state = {
  config: null,
  status: {},
  services: [],
};

let homeCtx = null;
let notifOpen = false;
// Sidebar overflow: when nav cells exceed HIVE_CAP, extra hexes move into a
// collapsible flyout that extends right of the rail. `hiveExpanded` persists the
// open/closed state across rebuilds (status polls, route changes).
let hiveExpanded = false;
const HIVE_CAP = 10;
let notifications = [];
let errorLog = [];

// Signature of the last full hive build. A status poll compares against this to
// decide whether it can repaint dots in place (see refreshStatus).
let _lastHiveSig = null;

// ----- History-aware scroll restoration (see lib/scrollHistory.js) -----
// Each history entry is tagged with a monotonic `navId`; we remember the last
// scroll offset per navId so Back/Forward can restore it, new route entries
// start at the top, and reload/pull-to-refresh preserve the current position.
let _navSeq = 0;
let _currentNavId = null;
let _pendingIntent = null; // 'preserve' | 'new' set by reload/refresh/deep-link call sites
let _navGen = 0;           // bumped each navigation so stale async restores cancel
let _viewSeq = 0;          // bumped each navigation so a slow-loading screen can't replace a newer one
let _restoreRO = null;     // active ResizeObserver during a restore
let _restoreTimers = [];   // pending restore timers (bounded, always cleared)
const _scrollStore = createScrollStore();

// ----- Connection banner + health probe (offline / reconnecting) -----
let _probeActive = false;
let _probeTimer = 0;
let _probeDelay = 0;
let _bootBlocked = false; // initial config load failed; reload shell after probe recovery

// Mobile: the topbar action row scrolls sideways; fade its right edge while
// more buttons are hidden so the overflow is discoverable.
function updateActionsOverflow() {
  const el = els.actions;
  if (!el) return;
  requestAnimationFrame(() => {
    el.classList.toggle('more-right', el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  });
}

const els = {
  hive: document.getElementById('hive'),
  hiveBg: document.getElementById('hive-bg'),
  view: document.getElementById('view'),
  title: document.getElementById('page-title'),
  actions: document.getElementById('topbar-actions'),
  sidebar: document.getElementById('sidebar'),
  notifBtn: document.getElementById('notif-btn'),
  notifBadge: document.getElementById('notif-badge'),
  notifPanel: document.getElementById('notif-panel'),
  searchBtn: document.getElementById('search-btn'),
};
els.actions?.addEventListener('scroll', updateActionsOverflow, { passive: true });
window.addEventListener('resize', updateActionsOverflow, { passive: true });

// ---------- Routing ----------
function currentRoute() { return parseHash(location.hash).route; }
function currentParams() { return parseHash(location.hash).params; }

function replaceRouteParams(route, params, patch) {
  const next = patchParams(params, patch);
  try { history.replaceState(history.state, '', buildHash(route, next)); } catch { location.hash = buildHash(route, next); }
  return next;
}

async function navigate() {
  const seq = ++_viewSeq; // a newer navigation supersedes a screen still loading
  const route = currentRoute();
  const routeParams = currentParams();
  try { localStorage.setItem('acc:last-route', buildHash(route, routeParams).replace(/^#\//, '')); } catch { /* ignore */ }

  // ---- History-aware scroll: remember where we're leaving, decide where to land ----
  const currentY = window.scrollY || document.documentElement.scrollTop || 0;
  if (_currentNavId != null) _scrollStore.save(_currentNavId, currentY);
  const intent = _pendingIntent; _pendingIntent = null;
  const st = (history.state && typeof history.state === 'object') ? history.state : {};
  const kind = classifyNavigation({ pendingIntent: intent, navId: st.navId, knownIds: _scrollStore.keys });
  if (kind === 'new') {
    _navSeq += 1; _currentNavId = _navSeq;
    try { history.replaceState(mergeState(history.state, { navId: _currentNavId }), ''); } catch { /* ignore */ }
  } else if (kind === 'restore') {
    _currentNavId = st.navId;
  } // 'preserve' keeps the current navId
  const targetY = targetScrollFor({ kind, currentY, savedY: _scrollStore.get(_currentNavId) });

  buildHive();
  updateTopbarTools(route);
  els.actions && clear(els.actions);
  delete els.view.dataset.viewMode;
  closeSidebarMobile();
  closeAllServices();

  // Restart the view entrance animation.
  els.view.dataset.route = route;
  els.view.classList.remove('view-enter');
  void els.view.offsetWidth;
  els.view.classList.add('view-enter');
  scheduleScrollRestore(kind, targetY);

  const ctx = {
    api,
    state,
    route,
    params: routeParams,
    setTitle: (t) => { els.title.textContent = t; },
    setActions: (...nodes) => { mount(els.actions, ...nodes); updateActionsOverflow(); },
    setParams: (patch, { reload = false } = {}) => {
      ctx.params = replaceRouteParams(route, ctx.params, patch);
      if (reload) { _pendingIntent = 'preserve'; return navigate(); }
      return ctx.params;
    },
    go: (nextRoute, params = {}) => { location.hash = buildHash(nextRoute, params); },
    reload: () => { _pendingIntent = 'preserve'; return navigate(); },
  };

  if (route === 'home') {
    els.title.textContent = 'Overview';
    homeCtx = ctx;
    return renderHome(els.view, ctx);
  }
  homeCtx = null;

  if (route === 'settings') {
    els.title.textContent = 'Settings';
    return showView(seq, ctx, 'settings', 'renderSettings');
  }

  if (route === 'cleanup') {
    els.title.textContent = 'Cleanup';
    return showView(seq, ctx, 'cleanup', 'renderCleanup');
  }

  if (route === 'calendar') {
    els.title.textContent = 'Calendar';
    return showView(seq, ctx, 'calendar', 'renderCalendar');
  }

  if (route === 'discover') {
    els.title.textContent = 'Discover';
    return showView(seq, ctx, 'discover', 'renderDiscover');
  }

  const svc = state.services.find((s) => s.key === route);
  if (!svc) {
    els.title.textContent = 'Not found';
    return mount(els.view, h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, ''), 'Unknown or disabled service'));
  }
  els.title.textContent = svc.label;
  ctx.service = svc;
  // Embed mode: render the real app in an iframe instead of the custom panel.
  if (svc.embed && svc.embedUrl) {
    return showView(seq, ctx, 'embed', 'renderEmbed');
  }
  const meta = SERVICE_META[svc.type];
  if (!meta || !meta.renderer) {
    return mount(els.view, h('div', { class: 'empty' }, 'No panel for this service type'));
  }
  return showView(seq, ctx, meta.renderer.view, meta.renderer.name);
}

// Render a screen whose code loads on demand. The first time it shows a
// spinner while the code arrives; if another navigation starts meanwhile,
// that one wins and this render is dropped.
async function showView(seq, ctx, view, name) {
  let mod = loadedViews.get(view);
  if (!mod) {
    mount(els.view, spinner());
    try { mod = await loadView(view); } catch (err) {
      if (seq !== _viewSeq) return;
      recordClientEvent('warn', 'Screen failed to load', `${view}: ${err?.message || err}`);
      mount(els.view, h('div', { class: 'empty' },
        h('div', { class: 'empty-icon' }, '⚠'),
        'This screen didn’t load',
        h('div', { class: 'dim' }, 'The connection dropped, or Arr Command Center was just updated.'),
        h('button', { class: 'btn primary', style: { marginTop: '12px' }, onclick: () => location.reload() }, 'Reload')));
      return;
    }
    if (seq !== _viewSeq) return;
  }
  return mod[name](els.view, ctx);
}

// Cancel any in-flight scroll restoration (observer + timers) so we never leak
// them across navigations.
function cancelScrollRestore() {
  if (_restoreRO) { try { _restoreRO.disconnect(); } catch { /* ignore */ } _restoreRO = null; }
  _restoreTimers.forEach((t) => clearTimeout(t));
  _restoreTimers = [];
}

// Bring the view to `targetY` after a navigation. New/top targets snap
// immediately; a remembered offset is re-applied as async content grows the
// page (ResizeObserver, with a bounded timer fallback) until it can be reached
// or a short budget elapses. Guarded by a generation token so a newer
// navigation supersedes an older restore.
function scheduleScrollRestore(kind, targetY) {
  const gen = ++_navGen;
  cancelScrollRestore();
  if (kind === 'new' || !targetY || targetY <= 0) {
    window.scrollTo(0, 0); // start at the top (mobile: avoids landing mid-scroll)
    requestAnimationFrame(() => { if (gen === _navGen) window.scrollTo(0, 0); });
    return;
  }
  const apply = () => { if (gen === _navGen) window.scrollTo(0, targetY); };
  const canReach = () => (document.documentElement.scrollHeight - window.innerHeight) >= targetY - 1;
  apply();
  requestAnimationFrame(apply);
  if (typeof ResizeObserver !== 'undefined') {
    let settled = 0;
    _restoreRO = new ResizeObserver(() => {
      if (gen !== _navGen) { cancelScrollRestore(); return; }
      requestAnimationFrame(() => {
        if (gen !== _navGen) return;
        apply();
        if (canReach() && ++settled >= 2) cancelScrollRestore();
      });
    });
    try { _restoreRO.observe(els.view); } catch { /* ignore */ }
  } else {
    let tries = 0;
    const tick = () => {
      if (gen !== _navGen) return;
      apply();
      if (canReach() || ++tries > 12) return;
      _restoreTimers.push(setTimeout(tick, 60));
    };
    _restoreTimers.push(setTimeout(tick, 60));
  }
  // Hard stop: never keep an observer/timer alive beyond the settle budget.
  _restoreTimers.push(setTimeout(cancelScrollRestore, 1500));
}

// ---------- Sidebar honeycomb ("hive") ----------
function hiveImg(src) { return h('img', { class: 'hive-logo', src, alt: '' }); }

function buildHive() {
  const route = currentRoute();
  const isMobile = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 720px)').matches;
  const cells = [];
  cells.push({ kind: 'home', active: route === 'home', title: 'Home', icon: hiveImg('/icons/home-icon.png'), onClick: () => { location.hash = '#/home'; } });
  if (!isLocalMode()) cells.push({ kind: 'discover', active: route === 'discover', title: 'Discover', icon: discoverIcon(), onClick: () => { location.hash = '#/discover'; } });
  // Nav order: default puts Seerr (overseerr) right below Home; the saved order
  // (from Settings) overrides it. On desktop, hidden services become an empty
  // slot in place; on mobile they (and the empty "add" slots) are omitted.
  const base = [...state.services].sort((a, b) => (a.type === 'overseerr' ? 0 : 1) - (b.type === 'overseerr' ? 0 : 1));
  const navServices = orderServices(base);
  for (const svc of navServices) {
    if (isHidden(svc.key)) {
      if (!isMobile) cells.push({ kind: 'placeholder', title: `${svc.label} is hidden — show it in Settings`, glyph: '+', onClick: () => toast(`${svc.label} is hidden. Enable it in Settings → Services.`, 'info', 2800) });
      continue;
    }
    const meta = serviceMeta(svc);
    const st = state.status[svc.key];
    cells.push({
      kind: 'service', active: route === svc.key, title: svc.label,
      key: svc.key,
      dot: st ? (st.ok ? 'ok' : 'down') : '',
      icon: svcIcon(meta.logo, meta.emoji || '', 34),
      onClick: () => { location.hash = `#/${svc.key}`; },
    });
  }
  cells.push({ kind: 'settings', active: route === 'settings', title: 'Settings', icon: hiveImg('/icons/command-center.svg'), onClick: () => { location.hash = '#/settings'; } });
  if (state.config.auth && (state.config.auth.accounts || state.config.auth.plexEnabled)) {
    cells.push({ kind: 'logout', title: 'Log out', glyph: '⏻', onClick: () => confirmModal({
      title: 'Sign out', message: 'Are you sure you want to sign out?', confirmLabel: 'Sign out', danger: true,
      onConfirm: async () => { try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ } await clearPersistedCache(); location.href = '/login.html'; },
    }) });
  }

  // Flat-top hexagons stacked in a centered column. When there are more than
  // HIVE_CAP cells, keep the rail short (Settings/Log out pinned to the bottom)
  // and move the overflow into a collapsible flyout that extends out to the
  // right — so the nav never needs a scrollbar.
  const W = 100, H = 88, step = 88, oy = 10;
  const mkCell = (c) => h('button', {
    class: `hive-cell hive-${c.kind} ${c.active ? 'active' : ''}`, title: c.title,
    dataset: c.key ? { svcKey: c.key } : null,
    onclick: (e) => {
      haptic();
      if (c.kind === 'more') { e.stopPropagation(); hiveExpanded = !hiveExpanded; buildHive(); return; }
      closeSidebarMobile(); hiveExpanded = false; c.onClick();
    },
  },
    c.dot !== undefined ? h('span', { class: `hive-dot ${c.dot || ''}` }) : null,
    h('span', { class: 'hive-icon' }, c.icon || h('span', { class: 'hive-glyph' }, c.glyph)),
  );

  const bottomCount = (state.config.auth && (state.config.auth.accounts || state.config.auth.plexEnabled)) ? 2 : 1; // Settings [+ Log out]
  const split = isMobile ? { overflow: false } : splitHive(cells.length, { cap: HIVE_CAP, bottomCount });

  let railCells = cells;
  let flyCells = [];
  if (split.overflow) {
    const bottom = cells.slice(cells.length - bottomCount);
    const rest = cells.slice(0, cells.length - bottomCount);
    const railMid = rest.slice(0, split.railMidCount);
    flyCells = rest.slice(split.railMidCount);
    const moreCell = {
      kind: 'more', active: hiveExpanded,
      title: hiveExpanded ? 'Collapse' : `Show ${flyCells.length} more`,
      glyph: hiveExpanded ? '‹' : `+${flyCells.length}`,
      onClick: () => {},
    };
    railCells = [...railMid, moreCell, ...bottom];
  } else {
    hiveExpanded = false;
  }

  let maxBottom = 0;
  const nodes = railCells.map((c, i) => {
    const el = mkCell(c);
    const y = oy + i * step;
    maxBottom = y + H;
    el.style.left = `calc(50% - ${W / 2}px)`;
    el.style.top = `${y}px`;
    return el;
  });
  mount(els.hive, ...nodes);
  if (state.config.mock) {
    els.hive.appendChild(h('div', { class: 'hive-demo', style: { top: `${maxBottom + 6}px` } }, 'DEMO'));
    maxBottom += 30;
  }
  els.hive.style.height = `${maxBottom + oy}px`;

  // ----- Overflow flyout -----
  const oldFly = document.getElementById('hive-flyout');
  if (oldFly) oldFly.remove();
  if (split.overflow && flyCells.length) {
    const layout = flyoutLayout(flyCells.length, { W, H, oy, cols: flyCells.length > 4 ? 2 : 1 });
    const flyInner = h('div', { class: 'hive-flyout-inner', style: { width: `${layout.width}px`, height: `${layout.height}px` } },
      ...flyCells.map((c, i) => { const el = mkCell(c); const p = layout.positions[i]; el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; return el; }),
    );
    const fly = h('div', { id: 'hive-flyout', class: 'hive-flyout', style: { width: `${layout.width}px` } }, flyInner);
    document.getElementById('app').appendChild(fly);
    // Anchor to the right of the sidebar, vertically near the More toggle.
    const moreBtn = els.hive.querySelectorAll('.hive-cell')[split.moreIndex];
    const sb = els.sidebar.getBoundingClientRect();
    const r = moreBtn ? moreBtn.getBoundingClientRect() : sb;
    fly.style.left = `${Math.round(sb.right + 8)}px`;
    const desiredTop = (moreBtn ? r.top : sb.top) - oy;
    const maxTop = Math.max(8, window.innerHeight - layout.height - 8);
    fly.style.top = `${Math.round(Math.min(Math.max(8, desiredTop), maxTop))}px`;
    if (hiveExpanded) requestAnimationFrame(() => fly.classList.add('open'));
  }

  // Rebuild the background now that the nav buttons exist, so it aligns to them.
  buildHiveBackground();
  buildBottomNav();
  // Remember what this build reflects so a status-only poll can skip the rebuild.
  _lastHiveSig = currentHiveSignature();
}

// The current layout-affecting signature (route/services/order/hidden/pinned/
// mobile/expansion/auth/demo/cap). Mirrors the ordering used by buildHive and
// buildBottomNav so the gate matches what actually gets rendered.
function isMobileHive() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 720px)').matches;
}
function currentHiveSignature() {
  const base = [...state.services].sort((a, b) => (a.type === 'overseerr' ? 0 : 1) - (b.type === 'overseerr' ? 0 : 1));
  const ordered = orderServices(base).map((s) => ({ key: s.key, type: s.type, hidden: isHidden(s.key) }));
  return hiveSignature({
    route: currentRoute(),
    services: ordered,
    pinned: pinnedServices(),
    isMobile: isMobileHive(),
    hiveExpanded,
    plexEnabled: !!(state.config && state.config.auth && (state.config.auth.accounts || state.config.auth.plexEnabled)),
    mock: !!(state.config && state.config.mock),
    cap: HIVE_CAP,
  });
}

// Settings arrived from the account (another browser changed them, or this
// browser just started syncing): apply the look now and redraw the page.
let firstRenderDone = false;
function onPrefsApplied(names, first) {
  if (names.includes('theme')) applyTheme();
  if (names.includes('accent')) applyAccent();
  if (names.includes('acc:density')) applyDensity();
  if (firstRenderDone && names.some((n) => !['theme', 'accent', 'acc:density'].includes(n))) { _pendingIntent = 'preserve'; navigate(); }
  if (first) toast(`Using the settings saved to your account: ${describeNames(names)}.`, 'info', 6000);
}

// Repaint just the connection dots on every rendered hive node (sidebar rail,
// overflow flyout, bottom-nav hexes, all-services sheet) without rebuilding any
// layout. Only touches dots that already exist, so appearance is unchanged for
// nodes that intentionally render no dot.
function updateStatusDots() {
  const nodes = document.querySelectorAll('[data-svc-key]');
  nodes.forEach((node) => {
    const dot = node.querySelector('.hive-dot');
    if (!dot) return;
    const cls = statusDotClass(state.status[node.dataset.svcKey]);
    dot.className = `hive-dot ${cls}`.trim();
  });
  // Overview service hexes (rendered before status may have arrived).
  document.querySelectorAll('.hex-cell[data-status-key] .hex-dot').forEach((dot) => {
    const key = dot.closest('.hex-cell').dataset.statusKey;
    dot.className = `hex-dot ${statusDotClass(state.status[key])}`.trim();
  });
}

// Last known service status, so the first render shows real dots instead of
// waiting on /api/status (which waits on the slowest service).
const LAST_STATUS_KEY = 'acc:last-status';
function readLastStatus() {
  try { const v = JSON.parse(localStorage.getItem(LAST_STATUS_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; }
}
function saveLastStatus(st) { try { localStorage.setItem(LAST_STATUS_KEY, JSON.stringify(st)); } catch { /* full/blocked */ } }

// ---------- Mobile hex bottom navigation ----------

// User-pinned quick-picks for the bottom bar (max 4). Falls back to nav order.

// Service-specific quick destinations for the bottom-bar long-press menu. Each
// entry is [tabId, label] where tabId matches the `tabs()` id used by that
// service view (persisted under `tabs-<svcKey>`), so navigating deep-links
// straight to that tab. Types without a tabbed view (e.g. indexer) just get the
// "Open" entry added below.
const QUICK_ACTIONS = {
  sonarr: [['series', 'Library'], ['calendar', 'Calendar'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History']],
  radarr: [['movies', 'Library'], ['calendar', 'Calendar'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History']],
  lidarr: [['library', 'Library'], ['calendar', 'Calendar'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History']],
  readarr: [['library', 'Library'], ['calendar', 'Calendar'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History']],
  bindery: [['library', 'Library'], ['calendar', 'Calendar'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History']],
  listenarr: [['library', 'Library'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History'], ['add', 'Add audiobook']],
  sabnzbd: [['queue', 'Queue'], ['history', 'History']],
  tautulli: [['streams', 'Active streams'], ['history', 'History'], ['stats', 'Statistics'], ['graphs', 'Graphs'], ['transcodes', 'Transcodes'], ['recap', 'Year in review']],
  qbittorrent: [['downloading', 'Downloading'], ['completed', 'Completed'], ['seeding', 'Seeding clean-up']],
  transmission: [['active', 'Downloading'], ['completed', 'Completed']],
  deluge: [['active', 'Downloading'], ['completed', 'Completed']],
  nzbget: [['queue', 'Queue'], ['history', 'History']],
  flood: [['active', 'Downloading'], ['completed', 'Completed']],
  autobrr: [['releases', 'Releases'], ['filters', 'Filters'], ['irc', 'IRC']],
  maintainerr: [['leaving', 'Leaving soon'], ['collections', 'Collections']],
  tdarr: [['workers', 'Workers'], ['queue', 'Queue'], ['errors', 'Errors']],
  audiobookshelf: [['listening', 'Listening'], ['recent', 'Recently added'], ['libraries', 'Libraries']],
  overseerr: [['pending', 'Pending'], ['all', 'All requests'], ['issues', 'Issues'], ['recent', 'Recently added'], ['discover', 'Discover']],
  bazarr: [['series', 'Series'], ['movies', 'Movies'], ['wanted', 'Wanted'], ['history', 'History'], ['blacklist', 'Blacklist'], ['providers', 'Providers'], ['system', 'System']],
  prowlarr: [['indexers', 'Indexers'], ['health', 'Health'], ['search', 'Search'], ['history', 'History']],
  plex: [['watchlist', 'Watchlist'], ['duplicates', 'Duplicates'], ['matches', 'Wrong matches'], ['missing', 'Missing from Plex'], ['server', 'Server'], ['users', 'Users'], ['friends', 'Friends & sharing'], ['sessions', 'Now playing']],
  jellyfin: [['libraries', 'Libraries'], ['latest', 'Recently added'], ['sessions', 'Now playing'], ['users', 'Users'], ['matches', 'Wrong matches'], ['transcodes', 'Transcodes']],
  emby: [['libraries', 'Libraries'], ['latest', 'Recently added'], ['sessions', 'Now playing'], ['users', 'Users'], ['matches', 'Wrong matches'], ['transcodes', 'Transcodes']],
  portainer: [['containers', 'Containers'], ['environments', 'Environments']],
  glances: [['overview', 'Overview'], ['sensors', 'Temperatures'], ['containers', 'Containers']],
  syncthing: [['folders', 'Folders'], ['devices', 'Devices']],
  pulsarr: [['approvals', 'Approvals'], ['recent', 'Recent requests']],
  unpackerr: [['queue', 'Queue'], ['history', 'History']],
  truenas: [['pools', 'Pools'], ['disks', 'Disks'], ['apps', 'Apps'], ['alerts', 'Alerts']],
  unraid: [['array', 'Array'], ['docker', 'Docker'], ['vms', 'VMs']],
  whisparr: [['series', 'Library'], ['calendar', 'Calendar'], ['wanted', 'Wanted'], ['queue', 'Queue'], ['history', 'History']],
};

// Attach a press-and-hold gesture: fires `onLongPress` after ~550ms if the
// pointer hasn't moved, cancels on movement/lift/scroll, suppresses the click
// that follows, and blocks the context menu. Normal taps/clicks are unaffected.
// Uses Pointer Events so mouse ("long click") and touch (long-press) share one
// code path with no touch/mouse double-firing.
export function attachLongPress(el, onLongPress, { ms = 550, moveTol = 10 } = {}) {
  let timer = 0; let sx = 0; let sy = 0; let fired = false; let active = false; let guardArmed = false;
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = 0; } };
  const cancel = () => { active = false; clearTimer(); };
  const release = () => {
    // Arm the document-wide click guard only on the lift that ends a fired
    // long-press, so the synthesized click can't hit the overlay it opened.
    if (fired && !guardArmed) { guardArmed = true; swallowNextClick(); setTimeout(() => { guardArmed = false; fired = false; }, 750); }
    cancel();
  };
  el.addEventListener('pointerdown', (e) => {
    // Primary pointer only; ignore right/middle mouse buttons.
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) { cancel(); return; }
    sx = e.clientX; sy = e.clientY; fired = false; active = true;
    clearTimer();
    timer = setTimeout(() => { if (!active) return; fired = true; haptic(20); try { onLongPress(); } catch { /* ignore */ } }, ms);
  });
  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    if (Math.abs(e.clientX - sx) > moveTol || Math.abs(e.clientY - sy) > moveTol) cancel();
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); });
  // Capture-phase so we can swallow the post-long-press click before the
  // element's own onclick (bubble phase) navigates. `fired` persists from the
  // timer through pointerup until this consumes it.
  el.addEventListener('click', (e) => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
  // The long-press usually opens an overlay under the finger. On iOS the lift
  // then synthesizes a click at that point, which would activate whatever
  // control the new overlay put there. Cancelling touchend suppresses that
  // compatibility click; the document-level guard catches any that still slip
  // through (e.g. mouse long-click) for a short window.
  el.addEventListener('touchend', (e) => { if (fired && e.cancelable) e.preventDefault(); }, { passive: false });
  return el;
}

// Swallow the next click anywhere in the document (capture phase) within `ms`.
// A compatibility click from the lift always arrives before any new press, so
// the guard disarms on the next pointerdown. Otherwise, on iOS (where the
// cancelled touchend means no compatibility click ever comes), it would eat the
// user's first deliberate tap in the sheet the long-press just opened.
function swallowNextClick(ms = 700) {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); done(); };
  const done = () => {
    document.removeEventListener('click', stop, true);
    document.removeEventListener('pointerdown', done, true);
    clearTimeout(t);
  };
  const t = setTimeout(done, ms);
  document.addEventListener('click', stop, true);
  document.addEventListener('pointerdown', done, true);
}

// Accessible action sheet (modal) of a service's quick destinations. Selecting
// one stores the target tab then navigates/re-renders so it deep-links even if
// we're already on that service (mirrors openInArr). Uses the overlay
// controller (via openModal) so Back/history stays consistent with Search.
export function openServiceQuickActions(svc) {
  const go = (tab) => {
    if (tab) { try { localStorage.setItem(`tabs-${svc.key}`, tab); } catch { /* ignore */ } }
    navigateFromOverlay(`#/${svc.key}`);
  };
  const dests = QUICK_ACTIONS[svc.type] || [];
  const body = h('div', { class: 'qa-list' },
    ...dests.map(([tab, label]) => h('button', { class: 'qa-item', onclick: () => go(tab) }, h('span', { class: 'qa-label' }, label))),
    h('button', { class: 'qa-item qa-open', onclick: () => go(null) }, h('span', { class: 'qa-label' }, `Open ${svc.label}`)),
  );
  openModal({ title: svc.label, body });
}

// A raised center Home hex with two quick-pick service hexes on each side;
// swipe up (or tap the grip) opens a sheet with every service.
function buildBottomNav() {
  const el = document.getElementById('bottom-nav');
  if (!el) return;
  const route = currentRoute();
  const base = [...state.services].sort((a, b) => (a.type === 'overseerr' ? 0 : 1) - (b.type === 'overseerr' ? 0 : 1));
  const nav = orderServices(base).filter((s) => !isHidden(s.key));
  // Quick-picks: pinned first (in order), then fill from nav order up to 4.
  // The Calendar pseudo-entry can be pinned in place of a service.
  const pinned = pinnedServices().map((k) => (k === CALENDAR_PIN ? CALENDAR_ENTRY : nav.find((s) => s.key === k))).filter(Boolean);
  const quick = [...pinned];
  for (const s of nav) { if (quick.length >= 4) break; if (!quick.includes(s)) quick.push(s); }
  quick.length = Math.min(quick.length, 4);
  // Reflect the current route: if you're on a service that isn't a quick-pick,
  // surface it in the last slot so the bar always shows where you are.
  const curSvc = nav.find((s) => s.key === route);
  if (curSvc && !quick.includes(curSvc)) { if (quick.length < 4) quick.push(curSvc); else quick[3] = curSvc; }
  const svcHex = (svc) => {
    if (svc.isCalendar) {
      return h('button', { class: `bn-hex bn-calendar ${route === 'calendar' ? 'active' : ''}`, title: 'Calendar', 'aria-label': 'Calendar', onclick: () => { haptic(); location.hash = '#/calendar'; } },
        h('span', { class: 'hive-icon' }, calendarIcon()));
    }
    const meta = serviceMeta(svc);
    const st = state.status[svc.key];
    const btn = h('button', { class: `bn-hex ${route === svc.key ? 'active' : ''}`, title: `${svc.label} · press and hold for shortcuts`, 'aria-label': svc.label, 'aria-description': 'Press and hold for service shortcuts', dataset: { svcKey: svc.key }, onclick: () => { haptic(); location.hash = `#/${svc.key}`; } },
      st ? h('span', { class: `hive-dot ${st.ok ? 'ok' : 'down'}` }) : null,
      h('span', { class: 'hive-icon' }, svcIcon(meta.logo, meta.emoji || '', 24)),
    );
    return attachLongPress(btn, () => openServiceQuickActions(svc));
  };
  const home = h('button', { class: `bn-hex bn-home ${route === 'home' ? 'active' : ''}`, title: 'Home', 'aria-label': 'Home', onclick: () => { haptic(); location.hash = '#/home'; } },
    h('span', { class: 'hive-icon' }, hiveImg('/icons/home-icon.png')));
  const left = quick.slice(0, 2).map(svcHex);
  const right = quick.slice(2, 4).map(svcHex);
  while (left.length < 2) left.push(h('span', { class: 'bn-hex bn-empty' }));
  while (right.length < 2) right.push(h('span', { class: 'bn-hex bn-empty' }));
  // Keep the original compact flat-bottom cells and place their unchanged
  // lower edges directly on the physical screen bottom. No safe-area spacer or
  // added cell height remains below the icons.
  const nodes = [left[0], left[1], home, right[0], right[1]];
  const W = 68; const HOME_H = 74; const dx = W;
  const row = h('div', { class: 'bn-row', style: { width: `${5 * W}px`, height: `${HOME_H}px` } });
  nodes.forEach((n, i) => {
    n.style.left = `${i * dx}px`;
    n.style.bottom = '0';
    row.appendChild(n);
  });
  // Grip is "active" when you're on a route no hex represents (e.g. Settings).
  const gripActive = route === 'settings' || (route !== 'home' && !quick.some((s) => s.key === route));
  const grip = h('button', { class: `bn-grip ${gripActive ? 'active' : ''}`, title: 'All services', 'aria-label': 'All services', onclick: () => { haptic(); openAllServices(); } }, h('span', { class: 'bn-grip-bar' }));
  mount(el, grip, row);
  // Swipe up anywhere on the bar to reveal all services.
  let sy = 0; let sactive = false;
  el.ontouchstart = (e) => { if (e.touches.length !== 1) { sactive = false; return; } sy = e.touches[0].clientY; sactive = true; };
  el.ontouchend = (e) => { if (!sactive) return; sactive = false; if (e.changedTouches[0].clientY - sy < -40) { haptic(); openAllServices(); } };
}

function closeAllServices() {
  const sheet = document.getElementById('allsvc-sheet');
  const bd = document.getElementById('allsvc-backdrop');
  if (sheet) sheet.classList.remove('show');
  if (bd) bd.classList.remove('show');
  unlockScroll();
}

// UI-initiated dismiss (backdrop tap / swipe-down): route through the overlay
// controller so the pushed history entry is consumed (keeps Back in sync).
function dismissAllServices() {
  if (overlayOpen('allsvc')) closeOverlay('allsvc'); else closeAllServices();
}
// Selecting a service: close the sheet (consuming its history state), then
// navigate on the next frame so the back-navigation settles first.
function selectAllService(go) {
  // Tear down the sheet WITHOUT history.back(): closeOverlay() pops history,
  // which races against (and cancels) the hash navigation we're about to do —
  // that race left Settings/service taps bouncing back to Overview. Instead we
  // tear down the DOM, drop the overlay from the registry (no history.back),
  // and navigate. The overlay's pushed history entry is harmlessly reused by
  // the hash change.
  if (overlayOpen('allsvc')) {
    closeAllServices();          // history-free DOM teardown
    unregisterOverlay('allsvc'); // forget it without triggering history.back()
  }
  go();
}

// Lock/unlock background scrolling while the all-services sheet is open. Uses
// the position:fixed technique because iOS Safari ignores `overflow:hidden` on
// body for touch scrolling. The sheet itself (position:fixed) still scrolls.
let _lockedScrollY = 0;
function lockScroll() {
  if (document.body.style.position === 'fixed') return; // already locked
  _lockedScrollY = window.scrollY || document.documentElement.scrollTop || 0;
  document.body.style.top = `-${_lockedScrollY}px`;
  document.body.style.position = 'fixed';
  document.body.style.left = '0';
  document.body.style.right = '0';
  document.body.style.width = '100%';
}
function unlockScroll() {
  if (document.body.style.position !== 'fixed') return; // not locked
  document.body.style.position = '';
  document.body.style.top = '';
  document.body.style.left = '';
  document.body.style.right = '';
  document.body.style.width = '';
  window.scrollTo(0, _lockedScrollY);
}

// Build (or rebuild) the all-services sheet contents. Favorites are managed in
// Settings → Services, where each service has a full-size accessible control.
function renderAllServicesGrid() {
  const sheet = document.getElementById('allsvc-sheet');
  if (!sheet) return;
  const route = currentRoute();
  const base = [...state.services].sort((a, b) => (a.type === 'overseerr' ? 0 : 1) - (b.type === 'overseerr' ? 0 : 1));
  const nav = orderServices(base).filter((s) => !isHidden(s.key));
  const item = (label, active, icon, onClick, dot, svc) => {
    const activation = reliableActivation(() => {
      // Complete the history-safe route change before crossing the native
      // haptics bridge, so WKWebView cannot reclassify the in-flight gesture.
      selectAllService(onClick);
      haptic();
    });
    return h('button', {
      class: 'allsvc-item',
      style: { touchAction: 'manipulation' },
      'aria-label': label,
      ...activation,
    },
      h('span', { class: 'allsvc-hexwrap' },
        h('span', { class: `bn-hex ${active ? 'active' : ''}`, dataset: svc ? { svcKey: svc.key } : null }, dot ? h('span', { class: `hive-dot ${dot}` }) : null, h('span', { class: 'hive-icon' }, icon)),
      ),
      h('span', { class: 'allsvc-label' }, label.length > 12 && label.includes(' (') ? label.replace(' (', '\n(') : label));
  };
  const items = [
    item('Home', route === 'home', hiveImg('/icons/home-icon.png'), () => { location.hash = '#/home'; }),
    // Search is a global tool (not a pinnable service). Selecting it closes the
    // all-services overlay (consuming its history entry + releasing the scroll
    // lock) before opening the shared Search modal.
    item('Search', false, h('span', { class: 'allsvc-search-ic', html: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' }), () => openSearch()),
    isLocalMode() ? null : item('Discover', route === 'discover', discoverIcon(26), () => { location.hash = '#/discover'; }),
    ...nav.map((svc) => { const meta = serviceMeta(svc); const st = state.status[svc.key]; return item(svc.label, route === svc.key, svcIcon(meta.logo, meta.emoji || '', 24), () => { location.hash = `#/${svc.key}`; }, st ? (st.ok ? 'ok' : 'down') : '', svc); }),
    item('Calendar', route === 'calendar', calendarIcon(), () => { location.hash = '#/calendar'; }),
    item('Cleanup', route === 'cleanup', h('span', { class: 'cal-nav-ic', html: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/></svg>' }), () => { location.hash = '#/cleanup'; }),
    item('Settings', route === 'settings', hiveImg('/icons/command-center.svg'), () => { location.hash = '#/settings'; }),
  ];
  mount(sheet,
    h('div', { class: 'allsvc-grip' }),
    h('div', { class: 'section-title', style: { marginTop: '2px' } }, 'All services'),
    h('div', { class: 'allsvc-hint' }, 'Tap to open · press and hold bottom icons for shortcuts · manage favorites in Settings'),
    h('div', { class: 'allsvc-grid' }, ...items));
}

function openAllServices() {
  const app = document.getElementById('app');
  let bd = document.getElementById('allsvc-backdrop');
  if (!bd) { bd = h('div', { id: 'allsvc-backdrop', class: 'allsvc-backdrop', onclick: dismissAllServices }); app.appendChild(bd); }
  let sheet = document.getElementById('allsvc-sheet');
  if (!sheet) { sheet = h('div', { id: 'allsvc-sheet', class: 'allsvc-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'All services' }); app.appendChild(sheet); }
  renderAllServicesGrid();
  // Swipe the sheet down (from its top) to dismiss.
  let sy = 0; let sd = false;
  sheet.ontouchstart = (e) => { if (sheet.scrollTop > 0) { sd = false; return; } sy = e.touches[0].clientY; sd = true; };
  sheet.ontouchend = (e) => { if (!sd) return; sd = false; if (e.changedTouches[0].clientY - sy > 60) dismissAllServices(); };
  requestAnimationFrame(() => { lockScroll(); bd.classList.add('show'); sheet.classList.add('show'); registerOverlay('allsvc', { container: sheet, close: closeAllServices }); });
}

// ---------- Pull to refresh (touch) ----------
function initHideNavOnKeyboard() {
  const nav = document.getElementById('bottom-nav');
  if (!nav) return;
  const isField = (el) => el && el.matches && el.matches('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable=""], [contenteditable="true"]');
  document.addEventListener('focusin', (e) => { if (isField(e.target)) nav.classList.add('kb-hidden'); });
  document.addEventListener('focusout', () => {
    // Defer so focus moving between fields doesn't flicker the bar.
    setTimeout(() => { if (!isField(document.activeElement)) nav.classList.remove('kb-hidden'); }, 60);
  });
}

function initPullToRefresh() {
  if (!('ontouchstart' in window)) return;
  const ind = h('div', { id: 'ptr', class: 'ptr' }, h('span', { class: 'ptr-spin' }));
  document.getElementById('app').appendChild(ind);
  let startY = 0; let pulling = false; let dist = 0;
  const TRIGGER = 72; const MAXPULL = 100;
  const atTop = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
  const bd = () => document.getElementById('allsvc-backdrop');
  const blocked = () => document.getElementById('modal-root').hasChildNodes()
    || (bd() && bd().classList.contains('show'))
    || els.sidebar.classList.contains('open');
  const reset = () => { ind.style.transform = 'translate(-50%, -64px)'; ind.style.opacity = '0'; ind.classList.remove('ready'); };
  window.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !atTop() || blocked()) { pulling = false; return; }
    startY = e.touches[0].clientY; dist = 0; pulling = true;
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (!pulling) return;
    dist = e.touches[0].clientY - startY;
    if (dist <= 0 || !atTop()) { pulling = false; reset(); return; }
    const y = Math.min(dist * 0.5, MAXPULL) - 64;
    ind.style.transform = `translate(-50%, ${y}px)`;
    ind.style.opacity = String(Math.min(1, dist / 90));
    ind.classList.toggle('ready', dist >= TRIGGER);
    if (dist > 6 && e.cancelable) e.preventDefault();
  }, { passive: false });
  const finish = async () => {
    if (!pulling) return; pulling = false;
    if (dist >= TRIGGER) {
      ind.classList.remove('ready'); ind.classList.add('spinning');
      ind.style.opacity = '1'; ind.style.transform = 'translate(-50%, 12px)';
      _pendingIntent = 'preserve'; // pull-to-refresh keeps your place
      try { await navigate(); } catch { /* ignore */ }
      ind.classList.remove('spinning');
    }
    reset();
  };
  window.addEventListener('touchend', finish, { passive: true });
  window.addEventListener('touchcancel', finish, { passive: true });
}

function setSidebar(open) {
  els.sidebar.classList.toggle('open', open);
  let bd = document.getElementById('sidebar-backdrop');
  if (open && !bd) {
    bd = document.createElement('div');
    bd.id = 'sidebar-backdrop';
    bd.className = 'sidebar-backdrop';
    bd.addEventListener('click', () => setSidebar(false));
    document.getElementById('app').appendChild(bd);
  }
  if (bd) requestAnimationFrame(() => bd.classList.toggle('show', open));
}
function closeSidebarMobile() { setSidebar(false); }

// The global search + notifications bell are available on every route (they
// aggregate across services, so they're useful regardless of the current page).
function toolsAllowed() { return true; }
function updateTopbarTools(route) {
  const show = toolsAllowed(route);
  if (els.searchBtn) els.searchBtn.style.display = show ? '' : 'none';
  const wrap = document.getElementById('notif-wrap');
  if (wrap) wrap.style.display = show ? '' : 'none';
  if (!show && notifOpen) toggleNotif(false);
}

// ---------- Notifications ----------
async function refreshNotifications() {
  try {
    notifications = await fetchNotifications({ api, state });
    updateNotifBadge();
    if (notifOpen) renderNotifPanel();
  } catch { /* ignore */ }
}

function updateNotifBadge() {
  const lastSeen = getLastSeen();
  const unread = notifications.filter((e) => e.at > lastSeen).length + errorLog.length;
  const b = els.notifBadge;
  if (!b) return;
  if (unread > 0) { b.textContent = unread > 99 ? '99+' : String(unread); b.classList.remove('hidden'); }
  else b.classList.add('hidden');
}

function dismissError(id) {
  errorLog = errorLog.filter((e) => e.id !== id);
  updateNotifBadge();
  if (notifOpen) renderNotifPanel();
}

function renderNotifPanel() {
  const panel = els.notifPanel;
  const errorRows = errorLog.map((e) => h('div', { class: 'notif-row' },
    h('span', { class: 'pill down' }, 'Issue'),
    h('div', { class: 'notif-main' },
      h('div', { class: 'notif-title' }, e.message),
      h('div', { class: 'notif-meta dim' }, relTime(e.at)),
    ),
    h('button', { class: 'btn sm', title: 'Dismiss', onclick: (ev) => { ev.stopPropagation(); dismissError(e.id); } }, '×'),
  ));
  const rows = notifications.map((e) => {
    const k = notifKind(e.kind);
    return h('button', { class: 'notif-row', onclick: () => { location.hash = `#/${e.svcKey}`; toggleNotif(false); } },
      h('span', { class: `pill ${k.cls}` }, k.label),
      h('div', { class: 'notif-main' },
        h('div', { class: 'notif-title' }, e.title),
        h('div', { class: 'notif-meta dim' }, `${e.label} · ${relTime(e.at)}`),
      ),
    );
  });
  mount(panel,
    h('div', { class: 'notif-head' },
      h('span', {}, 'Notifications'),
      errorLog.length ? h('button', { class: 'btn sm', style: { marginLeft: 'auto' }, onclick: () => { errorLog = []; updateNotifBadge(); renderNotifPanel(); } }, 'Clear issues') : null,
    ),
    (errorRows.length || rows.length)
      ? h('div', { class: 'notif-list' }, ...errorRows, ...rows)
      : h('div', { class: 'empty', style: { padding: '24px' } }, 'No recent events'),
  );
}

function relTime(ms) {
  const diff = Date.now() - ms;
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function toggleNotif(open) {
  notifOpen = open ?? !notifOpen;
  els.notifPanel.classList.toggle('hidden', !notifOpen);
  if (notifOpen) {
    positionNotifPanel(); renderNotifPanel(); markSeen(); updateNotifBadge();
    try { navigator.clearAppBadge?.(); } catch { /* unsupported */ }
  }
}

// On mobile the panel is fixed + centered (see CSS); anchor its top just below
// the topbar's real bottom edge, which varies as the topbar wraps. On desktop
// clear the inline top so the CSS-anchored (wrapper-relative) position applies.
function positionNotifPanel() {
  const panel = els.notifPanel;
  if (!panel) return;
  if (window.matchMedia('(max-width: 720px)').matches) {
    const tb = document.getElementById('topbar');
    const bottom = tb ? tb.getBoundingClientRect().bottom : 56;
    panel.style.top = `${Math.round(bottom + 8)}px`;
  } else {
    panel.style.top = '';
  }
}

// ---------- Global search ----------
async function loadLibraries() {
  // Collect per service, then flatten in configured service order, so result
  // order doesn't depend on which request finished first (a reshuffle between
  // renders would move rows under the user's finger).
  const arrs = state.services.filter((s) => (s.type === 'sonarr' || s.type === 'radarr') && s.configured);
  const perService = await Promise.all(arrs.map(async (svc) => {
    const out = [];
    try {
      const path = svc.type === 'sonarr' ? 'series' : 'movie';
      const items = await cachedGet(`arr:${svc.key}:${path}`, libraryFetcher(api, svc.key, path), 300000);
      for (const it of (items || [])) {
        out.push({
          svc, title: it.title, year: it.year, tmdbId: it.tmdbId, tvdbId: it.tvdbId,
          mediaType: svc.type === 'sonarr' ? 'tv' : 'movie',
          poster: (it.images || []).find((i) => i.coverType === 'poster'),
          path: it.path,
          hasFile: it.hasFile,
          sizeOnDisk: it.sizeOnDisk ?? (it.statistics && it.statistics.sizeOnDisk),
          file: it.movieFile ? {
            name: it.movieFile.relativePath,
            size: it.movieFile.size,
            quality: it.movieFile.quality && it.movieFile.quality.quality && it.movieFile.quality.quality.name,
          } : null,
          stats: it.statistics ? { episodeFileCount: it.statistics.episodeFileCount, episodeCount: it.statistics.episodeCount } : null,
        });
      }
    } catch { /* ignore */ }
    return out;
  }));
  return perService.flat();
}

function openShortcutsHelp() {
  const row = (k, d) => h('div', { class: 'setting-row' },
    h('span', {}, d),
    h('span', { class: 'right' }, h('kbd', {}, k)),
  );
  openModal({
    title: 'Keyboard shortcuts',
    body: h('div', {},
      row('?', 'Show this help'),
      row('/', 'Search your libraries'),
      row('⌘/Ctrl K', 'Open command palette'),
      row('r', 'Refresh connection status'),
      row('1 – 9', 'Jump to a nav item (1 = Home)'),
      row('Esc', 'Close dialogs'),
    ),
  });
}

export const SEARCH_FILTERS = ['all', 'movie', 'tv'];

function openSearch(options = {}) {
  // Search always opens on All unless a valid filter is asked for (deep links).
  const query = typeof options.query === 'string' ? options.query : '';
  const type = SEARCH_FILTERS.includes(options.type) ? options.type : 'all';
  const input = h('input', { class: 'input', type: 'search', name: 'query', enterkeyhint: 'search', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Search libraries & discover new titles…' });
  const results = h('div', { class: 'list search-results', 'aria-live': 'polite' });
  let typeFilter = 'all';
  let searchTimer = 0;
  let searchRun = 0;
  let keyboardDismissal = null;
  const seg = (t, label) => h('button', { class: `view-seg ${typeFilter === t ? 'active' : ''}`, type: 'button', dataset: { t }, onclick: () => setType(t) }, label);
  const filterBar = h('div', { class: 'view-toggle search-filters' }, seg('all', 'All'), seg('movie', 'Movies'), seg('tv', 'TV'));
  const tf = (mt) => typeFilter === 'all' || typeFilter === mt;
  const dismissKeyboard = () => {
    if (!keyboardDismissal) {
      keyboardDismissal = dismissNativeKeyboard(input).finally(() => { keyboardDismissal = null; });
    }
    return keyboardDismissal;
  };
  const runSearch = async () => {
    const runId = ++searchRun;
    const q = input.value.trim();
    if (!q) { clear(results); return; }
    mount(results, spinner());
    const ql = q.toLowerCase();
    const lib = await loadLibraries();
    if (runId !== searchRun) return;
    const libMatches = lib.filter((x) => x.title.toLowerCase().includes(ql) && tf(x.mediaType)).slice(0, 40);
    const ownedTmdb = new Set(lib.map((x) => x.tmdbId).filter(Boolean));
    let discover = [];
    let arrDiscover = [];
    const seerrSvc = state.services.find((s) => s.type === 'overseerr' && s.configured);
    if (seerrSvc) {
      try {
        const data = await api.seerr(seerrSvc.key).get(`search?query=${encodeURIComponent(q)}`);
        if (runId !== searchRun) return;
        discover = (data.results || []).filter((x) => x.mediaType !== 'person' && tf(x.mediaType) && !ownedTmdb.has(x.id)).slice(0, 20);
      } catch { /* ignore */ }
    } else {
      // No Seerr: discover through Sonarr/Radarr's own lookup instead.
      const lookups = ['movie', 'tv'].filter(tf).map(async (mt) => {
        const svc = preferredInstance(state.services, mt, getPreferredInstanceKey(mt));
        if (!svc) return [];
        try {
          const list = await api.arr(svc.key).get(`${mt === 'tv' ? 'series' : 'movie'}/lookup?term=${encodeURIComponent(q)}`);
          return notInLibrary(list, mt, lib).slice(0, 10).map((item) => ({ item, mediaType: mt }));
        } catch { return []; }
      });
      arrDiscover = (await Promise.all(lookups)).flat();
    }
    if (runId !== searchRun) return;
    if (!libMatches.length && !discover.length && !arrDiscover.length) return mount(results, empty('', 'No matches', 'Try a different title'));
    const nodes = [];
    if (libMatches.length) { nodes.push(h('div', { class: 'section-title' }, 'In your library')); nodes.push(...libMatches.map(searchRow)); }
    if (discover.length) { nodes.push(h('div', { class: 'section-title', style: { marginTop: '14px' } }, 'Discover')); nodes.push(...discover.map((r) => discoverSearchRow(r, seerrSvc))); }
    if (arrDiscover.length) { nodes.push(h('div', { class: 'section-title', style: { marginTop: '14px' } }, 'Add new')); nodes.push(...arrDiscover.map(arrDiscoverRow)); }
    mount(results, ...nodes);
  };
  const scheduleSearch = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTimer = 0; runSearch(); }, 300);
  };
  function setType(t) {
    typeFilter = t;
    for (const b of filterBar.children) b.classList.toggle('active', b.dataset.t === t);
    scheduleSearch();
  }
  const submitButton = h('button', {
    class: 'btn primary search-submit',
    type: 'submit',
    'aria-label': 'Submit search',
    onclick: () => { void dismissKeyboard(); },
  }, 'Search');
  const form = h('form', {
    class: 'search-form',
    role: 'search',
    onsubmit: async (e) => {
      e.preventDefault();
      clearTimeout(searchTimer);
      searchTimer = 0;
      await dismissKeyboard();
      runSearch();
    },
  }, input, submitButton);
  input.addEventListener('input', scheduleSearch);
  results.addEventListener('touchmove', dismissKeyboard, { passive: true });
  results.addEventListener('scroll', dismissKeyboard, { passive: true });
  openModal({
    title: 'Search',
    body: h('div', { class: 'search-shell' }, form, filterBar, results),
    wide: true,
    overlayClass: 'search-modal-overlay',
  });
  if (query || type !== 'all') {
    input.value = query;
    if (type !== 'all') setType(type); else if (query) runSearch();
  }
  setTimeout(() => input.focus(), 50);
}

function discoverSearchRow(r, seerrSvc) {
  const isTv = r.mediaType === 'tv';
  const title = r.title || r.name || 'Untitled';
  const date = r.releaseDate || r.firstAirDate || '';
  const year = date ? ` (${new Date(date).getFullYear()})` : '';
  const url = r.posterPath ? `https://image.tmdb.org/t/p/w154${r.posterPath}` : null;
  const openMeta = () => withView('detail', (m) => m.openDetailModal({ api, state }, { mediaType: r.mediaType, tmdbId: r.id, fallback: { title, overview: r.overview, posterUrl: url } }));
  const st = r.mediaInfo && r.mediaInfo.status;
  const stLabel = { 2: 'Requested', 3: 'Processing', 4: 'Partially available', 5: 'Available' }[st];
  const canRequest = seerrSvc && (!st || st === 1 || (isTv && st === 4));
  const requestBtn = h('button', { class: 'btn sm primary', onclick: async (e) => {
    if (isTv) {
      // Let the user pick which seasons to download instead of forcing all.
      return withView('overseerr', (m) => m.openSeasonModal(api.seerr(seerrSvc.key), { service: { key: seerrSvc.key } }, r, title));
    }
    // Movies: offer install location + quality profile (same as the Overseerr view).
    return withView('overseerr', (m) => m.openMovieRequestModal(api.seerr(seerrSvc.key), { service: { key: seerrSvc.key } }, r, title));
  } }, isTv ? (st === 4 ? '+ Seasons' : '+ Select seasons') : '+ Request');
  // One-tap Add straight to Sonarr/Radarr for titles nobody has requested yet;
  // the Seerr request flow stays available from the ⋯ options panel.
  const qa = (!st || st === 1)
    ? quickAddControls({
      services: state.services, mediaType: r.mediaType, title, resolveItem: seerrResolver(seerrSvc, r),
      extraActions: canRequest ? [h('button', { class: 'btn sm', type: 'button', onclick: () => requestBtn.click() }, 'Request via Seerr…')] : [],
    })
    : null;
  const actions = qa && qa.available ? qa.actions : (canRequest ? [requestBtn] : []);
  const row = h('div', { class: 'row' },
    h('div', { style: { cursor: 'pointer', flexShrink: '0' }, title: 'View details', onclick: openMeta }, poster(url, '')),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { cursor: 'pointer' }, onclick: openMeta }, title, h('span', { class: 'dim' }, year)),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        h('span', { class: 'pill muted' }, isTv ? 'TV' : 'Movie'),
        stLabel ? h('span', { class: `pill ${st >= 5 ? 'ok' : st >= 3 ? 'info' : 'warn'}` }, stLabel) : h('span', { class: 'pill info' }, 'Not in library'),
      ),
    ),
    h('div', { class: 'row-actions' }, ...actions),
  );
  return qa && qa.available ? h('div', { class: 'quick-add-item' }, row, qa.panel) : row;
}

// "Add new" result from Sonarr/Radarr lookup (used when Seerr isn't set up).
function arrDiscoverRow({ item, mediaType }) {
  const isTv = mediaType === 'tv';
  const img = (item.images || []).find((i) => i.coverType === 'poster');
  const qa = quickAddControls({ services: state.services, mediaType, title: item.title, resolveItem: async () => item });
  const row = h('div', { class: 'row' },
    poster(img && (img.remoteUrl || img.url), ''),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, item.title, h('span', { class: 'dim' }, item.year ? ` (${item.year})` : '')),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        h('span', { class: 'pill muted' }, isTv ? 'TV' : 'Movie'),
        h('span', { class: 'pill info' }, 'Not in library'),
        item.network || item.studio ? h('span', { class: 'dim' }, item.network || item.studio) : null,
      ),
    ),
    h('div', { class: 'row-actions' }, ...qa.actions),
  );
  return h('div', { class: 'quick-add-item' }, row, qa.panel);
}

// Leave an open dialog by navigating somewhere else, without racing history.
// Closing an overlay normally calls history.back() to drop its history entry;
// that pop is async, and on a real phone it can land *after* we've changed the
// hash, silently undoing the navigation (Search → Open landed back on Home).
// Instead: tear the dialog down without touching history, then *replace* its
// entry with the destination and render it. One entry, no pending pop, and
// Back still returns to the page the dialog was opened from.
function navigateFromOverlay(hash) {
  _pendingIntent = 'new';
  if (overlayOpen('modal')) {
    unregisterOverlay('modal'); // DOM teardown + focus restore, no history.back()
    try { history.replaceState(null, '', hash); } catch { location.hash = hash; return; }
    navigate(); // replaceState fires no hashchange
    return;
  }
  closeModal();
  // Same hash (e.g. re-opening the current view) fires no hashchange.
  if (location.hash === hash) navigate(); else location.hash = hash;
}

// Open a library title in its Sonarr/Radarr app, filtered to it. The filter
// travels in the URL (#/<svc>?q=<title>) rather than in memory, so it's the
// single source of truth for the Library tab: it replaces any stale q/status/
// sort from a previous visit, survives view-mode switches and refreshes, and
// can't leak into a later visit. The Library tab is pinned explicitly so a
// remembered Queue/History tab (or a ?tab= already in the URL) can't win.
export function openInArr(m) {
  // Music and book apps: the release's own calendar, or (Readarr-type apps)
  // the library filtered to the author.
  if (m.svc.type === 'lidarr' || m.svc.type === 'bindery') {
    try { localStorage.setItem(`tabs-${m.svc.key}`, 'calendar'); } catch { /* ignore */ }
    return navigateFromOverlay(buildHash(m.svc.key, {}));
  }
  if (m.svc.type === 'readarr') {
    try { localStorage.setItem(`tabs-${m.svc.key}`, 'library'); } catch { /* ignore */ }
    return navigateFromOverlay(buildHash(m.svc.key, m.title ? { q: m.title } : {}));
  }
  const libTab = m.svc.type === 'sonarr' ? 'series' : 'movies';
  try { localStorage.setItem(`tabs-${m.svc.key}`, libTab); } catch { /* ignore */ }
  navigateFromOverlay(buildHash(m.svc.key, { q: m.title }));
}

function searchRow(m) {
  const url = m.poster && (m.poster.remoteUrl || m.poster.url);
  const openMeta = () => { if (m.tmdbId) withView('detail', (d) => d.openDetailModal({ api, state }, { mediaType: m.mediaType, tmdbId: m.tmdbId, fallback: { title: m.title, year: m.year, posterUrl: url } })); };
  const posterWrap = h('div', { style: { cursor: 'pointer', flexShrink: '0' }, title: 'View details', onclick: openMeta }, poster(url, ''));
  return h('div', { class: 'row' },
    posterWrap,
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { cursor: 'pointer' }, title: 'View details', onclick: openMeta }, m.title, h('span', { class: 'dim' }, m.year ? ` (${m.year})` : '')),
      h('div', { class: 'meta-line', style: { marginTop: '4px' } },
        h('span', { class: 'pill muted' }, m.svc.label),
        m.hasFile ? h('span', { class: 'pill ok' }, 'Downloaded') : (m.hasFile === false ? h('span', { class: 'pill warn' }, 'Missing') : null),
        m.sizeOnDisk ? h('span', {}, fmtBytes(m.sizeOnDisk)) : null,
      ),
    ),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn sm', onclick: () => openArrInfo(m), title: 'Storage & file info' }, 'Info'),
      h('button', { class: 'btn sm primary', title: `Open in ${m.svc.label} and filter to this title`, onclick: () => openInArr(m) }, 'Open'),
    ),
  );
}

function arrInfoRow(label, value) {
  return h('div', { class: 'setting-row' },
    h('span', { class: 'dim' }, label),
    h('span', { class: 'right', style: { textAlign: 'right', maxWidth: '72%', wordBreak: 'break-all' } }, value),
  );
}

// Storage/file details for a Sonarr series or Radarr movie (the "Info" action).
function openArrInfo(m) {
  const rows = [];
  rows.push(arrInfoRow('Service', m.svc.label));
  rows.push(arrInfoRow('Status', m.hasFile ? 'Downloaded' : (m.hasFile === false ? 'Missing' : 'Unknown')));
  if (m.path) rows.push(arrInfoRow('Stored in', copyable(m.path)));
  if (m.sizeOnDisk) rows.push(arrInfoRow('Size on disk', fmtBytes(m.sizeOnDisk)));
  if (m.file && m.file.name) rows.push(arrInfoRow('Grabbed file', copyable(m.file.name)));
  if (m.file && m.file.size) rows.push(arrInfoRow('File size', fmtBytes(m.file.size)));
  if (m.file && m.file.quality) rows.push(arrInfoRow('Quality', m.file.quality));
  if (m.stats) rows.push(arrInfoRow('Episodes on disk', `${m.stats.episodeFileCount} / ${m.stats.episodeCount}`));
  openModal({
    title: `${m.title}${m.year ? ` (${m.year})` : ''}`,
    body: h('div', {}, ...rows),
    footer: h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end', width: '100%' } },
      h('button', { class: 'btn', onclick: closeModal }, 'Close'),
      h('button', { class: 'btn primary', onclick: () => openInArr(m) }, `Open ${m.svc.label}`),
    ),
  });
}

// Background honeycomb swath: aligned to the nav hex grid, flowing out of the
// Sonarr cell diagonally down-and-right, fading from purple to gray.
function buildHiveBackground() {
  const el = els.hiveBg;
  if (!el) return;
  const VW = window.innerWidth, VH = window.innerHeight;
  // Align the background grid to the ACTUAL rendered nav button (position + size)
  // so the polygons sit exactly on the sidebar hexes.
  const firstCell = document.querySelector('#hive .hive-cell');
  let W = 100, H = 88, ax = 58, ay = 54;
  if (firstCell) {
    const r = firstCell.getBoundingClientRect();
    W = r.width; H = r.height;
    ax = r.left + r.width / 2; ay = r.top + r.height / 2;
  }
  if (ax < 20) ax = 58; // sidebar off-canvas on mobile — anchor the honeycomb near the left edge
  const dxc = 0.75 * W;             // flat-top column spacing
  const maxDim = Math.max(VW, VH);
  const hexPts = (cx, cy) => {
    const x = cx - W / 2, y = cy - H / 2;
    return [[x + 0.25 * W, y], [x + 0.75 * W, y], [x + W, y + 0.5 * H], [x + 0.75 * W, y + H], [x + 0.25 * W, y + H], [x, y + 0.5 * H]].map((q) => q.join(',')).join(' ');
  };
  const cl = (x) => Math.max(0, Math.min(255, Math.round(x)));
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // Honeycomb follows the accent (deep shade → accent-2 → neutral). On the
  // black theme the neutral end fades to near-black instead of slate.
  const cs = getComputedStyle(document.documentElement);
  const rgbVar = (name, fb) => { const v = cs.getPropertyValue(name).split(',').map(Number); return v.length === 3 && v.every((n) => Number.isFinite(n)) ? v : fb; };
  const DEEP = rgbVar('--accent-deep-rgb', [109, 40, 217]), VIOLET = rgbVar('--accent-2-rgb', [168, 85, 247]);
  const SLATE = document.documentElement.hasAttribute('data-black') ? [24, 24, 30] : [226, 232, 240];
  const colorAt = (t) => (t < 0.5 ? mix(DEEP, VIOLET, t / 0.5) : mix(VIOLET, SLATE, (t - 0.5) / 0.5));
  // Deterministic per-hex pseudo-random (stable across rebuilds) for shade variation.
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  // Tessellate on the SAME grid as the sidebar hexes: column 0 sits exactly on the
  // nav button so the polygons line up with (and overlap) the buttons. Extends left
  // of the sidebar and generates outward to the right, densest at the left.
  const fadeL = 12 * dxc;  // left field fade distance (to the right)
  const fadeR = 10 * dxc;  // right field base fade distance (to the left)
  let polys = '';
  const cStart = Math.floor((-W - ax) / dxc) - 1;
  const cEnd = Math.ceil((VW + W - ax) / dxc) + 1;
  for (let c = cStart; c <= cEnd; c++) {
    const xc = ax + c * dxc;
    const parity = ((c % 2) + 2) % 2;
    for (let row = -2; row < Math.ceil(VH / H) + 2; row++) {
      const yc = ay + parity * (H / 2) + row * H;
      if (yc < -H || yc > VH + H) continue;
      // Left field: dense behind the sidebar, fading right — with a per-hex random
      // reach so its inner edge juts out irregularly like the right field.
      const jutL = hash(c * 2.3 + 4.1, row * 3.3 + 2.7);
      const reachL = fadeL * (0.5 + jutL * 1.0);
      const leftOp = 0.34 * Math.max(0, Math.min(1, 1 - xc / reachL));
      // Right field: dense at the right edge, fading left, with a per-hex random
      // reach so its inner edge randomly juts out into the page.
      const jut = hash(c * 3.7 + 1.3, row * 2.9 + 0.7);
      const reachR = fadeR * (0.5 + jut * 1.0);
      const rightOp = 0.28 * Math.max(0, Math.min(1, 1 - (VW - xc) / reachR));
      const baseOp = Math.max(leftOp, rightOp);
      if (baseOp <= 0.02) continue;
      const rightDom = rightOp > leftOp;
      const t = rightDom
        ? Math.max(0, Math.min(1, 0.35 + (hash(c, row) - 0.5) * 0.2))
        : Math.max(0, Math.min(1, xc / (maxDim * 0.8) + (hash(c, row) - 0.5) * 0.2));
      const rgb = colorAt(t);
      const f = 0.8 + hash(c * 1.7 + 3.1, row * 2.3 + 1.9) * 0.4;
      const op = baseOp * (0.8 + hash(row + 5, c + 9) * 0.4);
      polys += `<polygon points="${hexPts(xc, yc)}" fill="rgb(${cl(rgb[0] * f)},${cl(rgb[1] * f)},${cl(rgb[2] * f)})" fill-opacity="${op.toFixed(3)}"/>`;
    }
  }
  el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${VW}" height="${VH}" viewBox="0 0 ${VW} ${VH}">${polys}</svg>`;
}

// ---------- Status polling ----------
// Apply a freshly fetched status map: repaint dots in place when the layout is
// unchanged, otherwise rebuild the hive (see currentHiveSignature).
function applyStatusResult() {
  if (_lastHiveSig !== null && currentHiveSignature() === _lastHiveSig) {
    updateStatusDots();
  } else {
    buildHive();
  }
}

async function refreshStatus() {
  try {
    state.status = await api.status();
    saveLastStatus(state.status);
    applyStatusResult();
    // The aggregate request succeeded → the dashboard backend is reachable.
    // (Individual services may still be "down" in the map; that's not offline.)
    stopProbing();
    setConnBanner(navigator.onLine ? null : 'offline');
  } catch (err) {
    // The /api/status request itself failed → the dashboard can't reach its
    // backend. Surface "Reconnecting" and start the health probe.
    console.error('status error', err);
    recordClientEvent('warn', 'Status refresh failed', err?.message || err);
    setConnBanner(navigator.onLine ? 'server' : 'offline');
    startProbing();
  }
}

// ----- Connection banner -----
function setConnBanner(mode, detail = '') {
  const el = document.getElementById('conn-banner');
  if (!el) return;
  if (!mode) { el.classList.remove('show'); el.removeAttribute('data-mode'); el.textContent = ''; return; }
  const labels = {
    offline: 'Offline — check your network connection',
    reconnecting: 'Reconnecting to Arr Command Center…',
    server: 'Server unavailable',
    auth: 'Your sign-in has expired',
  };
  el.dataset.mode = mode;
  const retry = h('button', {
    class: 'conn-retry', type: 'button',
    onclick: () => { recordClientEvent('info', 'Manual connection retry'); stopProbing(); startProbing(); },
  }, mode === 'auth' ? 'Sign in' : 'Retry');
  mount(el,
    h('span', { class: 'conn-message' }, detail || labels[mode] || labels.reconnecting),
    retry,
  );
  el.classList.add('show');
}

// ----- Health probe (bounded backoff, single in-flight loop) -----
function stopProbing() {
  _probeActive = false;
  if (_probeTimer) { clearTimeout(_probeTimer); _probeTimer = 0; }
  _probeDelay = 0;
}

function startProbing() {
  if (_probeActive) return; // never overlap probe loops
  _probeActive = true;
  _probeDelay = 0;
  setConnBanner(navigator.onLine ? 'reconnecting' : 'offline');
  probeCycle();
}

async function probeCycle() {
  _probeTimer = 0;
  if (!_probeActive) return;
  // If the browser itself is offline, pause until the 'online' event resumes us.
  if (!navigator.onLine) { setConnBanner('offline'); return; }
  setConnBanner('reconnecting');
  let healthy = false;
  try {
    const res = await fetch('/healthcheck', { cache: 'no-store', headers: { 'cache-control': 'no-store' } });
    healthy = res.ok;
  } catch { healthy = false; }
  if (!_probeActive) return; // stopped while awaiting
  if (healthy) {
    // If initial config loading failed, the app shell was never initialized.
    // Reload once the backend is reachable so config/routes/timers are built.
    if (_bootBlocked) { stopProbing(); location.reload(); return; }
    // Backend is up — refresh status once. If that also succeeds we've fully
    // recovered; otherwise keep probing on the backoff schedule.
    try {
      state.status = await api.status();
      if (!_probeActive) return;
      applyStatusResult();
      stopProbing();
      setConnBanner(navigator.onLine ? null : 'offline');
      return;
    } catch { /* status still failing — keep probing */ }
    if (!_probeActive) return;
  }
  _probeDelay = Math.min(_probeDelay ? Math.round(_probeDelay * 1.6) : 1200, 15000);
  _probeTimer = setTimeout(probeCycle, _probeDelay);
}

// ---------- Saved-data revalidation ----------
// Views render instantly from data saved on a previous launch; when the live
// refresh differs, re-render the current route in place (scroll preserved)
// unless the user is mid-interaction, and show a small "Updating" pill while
// saved data is being checked.
function installCacheRevalidation() {
  let pill = null; let pillTimer = 0; let repaintTimer = 0; let changed = false;
  const busy = () => {
    const a = document.activeElement;
    return overlayOpen('modal') || overlayOpen('allsvc')
      || (a && a.closest && a.closest('#view') && a.matches('input, textarea, select'))
      || document.querySelector('#view .bulk-bar');
  };
  const hidePill = () => { clearTimeout(pillTimer); pillTimer = 0; if (pill) pill.classList.remove('show'); };
  window.addEventListener('acc:cache-stale', (e) => {
    if (Date.now() - (e.detail?.at || 0) < 60000 || pillTimer) return;
    // Only bother the user if revalidation takes a moment.
    pillTimer = setTimeout(() => {
      pillTimer = 0;
      if (!revalidating()) return;
      if (!pill) { pill = h('div', { class: 'cache-pill', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'cache-pill-dot' }), 'Showing saved data · updating…'); document.body.appendChild(pill); }
      pill.classList.add('show');
    }, 400);
  });
  window.addEventListener('acc:cache-fresh', (e) => {
    if (e.detail?.changed) changed = true;
    clearTimeout(repaintTimer);
    repaintTimer = setTimeout(() => {
      if (revalidating()) return; // wait for the rest
      hidePill();
      if (!changed) return;
      changed = false;
      if (busy()) return; // next navigation shows the fresh data
      // The Overview refreshes its tiles in place (no rebuild, no second
      // round of requests for everything); other views re-render.
      if (currentRoute() === 'home' && homeCtx) { refreshHome(homeCtx); return; }
      _pendingIntent = 'preserve';
      navigate();
    }, 250);
  });
}

// ---------- Init ----------
async function init() {
  installClientDiagnostics();
  // Native app first-run: the Capacitor bridge shows a "connect to server"
  // screen when no server is configured — don't boot the app into a no-API state.
  if (window.__ACC_SETUP_REQUIRED__) return;
  installHapticFeedback(document);
  initAppearance();
  initDensity();
  await hydrateCredentialVault();
  installNativeKeyboardHandling(document.getElementById('bottom-nav'));
  // Own scroll restoration so route/history-aware logic (see navigate) controls
  // it instead of the browser guessing on Back/Forward.
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch { /* ignore */ }
  // Connection banner: react to the browser's own online/offline transitions in
  // addition to backend reachability (see refreshStatus / probeCycle).
  window.addEventListener('offline', () => { setConnBanner('offline'); });
  window.addEventListener('online', () => {
    if (_probeActive) { if (!_probeTimer) probeCycle(); } // resume a paused loop
    else startProbing();
  });
  try {
    state.config = await api.config();
    // The signed-in account's role (admin | user | guest), for styling and views.
    try { const auth = state.config && state.config.auth; document.documentElement.dataset.role = (auth && (auth.accounts || auth.plexEnabled)) ? (auth.role || 'guest') : 'admin'; } catch { /* ignore */ }
  } catch (err) {
    // Auth layers: when running on the server origin (native app after the
    // WebView navigated there, or the web/PWA build), an unauthenticated boot
    // means a session expired or was never established. Send the user back
    // through the interactive login instead of showing a dead "Could not load
    // config" screen.
    //   • 401 from our server  → Plex "Sign in with Plex" gate  → /login.html
    //   • Cloudflare Access has expired → a top-level reload of "/" makes
    //     Cloudflare render its email-code page before our server is reached.
    const sameOrigin = !window.__ACC_NATIVE__; // false only on capacitor://localhost
    if (sameOrigin && err && err.status === 401) {
      // Our Plex gate serves login.html with a 401 for page loads; hitting it
      // directly renders the "Sign in with Plex" screen.
      location.href = '/login.html';
      return;
    }
    _bootBlocked = true;
    setConnBanner(navigator.onLine ? 'reconnecting' : 'offline');
    startProbing();
    mount(els.view, h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, ''), 'Could not load config', h('div', { class: 'dim' }, String(err.message))));
    return;
  }
  state.services = Object.values(state.config.services || {});
  setDashboardScope(state.config.auth?.user);
  // Settings that follow you: use the account's saved copy before the first
  // screen (waits at most 1.5 s for it).
  if (state.config.auth?.prefsSync && !isLocalMode()) await startPrefSync({ onApplied: onPrefsApplied });
  // Showcase mode: mask hosts/IPs/emails/names on screen for screenshots.
  installShowcase({ names: [state.config.auth?.user].filter(Boolean) });
  // Persist big lists (libraries, profiles, root folders) between launches,
  // scoped to this server + signed-in user.
  configurePersistence({ backend: indexedDbBackend(), scope: `${location.origin}|${state.config.auth?.user || ''}` });
  installCacheRevalidation();

  // The sidebar is a permanent icon-only rail.
  document.getElementById('app').classList.add('collapsed');

  buildHiveBackground();
  window.addEventListener('acc:appearance', () => buildHiveBackground());
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { buildHive(); }, 200); });

  // Don't block the first render on /api/status: seed last-known status and
  // let the live result repaint dots when it lands.
  state.status = readLastStatus() || {};
  const firstStatus = refreshStatus();
  // Restore the last route if no explicit hash was provided.
  if (!location.hash) {
    try { const last = localStorage.getItem('acc:last-route'); if (last && last !== 'home') location.hash = `#/${last}`; } catch { /* ignore */ }
  }
  window.addEventListener('hashchange', navigate);
  await navigate();
  firstRenderDone = true;
  prefetchViews();
  await finishNativeLaunch();
  // Native app: arrcc:// links and home-screen quick actions (navigation only).
  if (isNativeApp()) {
    installDeepLinks({
      services: () => state.services,
      open: (link) => {
        recordClientEvent('info', 'Deep link opened', link.kind === 'search' ? 'search' : link.route);
        if (link.kind === 'search') { if (overlayOpen('modal')) closeModal(); openSearch({ query: link.q, type: link.type }); return; }
        navigateFromOverlay(buildHash(link.route, link.params));
      },
      onError: () => toast('That link isn’t available in this app', 'error'),
    });
  }
  await firstStatus;
  recordClientEvent('info', 'Initial route rendered', currentRoute());

  // Poll connection status every 15s. These timers pause while the page is
  // hidden and catch up once when it's shown again (lib/visibility.js).
  visibleInterval(refreshStatus, 15000);

  // Auto-refresh the Overview activity area every 30s (silent, no flash).
  visibleInterval(() => {
    if (currentRoute() === 'home' && homeCtx) refreshHome(homeCtx);
  }, 30000);

  // Notifications: initial load + poll every 30s.
  refreshNotifications();
  visibleInterval(refreshNotifications, 30000);

  // Version-aware refresh: config identifies the deployment that supplied this
  // page, allowing one automatic cache-busted reload when it changes.
  initUpdateBanner({ loadedBuild: state.config.buildId });

  // A warm native resume keeps user context but refreshes status and notification
  // counts immediately instead of waiting for their polling intervals.
  onNativeAppStateChange(({ isActive }) => {
    // Leaving the app is when the home-screen quick actions get looked at.
    if (!isActive) { refreshQuickActions(state.services); return; }
    recordClientEvent('info', 'App returned to foreground');
    refreshStatus();
    refreshNotifications();
  });

  // Mobile: pull down at the top of any view to refresh.
  initPullToRefresh();

  // Mobile: hide the bottom hex nav while a text field is focused so it doesn't
  // float in the middle of the screen above the on-screen keyboard.
  initHideNavOnKeyboard();

  // Web push: register the service worker and self-heal the subscription so the
  // server always has this browser's current endpoint (fixes push silently
  // stopping after it "worked once"). No-ops if unsupported/insecure/not granted.
  try {
    if (push.isSupported() && push.isSecure()) {
      await push.registerServiceWorker().catch(() => {});
      push.sync().catch(() => {});
    }
  } catch { /* ignore */ }

  // Global controls
  document.getElementById('menu-toggle').addEventListener('click', () => setSidebar(!els.sidebar.classList.contains('open')));
  if (els.notifBtn) els.notifBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleNotif(); });
  // Wrapped so the click event isn't taken as search options (event.type is "click").
  if (els.searchBtn) els.searchBtn.addEventListener('click', () => openSearch());
  // Close the notifications panel on outside click.
  document.addEventListener('click', (e) => {
    if (notifOpen && !document.getElementById('notif-wrap').contains(e.target)) toggleNotif(false);
  });
  // Collapse the nav overflow flyout on outside click (rail + flyout clicks are
  // handled by their own buttons).
  document.addEventListener('click', (e) => {
    if (!hiveExpanded) return;
    const fly = document.getElementById('hive-flyout');
    if (els.sidebar.contains(e.target) || (fly && fly.contains(e.target))) return;
    hiveExpanded = false; buildHive();
  });
  // Persist error toasts into the notifications bell (action center).
  window.addEventListener('app-error', (e) => {
    const d = e.detail || {};
    errorLog.unshift({ id: Date.now() + Math.random(), message: d.message || 'Error', at: d.at || Date.now() });
    errorLog = errorLog.slice(0, 25);
    updateNotifBadge();
    if (notifOpen) renderNotifPanel();
  });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    const ae = document.activeElement;
    const typing = !!ae && (/^(input|textarea|select)$/i.test(ae.tagName) || ae.isContentEditable);
    const anyOverlay = document.getElementById('modal-root').hasChildNodes()
      || !!document.querySelector('#allsvc-sheet.show, .action-sheet-backdrop, #comparison-root');
    // ⌘/Ctrl K works everywhere (including from a text field), like other apps.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (notifOpen) toggleNotif(false);
      openCommandPalette({ services: state.services, go: (route, params = {}) => navigateFromOverlay(buildHash(route, params)), openSearch, openShortcuts: openShortcutsHelp });
      return;
    }
    if (e.key === 'Escape') {
      if (notifOpen) { toggleNotif(false); return; }
      if (hiveExpanded) { hiveExpanded = false; buildHive(); return; }
      if (els.sidebar.classList.contains('open')) { closeSidebarMobile(); return; }
      return;
    }
    // Single-key shortcuts: never while typing, never with modifiers (so
    // browser shortcuts like ⌘R / Ctrl+1 keep their native meaning), and never
    // underneath an open dialog/sheet (they'd replace or re-render it).
    if (typing || e.metaKey || e.ctrlKey || e.altKey || anyOverlay) return;
    if (e.key === 'r') { refreshStatus(); _pendingIntent = 'preserve'; navigate(); return; }
    if (e.key === '/') { if (toolsAllowed()) { e.preventDefault(); if (notifOpen) toggleNotif(false); openSearch(); } return; }
    if (e.key === '?') { e.preventDefault(); if (notifOpen) toggleNotif(false); openShortcutsHelp(); return; }
    if (/^[1-9]$/.test(e.key)) {
      // Nav order as the user sees it: rail services, then any overflow
      // flyout services, then Settings. Hidden-service placeholders, the
      // "+N more" toggle and Log out are not destinations.
      const nav = (root) => [...(root ? root.querySelectorAll('.hive-cell') : [])]
        .filter((c) => !/\bhive-(placeholder|more|logout|settings)\b/.test(c.className));
      const cells = [...nav(els.hive), ...nav(document.getElementById('hive-flyout')), ...els.hive.querySelectorAll('.hive-settings')];
      const cell = cells[Number(e.key) - 1];
      if (cell) { e.preventDefault(); cell.click(); }
    }
  });
}

if (!window.__ACC_SETUP_REQUIRED__ || window.__ACC_BOOTSTRAP_READY__) init();
else window.addEventListener('acc-bootstrap-ready', init, { once: true });

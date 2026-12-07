import { showcaseEnabled, setShowcase } from '../lib/showcase.js';
import { backupsCard } from '../lib/backupsUI.js';
import { activityCard } from '../lib/activityUI.js';
import { digestCard } from '../lib/digestUI.js';
import { botCard } from '../lib/botUI.js';
import { settingsLayout } from '../lib/settingsLayout.js';
import { webhooksCard } from '../lib/webhooksUI.js';
import { openSetupWizard } from '../lib/setupWizard.js';
import { accountSecurityCard } from '../lib/accountSecurity.js';
import { calendarFeedCard } from '../lib/calendarFeedUI.js';
import { doctorCard, lastDoctorSummary } from '../lib/setupDoctorUI.js';
import { compatCard, lastCompatSummary } from '../lib/compatUI.js';
import { clearPersistedCache } from '../lib/cache.js';
import { h, mount, clear, spinner, svcIcon, confirmModal, openModal, closeModal, toast, tabs, fmtBytes } from '../lib/ui.js';
import { api as apiClient } from '../lib/api.js';
import { SERVICE_META, serviceMeta, calendarIcon } from '../app.js';
import { getTheme, getAccent, applyTheme, applyAccent, ACCENTS, ACCENT_NAMES } from '../lib/theme.js';
import { globalMode, setGlobalMode } from '../lib/viewMode.js';
import { getDensity, setDensity, DENSITIES } from '../lib/density.js';
import { prefSyncCard, prefSyncSummary } from '../lib/prefSyncUI.js';
import { recapSettingsCard, recapAvailable, recapYear } from '../lib/recapUI.js';
import { selfBackupCard, selfBackupSummary } from '../lib/selfBackupUI.js';
import { isHidden, setHidden, orderServices, setOrder, isServicePinned, toggleServicePinned, pinnedServices, movePinnedService, setServicePinned, CALENDAR_PIN, MAX_PINNED_SERVICES } from '../lib/servicePrefs.js';
import { getNativeAppInfo, connectedServerOrigin, changeServer, reloadInterface, isNativeApp, saveLocalFallbackSnapshot, loadLocalFallbackSnapshot, persistAppMode } from '../lib/nativeApp.js';
import { createLocalFallbackSnapshot, applyLocalFallbackSnapshot, fallbackMetadata, applyLocalFallbackSnapshotSecure } from '../lib/fallbackSync.js';
import { diagnosticReport, copyDiagnosticReport, clearClientLog, readClientLog } from '../lib/clientDiagnostics.js';
import * as push from '../lib/push.js';
import { renderQueueCleaner, renderHunting } from '../lib/automationUI.js';
import { dashboardSettingsCard } from '../lib/dashboardSettings.js';
import { getSysmonPrefs, setSysmonPrefs, diskVisible } from '../lib/systemMonitor.js';
import { getAppMode, setAppMode, isLocalMode, getConnection, getConnections, setConnection, removeConnection, LOCAL_SERVICE_DEFS, localServiceDef } from '../lib/connections.js';
import { normalizeCustomHeaders } from '../lib/customHeaders.js';
import { normalizeRpcPath, DEFAULT_RPC_PATH } from '../lib/transmissionPath.js';
import { usersRolesCard, currentRole, ROLE_INFO } from '../lib/usersRoles.js';
import { quickAddSettingsCard } from '../lib/quickAddSettings.js';
import { discoverSettingsCard, discoverSummary } from '../lib/discoverSettings.js';
import { configHistoryCard } from '../lib/configureUI.js';
import { channelsCard } from '../lib/notifyChannels.js';
import { hydrateUptime } from '../lib/uptimeBars.js';
import { hasRequiredCredentials } from '../lib/serviceKinds.js';
import { appLockAvailable, getLockStatus, enableLock, disableLock, changeLockPasscode, setLockTimeout, lockNow, newPasscodeError, isValidPasscode, lockErrorMessage, timeoutLabel, TIMEOUT_OPTIONS, PASSCODE_LENGTH, biometryLabel, setBiometrics } from '../lib/appLock.js';

import { portableBackupPayload, encryptPortableBackup, decryptPortableBackup, applyPortableBackup } from '../lib/configBackup.js';
export async function renderSettings(root, ctx) {
  const { api, state } = ctx;
  ctx.setActions(
    h('button', { class: 'btn', onclick: () => renderSettings(root, ctx) }, '↻ Refresh'),
  );

  mount(root, spinner());
  let status = {};
  try { status = await api.status(); state.status = status; } catch { /* ignore */ }

  const cfg = state.config || { services: {} };
  const localMode = isLocalMode();
  // Non-admins (Sign in with Plex roles) keep their own device preferences but
  // not the server's settings, credentials, users or logs. The server enforces
  // this too; hiding the cards just avoids buttons that would be refused.
  const role = localMode ? 'admin' : currentRole(cfg);
  const admin = role === 'admin';
  const plexAuth = !localMode && cfg.auth && (cfg.auth.accounts || cfg.auth.plexEnabled);

  const general = h('div', { class: 'card' },
    h('h3', {}, 'General'),
    settingRow('Mode', cfg.mock ? h('span', { class: 'pill warn' }, 'Demo (mock data)') : h('span', { class: 'pill ok' }, 'Live')),
    settingRow('Services configured', String(state.services.length)),
    settingRow('Dashboard', h('span', { class: 'dim' }, 'Arr Command Center')),
    (cfg.auth && (cfg.auth.accounts || cfg.auth.plexEnabled))
      ? settingRow('Signed in as', h('span', {},
          h('span', { style: { marginRight: '10px' } }, cfg.auth.label || cfg.auth.user || 'unknown'),
          h('span', { class: `pill ${role === 'admin' ? 'ok' : role === 'user' ? 'info' : 'muted'}`, title: ROLE_INFO[role], style: { marginRight: '10px' } }, role),
          h('button', { class: 'btn sm', onclick: () => confirmModal({
            title: 'Sign out',
            message: 'Are you sure you want to sign out?',
            confirmLabel: 'Sign out',
            danger: true,
            onConfirm: async () => {
              try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
              await clearPersistedCache();
              location.href = '/login.html';
            },
          }) }, 'Log out')))
      : null,
  );

  const base = [...state.services].sort((a, b) => (a.type === 'overseerr' ? 0 : 1) - (b.type === 'overseerr' ? 0 : 1));
  const ordered = orderServices(base);
  const orderedKeys = ordered.map((s) => s.key);
  let dragKey = null;
  const reorder = (from, to) => {
    if (!from || from === to) return;
    const arr = [...orderedKeys];
    const fromIdx = arr.indexOf(from);
    const toIdx = arr.indexOf(to);
    if (fromIdx < 0 || toIdx < 0) return;
    arr.splice(fromIdx, 1);
    // After removal, place before the target when moving up, after it when moving down.
    let insertIdx = arr.indexOf(to);
    if (fromIdx < toIdx) insertIdx += 1;
    arr.splice(insertIdx, 0, from);
    setOrder(arr);
    ctx.reload();
  };
  const serviceCards = ordered.map((svc) => {
    const meta = serviceMeta(svc);
    const st = status[svc.key];
    const online = st && st.ok;
    const hidden = isHidden(svc.key);
    const favorite = isServicePinned(svc.key);
    return h('div', {
      class: `card svc-card-drag${hidden ? ' svc-hidden-card' : ''}`,
      draggable: 'true',
      dataset: { svcKey: svc.key },
      ondragstart: (e) => { dragKey = svc.key; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', svc.key); } catch { /* ignore */ } e.currentTarget.classList.add('dragging'); },
      ondragover: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragKey && dragKey !== svc.key) e.currentTarget.classList.add('drag-over'); },
      ondragleave: (e) => { e.currentTarget.classList.remove('drag-over'); },
      ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('drag-over'); reorder(dragKey, svc.key); },
      ondragend: (e) => { e.currentTarget.classList.remove('dragging'); dragKey = null; },
    },
      h('div', { class: 'svc-head' },
        h('span', { class: 'drag-handle', title: 'Drag to reorder', html: '<svg viewBox="0 0 12 18" width="10" height="16" aria-hidden="true" fill="currentColor"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></svg>' }),
        h('span', { class: 'svc-icon' }, svcIcon(meta.logo, meta.emoji || '', 26)),
        h('div', {},
          h('div', { class: 'svc-name' }, svc.label),
          h('div', { class: 'svc-meta' }, svc.type + (st && st.version ? ` · v${st.version}` : '')),
        ),
        h('span', { class: `pill ${online ? 'ok' : 'down'} right` }, online ? 'Online' : (st ? 'Offline' : '…')),
      ),
      h('div', { class: 'meta-line', style: { marginTop: '10px' } },
        svc.configured ? h('span', { class: 'pill ok' }, '✓ Configured') : h('span', { class: 'pill warn' }, 'Not configured'),
        svc.hasCloudflareAccess ? h('span', { class: 'pill info' }, 'Cloudflare Access') : h('span', { class: 'pill muted' }, 'No CF Access'),
        svc.hasCustomHeaders ? h('span', { class: 'pill info' }, 'Custom headers') : null,
        svc.embed ? h('span', { class: 'pill muted' }, 'Embedded') : null,
        svc.savedHere ? h('span', { class: 'pill muted', title: 'Added or changed here while config.json was read-only; kept in data/services.json' }, 'Saved in data folder') : null,
        hidden ? h('span', { class: 'pill muted' }, 'Hidden from nav') : null,
      ),
      h('div', { class: 'meta-line svc-controls', style: { marginTop: '10px' } },
        h('button', {
          class: `btn sm svc-favorite-btn ${favorite ? 'primary' : ''}`,
          type: 'button',
          'aria-pressed': favorite ? 'true' : 'false',
          title: favorite ? 'Remove from mobile bottom bar' : 'Add to mobile bottom bar',
          onclick: () => {
            const result = toggleServicePinned(svc.key);
            const removedSvc = result.removed && state.services.find((entry) => entry.key === result.removed);
            const message = result.pinned
              ? `${svc.label} added to the mobile bottom bar${removedSvc ? ` · replaced ${removedSvc.label}` : ''}`
              : `${svc.label} removed from the mobile bottom bar`;
            toast(message, 'success');
            ctx.reload();
          },
        },
        h('span', { class: 'svc-favorite-star', 'aria-hidden': 'true' }, favorite ? '★' : '☆'),
        favorite ? 'Favorited' : 'Add to bottom bar'),
        (st && !st.ok) ? h('button', { class: 'btn sm', title: 'Re-check connection', onclick: () => renderSettings(root, ctx) }, '↻ Retry') : null,
        (cfg.mock || !admin) ? null : h('button', { class: 'btn sm', onclick: () => openServiceForm(root, ctx, svc.key, svc) }, 'Edit'),
        h('button', { class: `btn sm ${hidden ? 'primary' : ''}`, onclick: () => { setHidden(svc.key, !hidden); ctx.reload(); } }, hidden ? 'Show' : 'Hide'),
      ),
      (st && !st.ok && st.error) ? h('div', { class: 'release-reject', style: { marginTop: '8px' } }, st.error) : null,
      (localMode || svc.type === 'plex') ? null : h('div', { class: 'svc-uptime', dataset: { uptimeKey: svc.key } }),
    );
  });

  const note = h('div', { class: 'card' },
    h('h3', {}, 'Configuration'),
    h('p', { class: 'dim', style: { margin: '0 0 8px', lineHeight: '1.6' } },
      'Services, API keys and Cloudflare Access tokens are configured server-side in ',
      h('span', { class: 'mono' }, 'config.json'),
      ' (or via environment variables). Normal config responses remain secret-free; credentials are sent to the native app only when you explicitly confirm a local fallback sync. Edit the file and restart the server to change services.'),
    h('p', { class: 'dim', style: { margin: 0, lineHeight: '1.6' } },
      'A green dot means the service is reachable through the proxy (including Cloudflare Access, when enabled). A red dot means a connection or auth problem.'),
  );

  const cap = (x) => String(x || '').replace(/^./, (c) => c.toUpperCase());
  const offline = state.services.filter((svc) => status[svc.key] && !status[svc.key].ok).length;
  const pushState = typeof Notification === 'undefined' ? 'Not supported here' : Notification.permission === 'granted' ? 'On for this device' : Notification.permission === 'denied' ? 'Blocked in this browser' : 'Off for this device';
  const fetchJson = (path) => apiClient.getJson(path);
  const arrCount = state.services.filter((svc) => ['sonarr', 'radarr', 'lidarr', 'readarr', 'whisparr', 'prowlarr'].includes(svc.type) && svc.configured !== false).length;
  const pinned = (() => { try { return pinnedServices().length; } catch { return 0; } })();
  const servicesNodes = [
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', margin: '0 0 12px' } },
      h('div', { class: 'dim', style: { fontSize: '13px', flex: '1' } }, (localMode ? 'Manage local connections under “Connection”. Drag a service card to reorder it, or Hide it from the sidebar and Home.' : 'Drag a service card to reorder it, or Hide it from the sidebar and Home.')),
      (localMode || !admin) ? null : h('button', { class: 'btn sm hex-btn', onclick: () => openSetupWizard(ctx) }, 'Find services'),
      (cfg.mock || localMode || !admin) ? null : h('button', { class: 'btn sm primary hex-btn', onclick: () => openServiceForm(root, ctx, null, null) }, '+ Add service')),
    cfg.serviceStorage === 'data' ? h('p', { class: 'dim settings-copy', style: { margin: '0 0 12px' } }, 'config.json is read-only here (as in the Docker setup), so services you add, change or remove are saved in data/services.json. Those changes take priority over config.json.') : null,
    cfg.serviceStorage === null && admin && !localMode ? h('p', { class: 'dim settings-copy', style: { margin: '0 0 12px' } }, 'Services can’t be saved from here: neither config.json nor the data folder can be written. Edit config.json and restart.') : null,
    h('div', { class: 'grid cols-2' }, ...serviceCards),
  ];

  // Each section: which tab it's in, its row title, a short current value,
  // and the existing card(s) as its body. Old anchor ids stay as aliases.
  const sections = [
    { id: 'appearance', tab: 'you', title: 'Appearance', nodes: [appearanceCard(root, ctx)], summary: `${cap(getTheme())} · ${cap(getAccent())} · ${cap(getDensity())}`, keywords: ['theme', 'dark', 'accent', 'colour', 'color', 'density', 'view mode'], aliases: ['settings-appearance'] },
    recapAvailable(state) ? { id: 'recap', tab: 'you', title: 'Year in review', nodes: [recapSettingsCard(ctx)], summary: `${recapYear()}`, keywords: ['tautulli', 'wrapped', 'recap', 'stats', 'hours watched', 'top shows'] } : null,
    localMode ? null : { id: 'sync', tab: 'you', title: 'Settings on every device', nodes: [prefSyncCard()], summary: () => prefSyncSummary(), keywords: ['sync', 'devices', 'account', 'follow', 'theme', 'pinned', 'workspaces'] },
    localMode ? null : { id: 'security', tab: 'you', title: 'Sign-in & security', nodes: [accountSecurityCard()], summary: () => fetchJson('/api/account').then((d) => (!d.plexAuth ? '' : `${d.twoFactor.enabled ? 'Two-factor on' : d.twoFactor.canEnroll ? 'Two-factor off' : ''}${d.twoFactor.canEnroll ? ' · ' : ''}${d.sessions.length} signed in`)), keywords: ['2fa', 'two-factor', 'totp', 'authenticator', 'sessions', 'sign out', 'devices', 'security'] },
    localMode ? null : { id: 'calendar-feed', tab: 'you', title: 'Calendar feed', nodes: [calendarFeedCard()], summary: () => fetchJson('/api/calendar/feed').then((d) => (d.feed ? 'On' : 'Off')).catch(() => ''), keywords: ['ics', 'ical', 'webcal', 'apple calendar', 'google calendar', 'outlook', 'subscribe', 'upcoming'] },
    { id: 'favorites', tab: 'you', title: 'Favorites & navigation', nodes: [favoriteNavigationCard(ctx)], summary: pinned ? `${pinned} in the bottom bar` : '', keywords: ['bottom bar', 'sidebar', 'pin'], aliases: ['settings-favorites'] },
    { id: 'quick-add', tab: 'you', title: 'Quick Add', nodes: [quickAddSettingsCard(state)], summary: arrCount ? `Defaults for ${arrCount} ${arrCount === 1 ? 'app' : 'apps'}` : '', keywords: ['add', 'profile', 'root folder', 'monitor'], aliases: ['settings-quick-add'] },
    { id: 'overview', tab: 'you', title: 'Overview layout', nodes: [dashboardSettingsCard(ctx)], summary: 'Home widgets', keywords: ['home', 'widgets', 'dashboard', 'workspace'] },
    { id: 'device', tab: 'you', title: 'This device', nodes: [h('div', { class: 'card', id: 'mobile-app-panel' }, h('div', { class: 'dim' }, 'Loading app information…')), appLockAvailable() ? h('div', { class: 'card', id: 'app-lock-panel' }, h('div', { class: 'dim' }, 'Loading passcode settings…')) : null], summary: isNativeApp() ? 'iPhone app' : 'Web app', keywords: ['mobile', 'app', 'passcode', 'face id', 'version', 'server'], aliases: ['settings-mobile'] },

    { id: 'push', tab: 'notifications', title: 'Push notifications', nodes: [localMode ? serverOnlyCard('Notifications') : h('div', { class: 'card', id: 'push-panel' }, h('div', { class: 'dim' }, 'Loading…'))], summary: localMode ? 'Needs the server' : pushState, keywords: ['alerts', 'categories', 'notify'], aliases: ['settings-notifications'] },
    (localMode || !admin) ? null : { id: 'channels', tab: 'notifications', title: 'Channels', nodes: [channelsCard()], summary: () => fetchJson('/api/notify/channels').then((d) => { const list = (d && d.channels) || []; return list.length ? list.map((c) => c.name || c.type).slice(0, 3).join(', ') + (list.length > 3 ? ` +${list.length - 3}` : '') : 'None'; }), keywords: ['ntfy', 'gotify', 'discord', 'telegram', 'webhook'] },
    (localMode || !admin) ? null : { id: 'digest', tab: 'notifications', title: 'Weekly digest', nodes: [digestCard()], summary: () => fetchJson('/api/digest').then((d) => (d.settings.enabled ? d.schedule : 'Off')), keywords: ['recently added', 'weekly', 'summary'], aliases: ['settings-digest'] },
    (localMode || !admin) ? null : { id: 'bot', tab: 'notifications', title: 'Chat requests', nodes: [botCard()], summary: () => fetchJson('/api/bot').then((d) => [d.telegram.enabled ? 'Telegram on' : '', d.discord.enabled ? 'Discord on' : '', `${d.users.length} ${d.users.length === 1 ? 'chat' : 'chats'}`].filter(Boolean).join(' · ') || 'Off'), badge: () => fetchJson('/api/bot').then((d) => d.pending.length), badgeLabel: 'waiting', keywords: ['telegram', 'discord', 'bot', 'request'], aliases: ['settings-bot'] },

    { id: 'services', tab: 'services', title: 'Services', nodes: servicesNodes, summary: `${state.services.length} connected`, badge: offline, badgeLabel: 'offline', keywords: ['api key', 'url', 'sonarr', 'radarr', 'add service', 'hide'], aliases: ['settings-services'] },
    { id: 'connection', tab: 'services', title: 'Connection', nodes: [connectionModeCard(root, ctx)], summary: localMode ? 'Local only' : 'Through the server', keywords: ['local', 'server', 'mode', 'fallback'], aliases: ['settings-connection'] },
    (!localMode && admin) ? { id: 'compat', tab: 'services', title: 'Check compatibility', nodes: [compatCard()], summary: () => lastCompatSummary(), keywords: ['compatibility', 'versions', 'check', 'which tools', 'works with'] } : null,
    (!localMode && admin) ? { id: 'doctor', tab: 'services', title: 'Setup doctor', nodes: [doctorCard(ctx)], summary: () => lastDoctorSummary(), keywords: ['doctor', 'check', 'remote path mapping', 'hardlink', 'hard link', 'category', 'prowlarr sync', 'root folder', 'problems'] } : null,
    (!localMode && admin) ? { id: 'webhooks', tab: 'services', title: 'Instant updates (webhooks)', nodes: [webhooksCard()], summary: () => fetchJson('/api/webhooks').then((d) => { const on = d.hooks.filter((x) => x.lastAt).length; return d.hooks.length ? `${on} of ${d.hooks.length} apps sending` : ''; }), keywords: ['webhook', 'instant', 'connect', 'push'] } : null,
    (!localMode && admin) ? { id: 'discover', tab: 'services', title: 'Discover', nodes: [discoverSettingsCard()], summary: () => discoverSummary(), keywords: ['tmdb', 'trending', 'popular', 'browse', 'api key', 'seerr'] } : null,
    admin ? { id: 'links', tab: 'services', title: 'Custom links', nodes: [localMode ? serverOnlyCard('Custom Links') : h('div', { class: 'card', id: 'links-admin' }, h('div', { class: 'dim' }, 'Loading…'))], summary: '', keywords: ['bookmarks', 'organizr'] } : null,

    admin ? { id: 'automation', tab: 'automation', title: 'Automation', nodes: [localMode ? serverOnlyCard('Automation') : h('div', { class: 'card', id: 'automation-panel' }, h('div', { class: 'dim' }, 'Loading…'))], summary: 'Queue cleaner and hunting', keywords: ['queue cleaner', 'hunt', 'stalled', 'missing'] } : null,
    admin ? { id: 'backups', tab: 'automation', title: 'Backups', nodes: [backupsCard(ctx)], summary: arrCount ? `${arrCount} ${arrCount === 1 ? 'app' : 'apps'}` : '', keywords: ['backup', 'restore', 'zip'], aliases: ['settings-backups'] } : null,

    (plexAuth && admin) ? { id: 'users', tab: 'admin', title: 'Users & roles', nodes: [usersRolesCard()], summary: 'Who can sign in', keywords: ['roles', 'guest', 'admin', 'plex', 'jellyfin', 'emby', 'oidc', 'sso'], aliases: ['settings-users'] } : null,
    (!localMode && admin) ? { id: 'activity', tab: 'admin', title: 'Activity log', nodes: [activityCard()], summary: () => fetchJson('/api/activity?limit=1000').then((list) => { const week = list.filter((e) => Date.now() - Date.parse(e.at) < 7 * 86400000).length; return `${week} ${week === 1 ? 'change' : 'changes'} this week`; }), keywords: ['audit', 'who', 'history', 'log'], aliases: ['settings-activity'] } : null,
    (!localMode && admin) ? { id: 'config-history', tab: 'admin', title: 'Settings changed', nodes: [configHistoryCard(ctx)], summary: () => fetchJson('/api/config-history?limit=500').then((list) => { const week = list.filter((e) => Date.now() - Date.parse(e.at) < 7 * 86400000).length; return list.length ? `${week} this week` : 'Nothing yet'; }), keywords: ['configure', 'undo', 'naming', 'json', 'history', 'settings'] } : null,
    (plexAuth && admin) ? { id: 'login-log', tab: 'admin', title: 'Login log', nodes: [h('div', { class: 'card', id: 'loginlog-panel' }, h('div', { class: 'dim' }, 'Loading…'))], summary: '', keywords: ['sign in', 'login'] } : null,

    { id: 'general', tab: 'system', title: 'General', nodes: [general], summary: cfg.mock ? 'Demo mode' : `Live${cfg.auth && cfg.auth.user ? ` · signed in as ${cfg.auth.user}` : ''}`, keywords: ['sign out', 'role', 'mode'], aliases: ['settings-general'] },
    { id: 'tools', tab: 'system', title: 'Tools', nodes: [toolsCard(ctx)], summary: 'Cleanup, Calendar', keywords: ['cleanup', 'calendar'], aliases: ['settings-tools'] },
    { id: 'sysmon', tab: 'system', title: 'System monitor', nodes: [localMode ? serverOnlyCard('The system monitor') : systemMonitorCard(root, ctx)], summary: '', keywords: ['cpu', 'memory', 'disks'] },
    admin ? { id: 'diagnostics', tab: 'system', title: 'Server diagnostics', nodes: [localMode ? serverOnlyCard('Server diagnostics') : h('div', { class: 'card', id: 'diag-panel' }, h('div', { class: 'dim' }, 'Loading diagnostics…'))], summary: '', keywords: ['debug', 'logs', 'report'], aliases: ['settings-diagnostics'] } : null,
    (!localMode && admin) ? { id: 'self-backup', tab: 'system', title: 'Back up Arr Command Center', nodes: [selfBackupCard()], summary: () => selfBackupSummary(), keywords: ['backup', 'restore', 'export', 'import', 'move', 'migrate', 'new server', 'passphrase'] } : null,
    { id: 'about', tab: 'system', title: 'About', nodes: [note], summary: 'Configuration', keywords: ['config.json', 'version'] },
  ].filter(Boolean);

  const layout = settingsLayout(sections, { params: ctx.params, setParams: (patch) => ctx.setParams(patch) });
  mount(root, layout.el);

  hydrateMobileAppPanel(ctx);
  hydrateUptime(root);
  hydrateAppLockPanel();
  if (!localMode && admin) hydrateLocalFallbackPanel(ctx);

  if (!localMode && admin) hydrateDiagnostics(ctx);
  if (!localMode && admin) hydrateLinksAdmin(ctx);
  if (!localMode) hydrateNotifications(ctx);
  if (!localMode && admin) hydrateAutomation();
  if (!localMode) hydrateSystemMonitor(ctx);
  if (plexAuth && admin) hydrateLoginLog(ctx);
}


// Shortcuts to app-wide pages that aren't services (also in the phone's
// All services sheet and the ⌘K command palette).
function toolsCard(ctx) {
  const hasArr = ctx.state.services.some((s) => (s.type === 'sonarr' || s.type === 'radarr') && s.configured !== false);
  const hasTautulli = ctx.state.services.some((s) => s.type === 'tautulli' && s.configured !== false);
  const tool = (route, title, desc, note) => h('a', { class: 'tool-link', href: `#/${route}` },
    h('span', { class: 'tool-link-title' }, title),
    h('span', { class: 'tool-link-desc' }, desc),
    note ? h('span', { class: 'pill warn' }, note) : null);
  return h('div', { class: 'card tools-card' },
    tool('cleanup', 'Cleanup', 'Free up disk space: titles nobody has watched, largest first.', !hasTautulli ? 'Needs Tautulli' : !hasArr ? 'Needs Sonarr/Radarr' : null),
    tool('calendar', 'Calendar', 'Upcoming episodes and movie releases for the month and the next 7 days.', !hasArr ? 'Needs Sonarr/Radarr' : null),
    isLocalMode() ? null : tool('discover', 'Discover', 'Trending, popular, coming soon and top rated, by genre, studio, network or keyword, with what you have marked.'));
}

function favoriteNavigationCard(ctx) {
  const keys = pinnedServices();
  const entries = keys.map((key) => (key === CALENDAR_PIN
    ? { key: CALENDAR_PIN, label: 'Calendar', isCalendar: true }
    : ctx.state.services.find((s) => s.key === key))).filter(Boolean);
  const preview = entries.length
    ? h('div', { class: 'favorite-preview', 'aria-label': 'Mobile bottom bar favorite order' }, ...entries.map((svc, index) => {
        const meta = serviceMeta(svc);
        return h('div', { class: 'favorite-preview-item' },
          h('span', { class: 'favorite-preview-icon' }, svc.isCalendar ? calendarIcon() : svcIcon(meta.logo, meta.emoji || '', 28)),
          h('span', { class: 'favorite-preview-label' }, svc.label),
          h('span', { class: 'favorite-preview-actions' },
            h('button', { class: 'btn sm', disabled: index === 0 ? 'disabled' : null, 'aria-label': `Move ${svc.label} left`, onclick: () => { movePinnedService(svc.key, -1); ctx.reload(); } }, '←'),
            h('button', { class: 'btn sm', disabled: index === entries.length - 1 ? 'disabled' : null, 'aria-label': `Move ${svc.label} right`, onclick: () => { movePinnedService(svc.key, 1); ctx.reload(); } }, '→'),
            h('button', { class: 'btn sm danger', 'aria-label': `Remove ${svc.label} from favorites`, onclick: () => { setServicePinned(svc.key, false); ctx.reload(); } }, 'Remove'),
          ),
        );
      }))
    : h('div', { class: 'empty compact' }, h('div', { class: 'dim' }, 'No explicit favorites yet. The bottom bar currently follows service order.'));
  return h('div', { class: 'card' },
    h('h3', {}, 'Mobile bottom bar'),
    h('p', { class: 'dim settings-copy' }, 'Choose favorites on the service cards below, then arrange them here. Up to four appear around Home; the Calendar can take one of the spots.'),
    preview,
    h('div', { class: 'favorite-actions' },
      h('button', { class: 'btn sm primary', onclick: () => document.getElementById('settings-services')?.scrollIntoView({ behavior: 'smooth' }) }, 'Manage service favorites'),
      (() => {
        const on = isServicePinned(CALENDAR_PIN);
        return h('button', { class: 'btn sm', type: 'button', onclick: () => {
          const r = setServicePinned(CALENDAR_PIN, !on);
          const removed = r.removed && ctx.state.services.find((x) => x.key === r.removed);
          if (r.pinned) toast(`Calendar added to the bottom bar${removed ? ` (replaced ${removed.label})` : ''}`, 'success');
          ctx.reload();
        } }, on ? 'Remove Calendar' : (keys.length >= MAX_PINNED_SERVICES ? 'Add Calendar (replaces first)' : '+ Add Calendar'));
      })(),
    ),
  );
}

function openChangeServer(current) {
  const input = h('input', { class: 'input', type: 'url', inputmode: 'url', value: current || '', placeholder: 'https://arrcc.example.com', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const error = h('div', { class: 'dim', role: 'alert', 'aria-live': 'polite', style: { minHeight: '20px', marginTop: '8px' } });
  const save = async () => {
    try {
      const parsed = new URL(input.value.trim());
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Enter a valid http(s) server address without credentials.');
      closeModal();
      await changeServer(parsed.origin);
    } catch (e) { error.textContent = e.message; }
  };
  openModal({
    title: 'Change server',
    body: h('div', {}, h('p', { class: 'dim settings-copy' }, 'Use the same origin you open in Safari. You may be asked to sign in again.'), input, error),
    footer: h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: closeModal }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, 'Connect')),
  });
  requestAnimationFrame(() => input.focus());
}

async function hydrateMobileAppPanel(ctx) {
  const panel = document.getElementById('mobile-app-panel');
  if (!panel) return;
  const [appInfo, serverOrigin] = await Promise.all([getNativeAppInfo(), connectedServerOrigin()]);
  const build = ctx.state.config?.buildId || '—';
  const makeReport = () => diagnosticReport({ app: appInfo, serverOrigin, serverBuild: build, services: ctx.state.services });
  const actions = h('div', { class: 'settings-action-grid' },
    h('button', { class: 'btn sm primary', onclick: () => reloadInterface() }, 'Reload interface'),
    h('button', { class: 'btn sm', onclick: () => reloadInterface({ clearCaches: true }) }, 'Clear UI cache'),
    isNativeApp() ? h('button', { class: 'btn sm', onclick: () => openChangeServer(serverOrigin) }, 'Change server') : null,
    h('button', { class: 'btn sm', onclick: async () => { try { await copyDiagnosticReport(makeReport()); toast('Diagnostics copied', 'success'); } catch { toast('Could not copy diagnostics', 'error'); } } }, 'Copy diagnostics'),
    h('button', { class: 'btn sm', onclick: () => { clearClientLog(); toast('Local diagnostic log cleared', 'success'); hydrateMobileAppPanel(ctx); } }, 'Clear local log'),
  );
  mount(panel,
    h('h3', {}, appInfo.native ? 'Installed app' : 'Web app'),
    settingRow('Version', `${appInfo.version || '—'} (${appInfo.build || '—'})`),
    settingRow('App identifier', appInfo.id || '—'),
    settingRow('Connected server', serverOrigin || 'Local-only mode'),
    settingRow('Server build', String(build)),
    settingRow('Network', navigator.onLine ? h('span', { class: 'pill ok' }, 'Online') : h('span', { class: 'pill down' }, 'Offline')),
    settingRow('Local diagnostic events', String(readClientLog().length)),
    actions,
    h('p', { class: 'dim settings-copy' }, 'Copied diagnostics are redacted and stay on this device until you choose to share them. API keys, cookies, and Cloudflare secrets are never included.'),
  );
}

// ---- Passcode lock (native app only) -------------------------------------
// The lock screen, hashing and attempt throttling are native (AppLock.swift);
// this card toggles it, changes the passcode and picks the lock-after delay.
async function hydrateAppLockPanel() {
  const panel = document.getElementById('app-lock-panel');
  if (!panel) return;
  let status;
  try { status = await getLockStatus(); }
  catch (e) { mount(panel, h('h3', {}, 'Passcode lock'), h('div', { class: 'dim' }, lockErrorMessage(e))); return; }

  const toggle = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Require passcode' });
  toggle.checked = status.enabled;
  toggle.addEventListener('change', () => {
    toggle.checked = status.enabled; // reflect only after the modal succeeds
    if (status.enabled) openPasscodeModal('disable'); else openPasscodeModal('enable');
  });

  const timeout = h('select', { class: 'input', 'aria-label': 'Lock after', style: { width: 'auto' } },
    ...TIMEOUT_OPTIONS.map((m) => h('option', { value: String(m) }, timeoutLabel(m))));
  timeout.value = String(status.timeoutMinutes);
  timeout.disabled = !status.enabled;
  timeout.addEventListener('change', async () => {
    try { await setLockTimeout(Number(timeout.value)); toast(`Locks ${timeoutLabel(Number(timeout.value)).toLowerCase()} in the background`, 'success'); }
    catch (e) { toast(lockErrorMessage(e), 'error'); timeout.value = String(status.timeoutMinutes); }
  });

  // Face ID / Touch ID: offered once a passcode exists and the device has biometrics set up.
  const bioName = biometryLabel(status.biometryType);
  let bioRow = null;
  if (status.enabled && bioName) {
    const bio = h('input', { type: 'checkbox', role: 'switch', 'aria-label': `Unlock with ${bioName}` });
    bio.checked = status.biometricsEnabled;
    bio.addEventListener('change', async () => {
      const want = bio.checked;
      bio.checked = status.biometricsEnabled; // reflect only after success
      if (want) { openPasscodeModal('biometrics'); return; }
      try { await setBiometrics(false); toast(`${bioName} unlock is off`, 'success'); hydrateAppLockPanel(); }
      catch (e) { toast(lockErrorMessage(e), 'error'); }
    });
    bioRow = settingRow(`Unlock with ${bioName}`, h('span', { class: 'pw-toggle' }, bio));
  }

  mount(panel,
    h('h3', {}, 'Passcode lock'),
    settingRow('Require passcode', h('span', { class: 'pw-toggle' }, toggle)),
    bioRow,
    settingRow('Lock after', timeout),
    status.enabled ? h('div', { class: 'settings-action-grid' },
      h('button', { class: 'btn sm', type: 'button', onclick: () => openPasscodeModal('change') }, 'Change passcode'),
      h('button', { class: 'btn sm', type: 'button', onclick: async () => { try { await lockNow(); } catch (e) { toast(lockErrorMessage(e), 'error'); } } }, 'Lock now'),
    ) : null,
    h('p', { class: 'dim settings-copy' },
      status.enabled
        ? `The app asks for your passcode when it opens and after it has been in the background for the selected time. The screen is hidden in the app switcher.${status.biometricsEnabled && bioName ? ` ${bioName} is offered first; the passcode always works too. If ${bioName} changes on this device (for example a new face or finger), it switches off until you turn it on again here.` : ''}`
        : `Protect the app with a ${PASSCODE_LENGTH}-digit passcode. It is stored only on this device, in the iOS Keychain.`),
    h('p', { class: 'dim settings-copy' }, 'Forgot it? Deleting and reinstalling the app removes the passcode (you will need to reconnect to your server).'),
  );

  function openPasscodeModal(kind) {
    const error = h('div', { role: 'alert', 'aria-live': 'polite', style: { color: 'var(--red)', minHeight: '20px', fontSize: '13px' } });
    const digits = (label) => h('input', {
      class: 'input', type: 'password', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: kind === 'enable' ? 'new-password' : 'off',
      maxlength: String(PASSCODE_LENGTH), 'aria-label': label, placeholder: '••••••', style: { letterSpacing: '6px', fontSize: '20px', textAlign: 'center' },
      oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, PASSCODE_LENGTH); error.textContent = ''; },
    });
    const field = (label, input) => h('label', { style: { display: 'grid', gap: '6px', marginBottom: '12px' } }, h('span', { class: 'dim', style: { fontSize: '13px' } }, label), input);
    const current = kind === 'enable' ? null : digits('Current passcode');
    const next = kind === 'disable' || kind === 'biometrics' ? null : digits('New passcode');
    const confirm = kind === 'disable' || kind === 'biometrics' ? null : digits('Confirm new passcode');
    const pick = kind === 'enable' ? h('select', { class: 'input', 'aria-label': 'Lock after' }, ...TIMEOUT_OPTIONS.map((m) => h('option', { value: String(m) }, timeoutLabel(m)))) : null;
    if (pick) pick.value = String(status.timeoutMinutes);
    const bioTitle = biometryLabel(status.biometryType) || 'Face ID';
    const titles = { enable: 'Turn on passcode', disable: 'Turn off passcode', change: 'Change passcode', biometrics: `Turn on ${bioTitle}` };
    const labels = { enable: 'Turn on', disable: 'Turn off', change: 'Save', biometrics: 'Continue' };
    const submit = h('button', { class: `btn ${kind === 'disable' ? 'danger' : 'primary'}`, type: 'button' }, labels[kind]);

    const save = async () => {
      error.textContent = '';
      if (current && !isValidPasscode(current.value)) { error.textContent = `Enter your current ${PASSCODE_LENGTH}-digit passcode`; return; }
      if (next) { const problem = newPasscodeError(next.value, confirm.value); if (problem) { error.textContent = problem; return; } }
      submit.disabled = true;
      try {
        if (kind === 'enable') await enableLock(next.value, Number(pick.value));
        else if (kind === 'disable') await disableLock(current.value);
        else if (kind === 'biometrics') await setBiometrics(true, current.value);
        else await changeLockPasscode(current.value, next.value);
        closeModal();
        toast(kind === 'enable' ? 'Passcode lock is on' : kind === 'disable' ? 'Passcode lock is off' : kind === 'biometrics' ? `${bioTitle} unlock is on` : 'Passcode changed', 'success');
        hydrateAppLockPanel();
      } catch (e) {
        error.textContent = lockErrorMessage(e);
        if (current) current.value = '';
        submit.disabled = false;
      }
    };
    submit.onclick = save;
    const inputs = [current, next, confirm].filter(Boolean);
    inputs.forEach((el, i) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (inputs[i + 1] || submit).focus(); if (!inputs[i + 1]) save(); } }));

    openModal({
      title: titles[kind],
      body: h('div', {},
        kind === 'enable' ? h('p', { class: 'dim settings-copy', style: { marginTop: 0 } }, `Choose a ${PASSCODE_LENGTH}-digit passcode. There is no way to recover it except reinstalling the app.`) : null,
        kind === 'biometrics' ? h('p', { class: 'dim settings-copy', style: { marginTop: 0 } }, `Enter your passcode, then confirm with ${bioTitle}.`) : null,
        current ? field('Current passcode', current) : null,
        next ? field('New passcode', next) : null,
        confirm ? field('Confirm new passcode', confirm) : null,
        pick ? field('Lock after', pick) : null,
        error),
      footer: h('div', { class: 'modal-actions' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'), submit),
    });
    requestAnimationFrame(() => inputs[0]?.focus());
  }
}

async function hydrateLinksAdmin(ctx) {
  const panel = document.getElementById('links-admin');
  if (!panel) return;
  let links = [];
  try { links = await ctx.api.links(); } catch { /* ignore */ }
  const label = h('input', { class: 'input', placeholder: 'Label (e.g. Router)' });
  const url = h('input', { class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', placeholder: 'https://…' });
  const icon = h('input', { class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Icon URL (optional)' });
  const add = async () => {
    if (!label.value.trim() || !url.value.trim()) { toast('Label and URL required', 'error'); return; }
    try { await ctx.api.addLink({ label: label.value.trim(), url: url.value.trim(), icon: icon.value.trim() }); toast('Link added', 'success'); hydrateLinksAdmin(ctx); }
    catch (e) { toast(e.message, 'error'); }
  };
  const rows = links.map((l) => h('div', { class: 'setting-row' },
    h('span', {}, h('span', { style: { fontWeight: '700' } }, l.label), h('span', { class: 'dim', style: { marginLeft: '8px' } }, l.url)),
    h('button', { class: 'btn sm danger right', onclick: async () => { try { await ctx.api.removeLink(l.id); hydrateLinksAdmin(ctx); } catch (e) { toast(e.message, 'error'); } } }, 'Remove'),
  ));
  mount(panel,
    h('div', { class: 'pw-form', style: { marginBottom: '12px' } },
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, label, url, icon),
      h('button', { class: 'btn primary sm', style: { alignSelf: 'flex-start' }, onclick: add }, '+ Add link'),
    ),
    links.length ? h('div', {}, ...rows) : h('div', { class: 'dim' }, 'No links yet.'),
  );
}

async function hydrateLoginLog(ctx) {
  const panel = document.getElementById('loginlog-panel');
  if (!panel) return;
  let log = [];
  try { log = await ctx.api.loginLog(); } catch { /* ignore */ }
  if (!log.length) { mount(panel, h('div', { class: 'dim' }, 'No logins recorded yet.')); return; }
  mount(panel, h('div', { class: 'list', style: { maxHeight: '320px', overflowY: 'auto' } }, ...log.map((e) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '14px' } }, e.user),
      h('div', { class: 'meta-line', style: { marginTop: '2px' } },
        h('span', { class: 'dim' }, new Date(e.at).toLocaleString()),
        e.device ? h('span', {}, e.device) : null,
        e.ip ? h('span', { class: 'pill muted' }, e.ip) : null,
        e.mfa ? h('span', { class: 'pill muted' }, 'two-factor') : null,
        e.newDevice ? h('span', { class: 'pill warn' }, 'new browser') : null,
      ),
    ),
  ))));
}

function fmtUptime(sec) {
  sec = Math.max(0, Math.round(sec));
  const d = Math.floor(sec / 86400), h2 = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return [d ? `${d}d` : '', h2 ? `${h2}h` : '', m ? `${m}m` : '', `${s}s`].filter(Boolean).join(' ');
}

async function hydrateDiagnostics(ctx) {
  const panel = document.getElementById('diag-panel');
  if (!panel) return;
  let d;
  try { d = await ctx.api.diagnostics(); }
  catch (e) { mount(panel, h('div', { class: 'dim' }, `Diagnostics unavailable: ${e.message}`)); return; }
  const mb = (b) => `${(b / 1048576).toFixed(0)} MB`;
  const s = d.server || {};
  const rows = (d.requests || []).map((r) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '13px' } }, `${r.method} ${r.path}`),
      h('div', { class: 'meta-line', style: { marginTop: '2px' } },
        h('span', { class: `pill ${r.status >= 500 ? 'down' : r.status >= 400 ? 'warn' : 'ok'}` }, String(r.status)),
        h('span', {}, `${r.ms}ms`),
        h('span', { class: 'dim' }, new Date(r.t).toLocaleTimeString()),
      ),
    ),
  ));
  mount(panel,
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '10px' } },
      h('h3', { style: { margin: 0 } }, 'Server'),
      h('button', { class: 'btn sm', style: { marginLeft: 'auto' }, onclick: () => hydrateDiagnostics(ctx) }, '↻ Refresh'),
    ),
    settingRow('Uptime', fmtUptime(s.uptime)),
    settingRow('Node', s.node || '—'),
    settingRow('Memory (RSS / heap)', `${mb(s.rss || 0)} / ${mb(s.heapUsed || 0)}`),
    settingRow('Services', String(s.services ?? '—')),
    settingRow('Mode', s.mock ? 'Demo (mock)' : 'Live'),
    h('div', { class: 'section-title', style: { margin: '16px 0 8px' } }, `Recent requests (${rows.length})`),
    rows.length ? h('div', { class: 'list', style: { maxHeight: '360px', overflowY: 'auto' } }, ...rows) : h('div', { class: 'dim' }, 'No recent API requests'),
  );
}

function appearanceCard(root, ctx) {
  const theme = getTheme();
  const accent = getAccent();
  const themeBtn = (val, label) => h('button', {
    class: `btn sm hex-btn ${theme === val ? 'primary' : ''}`,
    onclick: () => { applyTheme(val); renderSettings(root, ctx); },
  }, label);
  const swatches = ACCENT_NAMES.map((name) => h('button', {
    class: `accent-swatch ${accent === name ? 'active' : ''}`,
    type: 'button',
    title: name[0].toUpperCase() + name.slice(1),
    'aria-label': `${name[0].toUpperCase() + name.slice(1)} accent`,
    'aria-pressed': accent === name ? 'true' : 'false',
    style: { '--swatch': `linear-gradient(135deg, ${ACCENTS[name][0]}, ${ACCENTS[name][1]})` },
    onclick: () => { applyAccent(name); renderSettings(root, ctx); },
  }));
  const gmode = globalMode();
  const viewBtn = (val, label) => h('button', {
    class: `btn sm hex-btn ${gmode === val ? 'primary' : ''}`,
    onclick: () => { setGlobalMode(val); renderSettings(root, ctx); },
  }, label);
  const density = getDensity();
  const densityBtn = (val, label) => h('button', {
    class: `btn sm hex-btn ${density === val ? 'primary' : ''}`,
    onclick: () => { setDensity(val); renderSettings(root, ctx); },
  }, label);
  return h('div', { class: 'card' },
    settingRow('Theme', h('span', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' } }, themeBtn('light', 'Light'), themeBtn('dark', 'Dark'), themeBtn('black', 'Black'))),
    (() => { const r = settingRow('Accent', h('span', { class: 'accent-row' }, ...swatches)); r.classList.add('accent-setting'); return r; })(),
    settingRow('Default view', h('span', { style: { display: 'flex', gap: '8px' } }, viewBtn('hex', 'Hexagon'), viewBtn('list', 'List'))),
    settingRow('Density', h('span', { style: { display: 'flex', gap: '8px' } }, ...DENSITIES.map((d) => densityBtn(d.id, d.label)))),
    settingRow('Showcase mode', h('span', { style: { display: 'flex', gap: '8px' } }, h('button', { class: `btn sm hex-btn ${showcaseEnabled() ? 'primary' : ''}`, type: 'button', 'aria-pressed': showcaseEnabled() ? 'true' : 'false', onclick: () => setShowcase(!showcaseEnabled()) }, showcaseEnabled() ? 'On' : 'Off'))),
    h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '8px' } }, 'Each page can override this with its own Hex/List toggle. Compact density tightens rows, tables and feeds. Showcase mode replaces server addresses, IPs, emails and people’s names on screen with made-up ones, for screenshots; nothing is changed on the server.'),
  );
}

function settingRow(label, value) {
  // Rows whose value holds buttons/inputs wrap as a whole (controls drop below
  // the label) instead of squeezing the controls until their text breaks.
  const controls = value && typeof value === 'object' && (value.matches?.('button, input, select') || value.querySelector?.('button, input, select'));
  return h('div', { class: `setting-row${controls ? ' has-controls' : ''}` },
    h('span', { class: 'dim' }, label),
    h('span', { class: 'right' }, breakable(value)),
  );
}

// Long unspaced strings (bundle IDs, URLs) wrap after '.' or '/' instead of
// mid-word on narrow screens.
function breakable(value) {
  if (typeof value !== 'string' || value.length < 20 || /\s/.test(value)) return value;
  const out = [];
  for (const part of value.split(/(?<=[./])/)) { if (out.length) out.push(h('wbr')); out.push(part); }
  return out;
}

// A placeholder card for sections that need the companion server (shown greyed
// in local mode).
function serverOnlyCard(what) {
  return h('div', { class: 'card server-only-card' },
    h('div', { class: 'dim', style: { lineHeight: '1.6' } },
      `${what} requires the companion server. Switch Connection mode to “Server” to use it.`),
  );
}

function parseCustomHeadersInput(value) {
  const text = String(value || '').trim();
  if (!text) return {};
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('Custom headers must be valid JSON'); }
  return normalizeCustomHeaders(parsed);
}
function formatCustomHeaders(value) {
  try { return Object.keys(value || {}).length ? JSON.stringify(value, null, 2) : ''; }
  catch { return ''; }
}

// Connection mode: Server (proxy through the backend) vs Local (talk directly to
// services from this device — currently Sonarr). In local mode a connection
// form is shown; server-only features are greyed out elsewhere.
function connectionModeCard(root, ctx) {
  const mode = getAppMode();
  const modeBtn = (val, label) => h('button', {
    class: `btn sm hex-btn ${mode === val ? 'primary' : ''}`,
    onclick: async () => { if (getAppMode() === val) return; setAppMode(val); await persistAppMode(val); location.reload(); },
  }, label);
  const rows = [
    settingRow('Connection mode', h('span', { style: { display: 'flex', gap: '8px' } }, modeBtn('server', 'Server'), modeBtn('local', 'Local only'))),
    h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '8px' } },
      mode === 'local'
        ? 'Local mode talks directly to your services from this device — no backend proxy. Enter each service below. Server-only features (system monitor, notifications, automation) are unavailable.'
        : 'Server mode routes everything through the Arr Command Center backend (API keys + Cloudflare Access injected server-side).'),
  ];
  if (mode === 'local') {
    rows.push(localConnectionsPanel(root, ctx));
    rows.push(encryptedBackupPanel(root, ctx));
  } else if (isNativeApp()) rows.push(h('div', { id: 'local-fallback-panel', class: 'local-fallback-panel' }, h('div', { class: 'dim' }, 'Loading local fallback status…')));
  return h('div', { class: 'card' }, ...rows);
}

// Generic local-connection manager: lists configured connections and provides
// a single add/edit form with a service-type picker. Covers every service type
// supported in local mode (all *arr + download/indexer/subtitle/analytics).

async function hydrateLocalFallbackPanel(ctx) {
  const panel = document.getElementById('local-fallback-panel');
  if (!panel) return;
  let snapshot = null;
  let metadata = null;
  try {
    snapshot = await loadLocalFallbackSnapshot();
    if (snapshot) metadata = fallbackMetadata(snapshot);
  } catch { snapshot = null; metadata = null; }

  const syncNow = async () => {
    mount(panel, h('div', { class: 'dim' }, 'Syncing server settings to this device…'));
    try {
      const payload = await ctx.api.exportLocalFallback();
      const next = createLocalFallbackSnapshot(payload, localStorage, {
        dashboardUser: ctx.state.config?.auth?.user,
      });
      const meta = await applyLocalFallbackSnapshotSecure(next, localStorage);
      await saveLocalFallbackSnapshot(next);
      toast(`Local fallback synced · ${meta.serviceCount} service${meta.serviceCount === 1 ? '' : 's'}`, 'success', 3200);
      await hydrateLocalFallbackPanel(ctx);
    } catch (e) {
      toast(e.message || 'Could not sync local fallback', 'error', 4200);
      await hydrateLocalFallbackPanel(ctx);
    }
  };

  const requestSync = () => confirmModal({
    title: metadata ? 'Replace local fallback?' : 'Create local fallback?',
    message: 'This copies supported service URLs, API keys, Cloudflare Access credentials, and safe interface preferences from the server to this device. Existing local connections will be replaced. The credentials remain inside the iOS app sandbox.',
    confirmLabel: metadata ? 'Replace fallback' : 'Sync to device',
    onConfirm: () => { syncNow(); },
  });

  const useNow = async () => {
    try {
      const saved = await loadLocalFallbackSnapshot();
      if (!saved) throw new Error('No local fallback has been synced');
      await applyLocalFallbackSnapshotSecure(saved, localStorage);
      setAppMode('local');
      await persistAppMode('local');
      location.reload();
    } catch (e) { toast(e.message || 'Could not activate local fallback', 'error'); }
  };

  const status = metadata
    ? h('span', { class: 'pill ok' }, `${metadata.serviceCount} synced`)
    : h('span', { class: 'pill muted' }, 'Not synced');
  const skipped = metadata && metadata.skipped && metadata.skipped.length
    ? h('details', { class: 'fallback-skipped' },
        h('summary', {}, `${metadata.skipped.length} service${metadata.skipped.length === 1 ? '' : 's'} skipped`),
        h('div', { class: 'dim', style: { marginTop: '6px' } }, ...metadata.skipped.map((item) => h('div', {}, `${item.label || item.key}: ${item.reason}`))))
    : null;

  mount(panel,
    h('div', { class: 'local-fallback-head' }, h('strong', {}, 'Local fallback'), status),
    h('p', { class: 'dim settings-copy' }, metadata
      ? `Last synced ${new Date(metadata.syncedAt).toLocaleString()}. If the server cannot be reached on a cold launch, the app will automatically open this saved local configuration.`
      : 'Save supported server connections on this device so the app can automatically enter local mode when the server or Docker container is unreachable.'),
    skipped,
    h('div', { class: 'settings-action-grid' },
      h('button', { class: 'btn sm primary', onclick: requestSync }, metadata ? 'Sync again' : 'Sync server to device'),
      metadata ? h('button', { class: 'btn sm', onclick: useNow }, 'Use local fallback now') : null,
    ),
    h('p', { class: 'dim settings-copy' }, 'Plex and services without a local-mode API key are skipped. Local mode cannot provide server-only system monitoring, notifications, or automation.'),
  );
}

// Encrypted, portable backup of local-mode connections + safe UI preferences.
// Export: passphrase-derived AES-GCM envelope downloaded as a .arrccbackup file.
// Import: decrypt + strictly validate, then require an explicit replace
// confirmation before overwriting the on-device connections/credentials.
function encryptedBackupPanel(root, ctx) {
  const conns = getConnections();
  const serviceCount = Object.keys(conns).length;

  const exportPass = h('input', { class: 'input', type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Passphrase (min 8 characters)' });
  const exportPass2 = h('input', { class: 'input', type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Confirm passphrase' });
  const status = h('div', { class: 'dim', style: { marginTop: '8px', minHeight: '18px' } });

  const setStatus = (message, kind) => {
    status.textContent = message || '';
    status.style.color = kind === 'error' ? 'var(--danger, #e5484d)' : '';
    status.style.marginTop = '8px';
    status.style.minHeight = '18px';
  };

  const doExport = async () => {
    const pass = exportPass.value;
    if (String(pass || '').length < 8) { setStatus('Passphrase must be at least 8 characters', 'error'); return; }
    if (pass !== exportPass2.value) { setStatus('Passphrases do not match', 'error'); return; }
    setStatus('Encrypting backup…');
    try {
      const payload = portableBackupPayload(localStorage, { dashboardUser: ctx.state.config?.auth?.user });
      const envelope = await encryptPortableBackup(payload, pass);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const a = h('a', { href: url, download: `arr-command-center-${stamp}.arrccbackup` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      exportPass.value = '';
      exportPass2.value = '';
      toast('Encrypted backup downloaded', 'success', 3200);
      setStatus(`Exported ${serviceCount} service${serviceCount === 1 ? '' : 's'}.`);
    } catch (error) {
      setStatus(error.message || 'Could not create backup', 'error');
    }
  };

  const fileInput = h('input', { type: 'file', accept: '.arrccbackup,application/json,.json', style: { display: 'none' } });
  const importPass = h('input', { class: 'input', type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Backup passphrase' });
  const importStatus = h('div', { class: 'dim', style: { marginTop: '8px', minHeight: '18px' } });
  const setImportStatus = (message, kind) => {
    importStatus.textContent = message || '';
    importStatus.style.color = kind === 'error' ? 'var(--danger, #e5484d)' : '';
    importStatus.style.marginTop = '8px';
    importStatus.style.minHeight = '18px';
  };

  const doImport = async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) { setImportStatus('Choose a .arrccbackup file first', 'error'); return; }
    if (String(importPass.value || '').length < 8) { setImportStatus('Enter the backup passphrase', 'error'); return; }
    if (file.size > 6_000_000) { setImportStatus('Backup file is too large', 'error'); return; }
    setImportStatus('Decrypting backup…');
    let decrypted;
    try {
      const text = await file.text();
      let envelope;
      try { envelope = JSON.parse(text); } catch { throw new Error('That file is not a valid ArrCC backup'); }
      decrypted = await decryptPortableBackup(envelope, importPass.value);
    } catch (error) {
      setImportStatus(error.message || 'Could not decrypt backup', 'error');
      return;
    }
    const count = Object.keys(decrypted.connections).length;
    confirmModal({
      title: 'Replace local connections?',
      message: `This will replace ALL local-mode connections and their stored credentials on this device with the ${count} service${count === 1 ? '' : 's'} from the backup, and overwrite matching interface preferences. This cannot be undone.`,
      confirmLabel: 'Replace connections',
      danger: true,
      onConfirm: async () => {
        try {
          const result = await applyPortableBackup(decrypted, localStorage);
          toast(`Imported ${result.serviceCount} service${result.serviceCount === 1 ? '' : 's'} from backup`, 'success', 3200);
          location.reload();
        } catch (error) {
          setImportStatus(error.message || 'Could not import backup', 'error');
        }
      },
    });
  };

  const fileLabel = h('span', { class: 'dim', style: { alignSelf: 'center' } }, 'No file selected');
  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileLabel.textContent = file ? file.name : 'No file selected';
    setImportStatus('');
  });

  return h('div', { style: { marginTop: '14px', borderTop: '1px dashed var(--border)', paddingTop: '12px' } },
    h('div', { style: { fontWeight: '700', marginBottom: '4px' } }, 'Encrypted backup'),
    h('p', { class: 'dim settings-copy' }, 'Export your local connections, credentials, and safe interface preferences into a passphrase-encrypted file (AES-256-GCM). Import it on another device to restore them. The passphrase is never stored — keep it safe, as the backup cannot be recovered without it.'),

    h('div', { style: { fontWeight: '600', margin: '10px 0 2px' } }, 'Export'),
    serviceCount === 0
      ? h('div', { class: 'dim' }, 'Add at least one local connection above to export a backup.')
      : h('div', {},
          field('Passphrase', exportPass),
          field('Confirm passphrase', exportPass2),
          h('button', { class: 'btn sm primary hex-btn', onclick: doExport }, 'Download encrypted backup'),
          status,
        ),

    h('div', { style: { fontWeight: '600', margin: '14px 0 2px' } }, 'Import'),
    h('div', {},
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', margin: '8px 0' } },
        h('button', { class: 'btn sm hex-btn', onclick: () => fileInput.click() }, 'Choose backup file'),
        fileLabel,
      ),
      fileInput,
      field('Passphrase', importPass),
      h('button', { class: 'btn sm danger hex-btn', onclick: doImport }, 'Decrypt & import'),
      importStatus,
    ),
  );
}

function localConnectionsPanel(root, ctx) {
  const defs = LOCAL_SERVICE_DEFS;


  const label = h('input', { class: 'input' });
  const localUrl = h('input', { class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const remoteUrl = h('input', { class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'https://remote.example.com (optional)' });
  const policy = h('select', { class: 'input' }, h('option', { value: 'auto' }, 'Auto (local, then remote)'), h('option', { value: 'local' }, 'Local only'), h('option', { value: 'remote' }, 'Remote only'));
  const customHeaders = h('textarea', { class: 'input', rows: '5', spellcheck: 'false', placeholder: '{ "X-Custom-Token": "value" }' });
  const key = h('input', { class: 'input', type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const username = h('input', { class: 'input', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Username' });
  const password = h('input', { class: 'input', type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Password' });
  const cfId = h('input', { class: 'input', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'CF-Access-Client-Id (optional)' });
  const cfSecret = h('input', { class: 'input', type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'CF-Access-Client-Secret (optional)' });
  const rpcPath = h('input', { class: 'input', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: DEFAULT_RPC_PATH });
  const status = h('div', { class: 'dim', style: { fontSize: '12px', minHeight: '16px', margin: '2px 0' } });
  const typeSel = h('select', { class: 'input' }, ...defs.map((d) => h('option', { value: d.type }, d.name)));

  const fill = (t) => {
    const d = localServiceDef(t) || defs[0];
    const c = getConnection(t) || {};
    label.value = c.label || d.name;
    localUrl.value = c.localUrl || c.baseUrl || '';
    localUrl.placeholder = d.urlPlaceholder;
    remoteUrl.value = c.remoteUrl || '';
    policy.value = c.connectionPolicy || 'auto';
    customHeaders.value = formatCustomHeaders(c.customHeaders);
    key.value = c.apiKey || '';
    key.placeholder = d.keyHint || `${d.name} API key`;
    username.value = c.username || '';
    password.value = c.password || '';
    cfId.value = c.cfClientId || '';
    cfSecret.value = c.cfClientSecret || '';
    rpcPath.value = c.rpcPath || '';
    status.textContent = '';
  };
  const selectType = (t) => { typeSel.value = t; fill(t); updateCredentialFields(); typeSel.scrollIntoView({ block: 'nearest' }); };
  typeSel.addEventListener('change', () => { fill(typeSel.value); updateCredentialFields(); });

  const collect = () => {
    const t = typeSel.value;
    const d = localServiceDef(t) || defs[0];
    return {
      type: t,
      label: (label.value || d.name).trim(),
      localUrl: (localUrl.value || '').trim().replace(/\/+$/, ''),
      remoteUrl: (remoteUrl.value || '').trim().replace(/\/+$/, ''),
      connectionPolicy: policy.value,
      apiKey: (key.value || '').trim(),
      username: (username.value || '').trim(),
      password: (password.value || '').trim(),
      cfClientId: (cfId.value || '').trim(),
      cfClientSecret: (cfSecret.value || '').trim(),
      customHeaders: parseCustomHeadersInput(customHeaders.value),
      ...(t === 'transmission' ? { rpcPath: normalizeRpcPath(rpcPath.value) } : {}),
    };
  };
  const credentialError = (c) => {
    if (c.type === 'transmission') return (!!c.username === !!c.password) ? '' : 'Enter both Transmission username and password, or leave both blank';
    if (c.type === 'deluge') return c.password ? '' : 'Deluge Web password is required';
    if (c.type === 'nzbget') return c.username && c.password ? '' : 'NZBGet username and password are required';
    if (c.type === 'flood') return c.username && c.password ? '' : 'Flood username and password are required';
    return hasRequiredCredentials(c.type, c) ? '' : 'API key is required';
  };
  const save = () => {
    let c;
    try { c = collect(); } catch (error) { status.textContent = error.message; return; }
    if (![c.localUrl, c.remoteUrl].some((value) => /^https?:\/\/.+/i.test(value))) { status.textContent = 'Enter at least one valid local or remote URL'; return; }
    const authError = credentialError(c);
    if (authError) { status.textContent = authError; return; }
    setConnection(c.type, c);
    location.reload();
  };
  const test = async () => {
    let c;
    try { c = collect(); } catch (error) { status.textContent = error.message; return; }
    if (![c.localUrl, c.remoteUrl].some((value) => /^https?:\/\/.+/i.test(value))) { status.textContent = 'Enter a local or remote URL first'; return; }
    const authError = credentialError(c);
    if (authError) { status.textContent = authError; return; }
    setConnection(c.type, c);
    status.textContent = 'Testing…';
    try {
      const r = await ctx.api.status();
      const s = r && r[c.type];
      status.textContent = s && s.ok ? `Connected${s.version ? ` · v${s.version}` : ''}` : `Failed: ${(s && s.error) || 'unreachable'}`;
    } catch (e) { status.textContent = `Failed: ${e.message}`; }
  };

  // Configured-connections list (live-rendered so Remove updates immediately).
  const listWrap = h('div', { class: 'local-conn-list' });
  const renderList = () => {
    const all = getConnections();
    const keys = Object.keys(all);
    mount(listWrap, keys.length
      ? h('div', { class: 'local-conn-rows' }, ...keys.map((k) => {
        const c = all[k];
        return h('div', { class: 'local-conn-row' },
          h('span', { class: 'local-conn-name' }, c.label || k),
          h('span', { class: 'pill muted' }, c.type),
          h('span', { class: 'dim local-conn-url' }, c.connectionPolicy === 'remote' ? (c.remoteUrl || c.localUrl) : (c.localUrl || c.remoteUrl)),
          h('span', { class: 'local-conn-actions' },
            h('button', { class: 'btn sm hex-btn', onclick: () => selectType(c.type) }, 'Edit'),
            h('button', { class: 'btn sm danger hex-btn', onclick: () => { removeConnection(k); location.reload(); } }, 'Remove'),
          ),
        );
      }))
      : h('div', { class: 'dim', style: { fontSize: '13px' } }, 'No services configured yet — add one below.'));
  };

  const field = (lbl, input) => h('label', { class: 'pw-field', style: { display: 'block', margin: '8px 0' } },
    h('span', { class: 'dim', style: { fontSize: '12px', display: 'block', marginBottom: '4px' } }, lbl), input);

  // Username/password only apply to a few download clients. Wrap each field so
  // we can show or hide it based on the selected service's credential mode.
  const keyField = field('API key (most services)', key);
  const keyHintEl = h('div', { class: 'dim', style: { fontSize: '11px', margin: '-2px 0 6px' } });
  const usernameField = field('Username', username);
  const passwordField = field('Password', password);
  const credentialHint = h('div', { class: 'dim', style: { fontSize: '11px', margin: '-2px 0 6px' } });
  const rpcPathField = h('div', {}, field('RPC path', rpcPath), h('div', { class: 'dim', style: { fontSize: '11px', margin: '-2px 0 6px' } }, 'Leave as /transmission/rpc unless Transmission’s rpc-url or your seedbox uses another path (e.g. /rpc).'));
  // Show username/password only for services whose def declares a credentialMode
  // (transmission = optional basic, deluge = password only, nzbget = basic).
  const updateCredentialFields = () => {
    const d = localServiceDef(typeSel.value) || defs[0];
    const mode = d.credentialMode || null;
    usernameField.style.display = (mode === 'basic' || mode === 'optional-basic') ? '' : 'none';
    passwordField.style.display = mode ? '' : 'none';
    credentialHint.style.display = mode ? '' : 'none';
    credentialHint.textContent = mode === 'optional-basic'
      ? 'Optional if Transmission RPC authentication is disabled — enter both or leave both blank.'
      : mode === 'password'
        ? 'Enter the Deluge Web password; Deluge does not use a username here.'
        : mode === 'basic'
          ? (d.type === 'flood' ? 'Use your Flood login username and password.' : 'Use the NZBGet ControlUsername and ControlPassword.')
          : '';
    keyField.style.display = (d.keyMode === 'none' || mode) ? 'none' : '';
    rpcPathField.style.display = d.type === 'transmission' ? '' : 'none';
    keyHintEl.textContent = d.keyMode === 'none' ? '' : d.keyMode === 'optional' ? 'Optional — only needed if the service has API authentication enabled.' : '';
  };

  fill(typeSel.value);
  updateCredentialFields();
  renderList();

  return h('div', { class: 'local-conn', style: { marginTop: '12px', borderTop: '1px solid var(--border)', paddingTop: '12px' } },
    h('div', { style: { fontWeight: '700', marginBottom: '6px' } }, 'Connected services'),
    listWrap,
    h('div', { style: { marginTop: '14px', borderTop: '1px dashed var(--border)', paddingTop: '12px' } },
      h('div', { style: { fontWeight: '700', marginBottom: '4px' } }, 'Add / edit a service'),
      field('Service', typeSel),
      field('Label', label),
      field('Local URL', localUrl),
      field('Remote URL', remoteUrl),
      field('Connection policy', policy),
      keyField,
      keyHintEl,
      usernameField,
      passwordField,
      credentialHint,
      rpcPathField,
      field('Cloudflare Access — Client Id', cfId),
      field('Cloudflare Access — Client Secret', cfSecret),
      field('Custom headers (JSON)', customHeaders),
      status,
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn sm primary hex-btn', onclick: save }, 'Save'),
        h('button', { class: 'btn sm hex-btn', onclick: test }, 'Test'),
      ),
    ),
  );
}


// System monitor: opt-in hexes (CPU/memory, per-disk, network) that attach to
// the Overview services honeycomb. Toggles persist in localStorage; the
// Overview reads them on its next render/refresh.
function systemMonitorCard(root, ctx) {
  const prefs = getSysmonPrefs();
  const toggleBtn = (key, on, label) => h('button', {
    class: `btn sm hex-btn ${prefs[key] === on ? 'primary' : ''}`,
    onclick: () => { setSysmonPrefs({ [key]: on }); renderSettings(root, ctx); },
  }, label);
  const onOff = (key) => h('span', { style: { display: 'flex', gap: '8px' } }, toggleBtn(key, false, 'Off'), toggleBtn(key, true, 'On'));
  const rows = [settingRow('System hexes', onOff('enabled'))];
  if (prefs.enabled) {
    rows.push(
      settingRow('CPU', onOff('cpu')),
      settingRow('Memory', onOff('memory')),
      settingRow('Disk usage', onOff('disk')),
    );
    if (prefs.disk) {
      rows.push(h('div', { class: 'setting-row', style: { alignItems: 'flex-start' } },
        h('span', { class: 'dim' }, 'Show disks'),
        h('span', { class: 'right' }, h('div', { id: 'sysmon-disks', class: 'sysmon-disks' }, h('div', { class: 'dim' }, 'Loading disks…'))),
      ));
    }
    rows.push(settingRow('Network usage', onOff('network')));
  }
  rows.push(h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '8px' } },
    'Host CPU and memory each get a hex with a live 60-second graph; disks and network throughput show as hexes attached to the Overview services. Choose which disks to show above; network throughput requires Linux.'));
  return h('div', { class: 'card' }, ...rows);
}

// Populate the "Show disks" checklist with the disks the server reports
// (auto-discovered mounts, or the configured system.disks). Selecting a subset
// persists to the system-monitor prefs; the Overview shows exactly those.
async function hydrateSystemMonitor(ctx) {
  const panel = document.getElementById('sysmon-disks');
  if (!panel) return;
  let sys;
  try { sys = await ctx.api.system(); }
  catch { mount(panel, h('div', { class: 'dim' }, 'Could not load disks')); return; }
  const disks = sys.disks || [];
  if (!disks.length) {
    mount(panel, h('div', { class: 'dim' }, sys.containerized
      ? 'No host disks are mounted into this Docker container. Bind each host disk individually and set SYSTEM_DISKS (see the Docker section in README).'
      : 'No disks detected'));
    return;
  }
  const prefs = getSysmonPrefs();
  const selected = new Set(disks.filter((d) => diskVisible(d.path, prefs)).map((d) => d.path));
  const rowFor = (d) => {
    const cb = h('input', { type: 'checkbox', checked: selected.has(d.path) });
    cb.addEventListener('change', () => {
      if (cb.checked) selected.add(d.path); else selected.delete(d.path);
      setSysmonPrefs({ diskPaths: [...selected] });
    });
    const meta = d.error
      ? h('span', { class: 'dim' }, d.error)
      : h('span', { class: 'dim' }, `${d.percent}% used · ${fmtBytes(d.free)} free`);
    return h('label', { class: 'sysmon-disk' }, cb, h('span', { class: 'sysmon-disk-path' }, d.path), meta);
  };
  mount(panel, ...disks.map(rowFor));
}

// Queue Cleaner + Hunting, split into tabs (elongated-hexagon inputs preserved
// via .pw-form inside automationUI).
function hydrateAutomation() {
  const panel = document.getElementById('automation-panel');
  if (!panel) return;
  const body = h('div', {});
  const bar = tabs(body, [
    { id: 'cleaner', label: 'Queue Cleaner', render: (c) => renderQueueCleaner(c) },
    { id: 'hunting', label: 'Hunting', render: (c) => renderHunting(c) },
  ], 'tabs-automation');
  mount(panel, bar, body);
}

// Renders the Web Push (mobile notifications) controls into #push-panel.
async function hydrateNotifications(ctx) {
  const panel = document.getElementById('push-panel');
  if (!panel) return;

  const render = async () => {
    let st;
    try { st = await push.getStatus(); }
    catch { st = { supported: false }; }

    const rows = [];

    if (!st.supported) {
      const insecure = st.secure === false;
      rows.push(h('p', { class: 'dim', style: { margin: 0, lineHeight: '1.6' } },
        insecure
          ? 'Push notifications require a secure connection (HTTPS). This dashboard is currently loaded over an insecure connection, so the browser disables the Push API. Access it over https:// (this is also why it doesn’t work on iPhone over a local IP address).'
          : 'This browser doesn’t support Web Push notifications. On iPhone/iPad, use Safari on iOS 16.4 or later.'));
      mount(panel, ...rows);
      return;
    }

    // iOS requires the app be installed to the Home Screen before push works.
    if (st.ios && !st.standalone) {
      rows.push(h('div', { class: 'setting-row' },
        h('span', { class: 'dim' }, 'Status'),
        h('span', { class: 'right' }, h('span', { class: 'pill warn' }, 'Add to Home Screen first')),
      ));
      rows.push(h('p', { class: 'dim', style: { margin: '8px 0 0', lineHeight: '1.6' } },
        'On iOS, push notifications only work after you install this dashboard: tap the ',
        h('strong', {}, 'Share'), ' button in Safari, choose ', h('strong', {}, '“Add to Home Screen”'),
        ', then open the app from the new icon and return here to enable notifications.'));
      mount(panel, ...rows);
      return;
    }

    const subscribed = st.subscribed && st.permission === 'granted';
    const statusPill = st.permission === 'denied'
      ? h('span', { class: 'pill down' }, 'Blocked in browser settings')
      : subscribed ? h('span', { class: 'pill ok' }, 'Enabled') : h('span', { class: 'pill muted' }, 'Off');

    rows.push(settingRow('Push notifications', statusPill));

    const btnWrap = h('div', { class: 'meta-line', style: { marginTop: '12px' } });

    if (st.permission === 'denied') {
      btnWrap.appendChild(h('span', { class: 'dim' }, 'Notifications are blocked. Re-enable them for this site in your browser/OS settings, then refresh.'));
    } else if (subscribed) {
      // Self-heal: re-register this browser's current subscription with the
      // server so a rotated/expired endpoint (the usual "worked once then
      // stopped" cause) is repaired without the user doing anything.
      push.sync().catch(() => {});
      btnWrap.appendChild(h('button', {
        class: 'btn sm', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Disabling…';
          try { await push.disable(); toast('Notifications disabled', 'success'); }
          catch (err) { toast(err.message, 'error'); }
          render();
        },
      }, 'Disable'));
      btnWrap.appendChild(h('button', {
        class: 'btn sm primary', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Sending…';
          try {
            await push.sync(); // make sure the server has this device before testing
            const r = await push.sendTest();
            if (r.sent > 0) toast(`Test sent to ${r.sent} device${r.sent === 1 ? '' : 's'}${r.pruned ? ` (${r.pruned} stale removed)` : ''}`, 'success');
            else toast('No devices are registered on the server. Try Disable then Enable to re-register this device.', 'error');
          } catch (err) { toast(err.message, 'error'); }
          b.disabled = false; b.textContent = 'Send test';
        },
      }, 'Send test'));
    } else {
      btnWrap.appendChild(h('button', {
        class: 'btn sm primary', onclick: () => confirmModal({
          title: 'Enable notifications?',
          message: 'Arr Command Center will ask this device for notification permission. Alerts can include download failures, completed imports, and request updates based on the categories selected below. You can disable them here at any time.',
          confirmLabel: 'Continue',
          onConfirm: async () => {
            try { await push.enable(); toast('Notifications enabled', 'success'); }
            catch (err) { toast(err.message, 'error'); }
            render();
          },
        }),
      }, 'Enable notifications'));
    }
    rows.push(btnWrap);

    rows.push(h('p', { class: 'dim', style: { margin: '12px 0 0', lineHeight: '1.6' } },
      'Get push alerts on this device for downloads and requests, even when the app is closed. ',
      st.ios ? 'Delivered through Apple Push on iOS.' : 'Delivered through your browser’s push service.'));

    // Per-category toggles: which notification types are sent to mobile.
    const prefsWrap = h('div', { style: { marginTop: '16px' } },
      h('div', { class: 'setting-row' }, h('span', { class: 'dim' }, 'Notify me about'), h('span', {})),
      h('div', { class: 'dim', id: 'push-prefs-list', style: { fontSize: '13px' } }, 'Loading…'),
    );
    rows.push(prefsWrap);

    mount(panel, ...rows);

    // Load + render the category toggles (independent of subscription state so
    // you can set preferences before enabling).
    try {
      const { categories, prefs } = await push.getPrefs();
      const list = document.getElementById('push-prefs-list');
      if (list) {
        clear(list);
        categories.forEach((c) => {
          const cb = h('input', { type: 'checkbox', role: 'switch', checked: prefs[c.id] !== false ? 'checked' : null });
          cb.addEventListener('change', async () => {
            try { await push.setPrefs({ [c.id]: cb.checked }); toast(`${c.label}: ${cb.checked ? 'on' : 'off'}`, 'success'); }
            catch (e) { toast(e.message, 'error'); cb.checked = !cb.checked; }
          });
          list.appendChild(h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0' } }, cb, c.label));
        });
      }
    } catch { /* prefs unavailable */ }
  };

  render();
}

const SERVICE_TYPE_OPTIONS = ['sonarr', 'radarr', 'lidarr', 'readarr', 'bindery', 'listenarr', 'overseerr', 'sabnzbd', 'tautulli', 'prowlarr', 'bazarr', 'qbittorrent', 'transmission', 'deluge', 'nzbget', 'flood', 'jellyfin', 'emby', 'audiobookshelf', 'autobrr', 'maintainerr', 'tdarr', 'indexer', 'plex', 'portainer', 'glances', 'pihole', 'adguard', 'syncthing', 'navidrome', 'pulsarr', 'whisparr', 'truenas', 'unraid', 'unpackerr', 'speedtest'];
// Where to find the API key / what auth each newer integration expects.
const SERVICE_KEY_HINTS = {
  autobrr: 'Autobrr → Settings → API keys (sent as X-API-Token).',
  listenarr: 'Listenarr → Settings → General → API key (default port 4545). Listenarr is pre-1.0 beta, so some screens may change.',
  audiobookshelf: 'Audiobookshelf → Settings → API Keys (v2.26+), or your user API token.',
  tdarr: 'Only needed if Tdarr server auth is enabled (Tools → API Keys).',
  truenas: 'TrueNAS 25.04+ → your user → API Keys. Use an https:// URL: TrueNAS revokes keys sent over plain http. A read-only service account is enough.',
  unraid: 'Unraid 7.2+ → Settings → Management Access → API Keys. A key with the Viewer role is enough.',
  portainer: 'Portainer → My account → Access tokens (sent as X-API-Key). Arr Command Center only reads from Portainer.',
  syncthing: 'Syncthing → Actions → Settings → General → API Key.',
  pulsarr: 'Pulsarr → System → API keys (sent as X-API-Key).',
  unpackerr: 'Unpackerr v1+ → Settings → Web server → API keys. Give the key the queue and history read permissions (plus queue write to retry). Older versions without the web UI aren’t supported.',
  speedtest: 'Speedtest Tracker → Admin → API tokens. “Read results” is enough; add “Run speedtest” to start tests from here.',
  whisparr: 'Whisparr v2 → Settings → General → API Key.',
  maintainerr: 'Maintainerr has no API authentication; leave blank. Keep it off the public internet and rely on ACC’s own login.',
};

function field(label, control, hint) {
  return h('label', { class: 'pw-field' },
    h('span', { class: 'pw-field-label' }, label),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } }, control, hint ? h('span', { class: 'dim', style: { fontSize: '11px' } }, hint) : null),
  );
}

// Add or edit a service; writes to config.json via the guarded endpoint.
function openServiceForm(root, ctx, existingKey, existing) {
  const isNew = !existingKey;
  const keyInput = h('input', { class: 'input', value: existingKey || '', placeholder: 'e.g. sonarr4k', disabled: isNew ? null : 'disabled' });
  const label = h('input', { class: 'input', value: (existing && existing.label) || '' });
  const typeSel = h('select', { class: 'input' }, ...SERVICE_TYPE_OPTIONS.map((t) => h('option', { value: t, selected: existing && existing.type === t ? 'selected' : null }, t)));
  const baseUrl = h('input', { class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', placeholder: existing && existing.configured ? '•••• (leave blank to keep)' : 'https://sonarr.example.com' });
  const webUrl = h('input', { class: 'input', type: 'url', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', placeholder: existing && existing.hasWebUrl ? '•••• (leave blank to keep)' : 'Only if different, e.g. https://sonarr.example.com' });
  const apiKey = h('input', { class: 'input', type: 'password', placeholder: existing && existing.configured ? '•••• (leave blank to keep)' : 'API key' });
  const username = h('input', { class: 'input', placeholder: 'WebUI username' });
  const password = h('input', { class: 'input', type: 'password', placeholder: existing && existing.type === 'qbittorrent' ? '•••• (leave blank to keep)' : 'WebUI password' });
  const cfId = h('input', { class: 'input', placeholder: existing && existing.hasCloudflareAccess ? '•••• (leave blank to keep)' : 'CF-Access-Client-Id (optional)' });
  const cfSecret = h('input', { class: 'input', type: 'password', placeholder: existing && existing.hasCloudflareAccess ? '•••• (leave blank to keep)' : 'CF-Access-Client-Secret (optional)' });
  const customHeaders = h('textarea', { class: 'input', rows: '5', spellcheck: 'false', placeholder: existing && existing.hasCustomHeaders ? '•••• (leave blank to keep; enter {} to clear)' : '{ "X-Custom-Token": "value" }' });
  const rpcPath = h('input', { class: 'input', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: DEFAULT_RPC_PATH, value: (existing && existing.rpcPath && existing.rpcPath !== DEFAULT_RPC_PATH) ? existing.rpcPath : '' });
  const rpcPathWrap = h('div', {}, field('RPC path', rpcPath, 'Leave as /transmission/rpc unless Transmission’s rpc-url or your seedbox uses another path (e.g. /rpc).'));
  const enabled = h('input', { type: 'checkbox', role: 'switch', checked: (existing ? existing : { }) && (!existing || existing.enabled !== false) ? 'checked' : null });

  const credentialTypes = new Set(['qbittorrent', 'transmission', 'deluge', 'nzbget', 'flood', 'glances', 'pihole', 'adguard', 'navidrome']);
  const apiKeyHint = h('span', {});
  const apiKeyWrap = h('div', {}, field('API key', apiKey, apiKeyHint));
  const maintainerrWarn = h('div', { class: 'dim', style: { fontSize: '12px', margin: '4px 0 8px', color: 'var(--amber)' } },
    'Maintainerr has no API authentication. Anyone who can reach its URL can control it, so keep it on your LAN/VPN.');
  const usernameWrap = h('div', {}, field('Username', username));
  const passwordWrap = h('div', {}, field('Password', password));
  const credentialHint = h('div', { class: 'dim', style: { fontSize: '11px', marginTop: '-4px' } });
  const loginCreds = h('div', {}, usernameWrap, passwordWrap, credentialHint);
  const updateCredentialFields = () => {
    const type = typeSel.value;
    loginCreds.style.display = credentialTypes.has(type) ? '' : 'none';
    usernameWrap.style.display = (type === 'deluge' || type === 'pihole') ? 'none' : '';
    credentialHint.textContent = type === 'qbittorrent'
      ? 'Only needed for qBittorrent versions without an API key; prefer an API key.'
      : type === 'transmission'
        ? 'Optional if Transmission RPC authentication is disabled.'
        : type === 'deluge'
          ? 'Enter the Deluge Web password; Deluge does not use a username here.'
          : type === 'flood'
            ? 'Use your Flood login username and password; ACC signs in and keeps the session server-side.'
            : type === 'glances' ? 'Only if Glances runs with --password.'
            : type === 'pihole' ? 'Pi-hole v6 web password or an app password (Settings → Web interface / API). Leave blank if none is set.'
            : type === 'adguard' ? 'Your AdGuard Home login.'
            : type === 'navidrome' ? 'A Navidrome user. ACC sends a salted token, never the password itself.'
            : 'Use NZBGet ControlUsername and ControlPassword.';
    apiKeyWrap.style.display = (type === 'maintainerr' || ['transmission', 'deluge', 'nzbget', 'flood', 'glances', 'pihole', 'adguard', 'navidrome'].includes(type)) ? 'none' : '';
    apiKeyHint.textContent = SERVICE_KEY_HINTS[type] || 'Required for API-key services.';
    maintainerrWarn.style.display = type === 'maintainerr' ? '' : 'none';
    rpcPathWrap.style.display = type === 'transmission' ? '' : 'none';
  };
  typeSel.addEventListener('change', updateCredentialFields);
  updateCredentialFields();

  const save = async () => {
    const key = (existingKey || keyInput.value || '').trim();
    if (!key || !/^[a-z0-9_-]{1,40}$/i.test(key)) { toast('Enter a valid key (letters, numbers, - or _)', 'error'); return; }
    const service = {
      label: label.value.trim() || key,
      type: typeSel.value,
      enabled: enabled.checked,
      baseUrl: baseUrl.value.trim(),
      apiKey: apiKey.value.trim(),
    };
    if (webUrl.value.trim()) service.webUrl = webUrl.value.trim();
    if (username.value.trim()) service.username = username.value.trim();
    if (password.value.trim()) service.password = password.value.trim();
    if (typeSel.value === 'transmission') {
      try { service.rpcPath = normalizeRpcPath(rpcPath.value); } catch (error) { toast(error.message, 'error'); return; }
    }
    if (cfId.value.trim() || cfSecret.value.trim()) service.cloudflareAccess = { clientId: cfId.value.trim(), clientSecret: cfSecret.value.trim() };
    if (customHeaders.value.trim()) {
      try { service.customHeaders = parseCustomHeadersInput(customHeaders.value); }
      catch (error) { toast(error.message, 'error'); return; }
    }
    try {
      await ctx.api.saveService(key, service);
      ctx.state.config = await ctx.api.config();
      ctx.state.services = Object.values(ctx.state.config.services || {});
      toast(`Saved ${service.label}`, 'success');
      closeModal();
      ctx.reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = () => confirmModal({
    title: 'Remove service', message: `Remove "${(existing && existing.label) || existingKey}" from config.json?`, confirmLabel: 'Remove', danger: true,
    onConfirm: async () => {
      try {
        await ctx.api.deleteService(existingKey);
        ctx.state.config = await ctx.api.config();
        ctx.state.services = Object.values(ctx.state.config.services || {});
        toast('Removed', 'success'); closeModal(); ctx.reload();
      } catch (e) { toast(e.message, 'error'); }
    },
  });

  const body = h('div', { class: 'pw-form' },
    field('Key', keyInput, isNew ? 'Unique id used in the URL (#/<key>). Run multiple instances of a type by giving each its own key, e.g. sonarr and sonarr-anime. Cannot change later.' : 'Fixed'),
    field('Label', label),
    field('Type', typeSel),
    field('URL', baseUrl),
    field('Browser URL', webUrl, 'Optional. The address you open this app at in a browser, if it differs from the URL above (used by Open in … links).'),
    apiKeyWrap,
    maintainerrWarn,
    loginCreds,
    rpcPathWrap,
    field('CF Access ID', cfId),
    field('CF Access secret', cfSecret),
    field('Custom headers (JSON)', customHeaders, 'Cloudflare Access headers remain managed by the dedicated fields above and cannot be overridden.'),
    field('Enabled', h('span', { class: 'pw-toggle' }, enabled)),
    h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '4px' } }, 'Saved to config.json on the server. Secrets are never sent back to the browser.'),
  );
  const footer = h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'space-between', width: '100%' } },
    isNew ? h('span', {}) : h('button', { class: 'btn danger sm', onclick: remove }, 'Remove'),
    h('div', { style: { display: 'flex', gap: '10px' } },
      h('button', { class: 'btn', onclick: closeModal }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: save }, isNew ? 'Add service' : 'Save'),
    ),
  );
  openModal({ title: isNew ? 'Add service' : `Edit ${(existing && existing.label) || existingKey}`, body, footer, wide: true });
}

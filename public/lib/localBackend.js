// Client-side "local backend": when the app is in local (direct) mode this
// intercepts its own /api/* requests so the entire existing UI keeps working
// without a server. It synthesizes /api/config and /api/status from the local
// connection store, maps /api/proxy/<key>/... to a direct request against the
// configured service (auth injected on-device), and returns empty/disabled
// responses for endpoints that inherently need the companion server.
//
// Cross-origin direct calls to services would hit CORS from the WebView, so in
// local mode those specific calls are routed through the native CapacitorHttp
// plugin (which makes the request natively, bypassing CORS). We deliberately do
// NOT enable CapacitorHttp globally: doing so patches window.fetch to use a
// native cookie jar, which breaks server mode's Cloudflare Access cookie (the
// CF_Authorization cookie set on WebView navigation isn't sent by native HTTP,
// so /api/auth/* gets 302'd to the Access login). Keeping the global fetch
// native-free preserves cookie sharing for server mode; only local-mode direct
// service calls opt into native HTTP here.
import { isLocalMode, getConnections, buildDirectRequestCandidates } from './connections.js';
import { hasRequiredCredentials } from './serviceKinds.js';

let _origFetch = null;
const activeBases = new Map();

// ---- Local/remote fallback reachability --------------------------------
// In auto mode a service's local URL is tried before its remote URL. Away
// from home a LAN address often never answers, and a native request has no
// timeout of its own (CapacitorHttp's iOS default is 600 s), so the fallback
// to the remote URL could stall for minutes. Before using any candidate that
// isn't the last one, check that its origin answers at all (any HTTP status
// counts) within a few seconds. Results are cached briefly and cleared when
// the network changes or the app returns to the foreground.
export const REACH_PROBE_TIMEOUT_MS = 4000;
export const REACH_TTL_MS = 30000;
const reachCache = new Map(); // origin -> { ok, at }

export function resetReachability() { reachCache.clear(); }
export function markUnreachable(baseUrl, now = Date.now()) { reachCache.set(originOf(baseUrl), { ok: false, at: now }); }

function originOf(baseUrl) { try { return new URL(baseUrl).origin; } catch { return String(baseUrl || ''); } }

// Resolves true if the origin returned any HTTP response before the timeout.
// No credentials are sent: the probe only needs to know the host answers.
async function rawProbe(baseUrl, timeoutMs = REACH_PROBE_TIMEOUT_MS) {
  const url = `${originOf(baseUrl)}/`;
  const http = nativeHttp();
  if (http) {
    try { await http.request({ url, method: 'GET', headers: {}, connectTimeout: timeoutMs, readTimeout: timeoutMs, disableRedirects: true }); return true; }
    catch { return false; }
  }
  if (!_origFetch) return true; // nothing to probe with; let the request decide
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    // no-cors: an opaque response still proves the host answered.
    await _origFetch(url, { method: 'GET', mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: controller ? controller.signal : undefined });
    return true;
  } catch { return false; }
  finally { if (timer) clearTimeout(timer); }
}

export async function probeReachable(baseUrl, { probe = rawProbe, now = Date.now() } = {}) {
  const origin = originOf(baseUrl);
  const hit = reachCache.get(origin);
  if (hit && now - hit.at < REACH_TTL_MS) return hit.ok;
  const ok = !!(await probe(baseUrl));
  reachCache.set(origin, { ok, at: now });
  return ok;
}

// Drop candidates (except the last) whose origin doesn't answer quickly. The
// last candidate is always kept so its own error reaches the caller.
export async function reachableCandidates(requests, { policy = 'auto', probe, now } = {}) {
  if (policy !== 'auto' || requests.length < 2) return requests;
  const out = [];
  for (let i = 0; i < requests.length; i += 1) {
    const last = i === requests.length - 1;
    if (last || await probeReachable(requests[i].baseUrl, { probe, now })) out.push(requests[i]);
  }
  return out;
}

// Native HTTP plugin accessor (present only in the Capacitor app). Used to make
// cross-origin direct service calls without tripping CORS.
function nativeHttp() {
  try {
    const cap = (typeof window !== 'undefined') && window.Capacitor;
    const p = cap && (cap.Plugins && cap.Plugins.CapacitorHttp);
    return (p && typeof p.request === 'function') ? p : null;
  } catch (e) { return null; }
}

// Perform a cross-origin service request. In the native app use CapacitorHttp
// (CORS-free); otherwise fall back to the ordinary fetch (web/PWA, same-origin
// or CORS-enabled services). Returns a standard Response so callers are agnostic.
async function directFetch(url, opts = {}) {
  const http = nativeHttp();
  // These requests carry service credentials (API key headers/query, Basic,
  // Cloudflare Access). Never follow redirects, so a redirecting service
  // can't collect them on another host.
  if (!http) return _origFetch(url, { redirect: 'manual', ...opts });
  const method = (opts.method || 'GET').toUpperCase();
  const headers = opts.headers || {};
  let data;
  if (opts.body !== undefined && opts.body !== null) {
    const ct = (headers['content-type'] || headers['Content-Type'] || '').toLowerCase();
    if (typeof opts.body === 'string' && ct.includes('application/json')) {
      try { data = JSON.parse(opts.body); } catch { data = opts.body; }
    } else {
      data = opts.body;
    }
  }
  try {
    const res = await http.request({ url, method, headers, data, disableRedirects: true });
    const body = (typeof res.data === 'string') ? res.data : JSON.stringify(res.data);
    const respHeaders = res.headers || {};
    // Normalize a content-type so downstream JSON parsing works.
    if (!respHeaders['content-type'] && !respHeaders['Content-Type'] && typeof res.data !== 'string') {
      respHeaders['content-type'] = 'application/json';
    }
    return new Response(body, { status: res.status || 200, headers: respHeaders });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e && e.message) || 'Network error' }), { status: 502, headers: { 'content-type': 'application/json' } });
  }
}
const directTransmissionSessions = new Map();
const directDelugeSessions = new Map();
const directFloodSessions = new Map();
const directSessionKey = (conn, baseUrl) => `${conn.key}@${baseUrl}`;

async function directDelugeLogin(conn, request) {
  const headers = { ...request.headers, 'content-type': 'application/json', accept: 'application/json' };
  delete headers.Cookie;
  const response = await directFetch(`${request.baseUrl}/json`, {
    method: 'POST', headers, credentials: 'include',
    body: JSON.stringify({ method: 'auth.login', params: [conn.password || ''], id: 1 }),
  });
  const data = await response.clone().json().catch(() => null);
  if (!response.ok || data?.error || data?.result !== true) throw new Error(data?.error?.message || 'Deluge login failed (check password)');
  const setCookie = response.headers.get('set-cookie') || '';
  const match = /(?:^|[;,]\s*)_session_id=([^;,]+)/i.exec(setCookie);
  return match ? match[1] : '';
}

async function directFloodLogin(conn, request) {
  const headers = { ...request.headers, 'content-type': 'application/json', accept: 'application/json' };
  delete headers.Cookie;
  const response = await directFetch(`${request.baseUrl}/api/auth/authenticate`, {
    method: 'POST', headers, credentials: 'include',
    body: JSON.stringify({ username: conn.username || '', password: conn.password || '' }),
  });
  if (response.status === 401) throw new Error('Flood login failed (check username and password)');
  if (!response.ok) throw new Error(`Flood login failed (HTTP ${response.status})`);
  const match = /(?:^|[;,]\s*)jwt=([^;,]+)/i.exec(response.headers.get('set-cookie') || '');
  // Browser local mode can't read Set-Cookie; the cookie jar holds it instead.
  return match ? match[1] : '';
}

async function directServiceFetch(conn, request, opts = {}) {
  const key = directSessionKey(conn, request.baseUrl);
  if (conn.type === 'transmission') {
    const run = (sessionId) => directFetch(request.url, {
      ...opts,
      headers: { ...(opts.headers || {}), ...(sessionId ? { 'X-Transmission-Session-Id': sessionId } : {}) },
    });
    let response = await run(directTransmissionSessions.get(key) || '');
    if (response.status === 409) {
      const next = response.headers.get('x-transmission-session-id') || '';
      if (next) directTransmissionSessions.set(key, next);
      if (next) response = await run(next);
    }
    return response;
  }
  if (conn.type === 'deluge') {
    let cookie;
    if (directDelugeSessions.has(key)) cookie = directDelugeSessions.get(key);
    else { cookie = await directDelugeLogin(conn, request); directDelugeSessions.set(key, cookie); }
    const run = (value) => {
      const headers = { ...(opts.headers || {}) };
      // Cookie is a forbidden browser header, but CapacitorHttp accepts it.
      // Browser local mode relies on credentials:include and the cookie jar.
      if (value && nativeHttp()) headers.Cookie = `_session_id=${value}`;
      return directFetch(request.url, { ...opts, headers, credentials: 'include' });
    };
    let response = await run(cookie);
    let data = await response.clone().json().catch(() => null);
    if (Number(data?.error?.code) === 1) {
      cookie = await directDelugeLogin(conn, request);
      directDelugeSessions.set(key, cookie);
      response = await run(cookie);
    }
    return response;
  }
  if (conn.type === 'flood') {
    const key = directSessionKey(conn, request.baseUrl);
    const run = (value) => {
      const headers = { ...(opts.headers || {}) };
      if (value && nativeHttp()) headers.Cookie = `jwt=${value}`;
      return directFetch(request.url, { ...opts, headers, credentials: 'include' });
    };
    if (!directFloodSessions.has(key)) directFloodSessions.set(key, await directFloodLogin(conn, request));
    let response = await run(directFloodSessions.get(key));
    if (response.status === 401) {
      directFloodSessions.set(key, await directFloodLogin(conn, request));
      response = await run(directFloodSessions.get(key));
    }
    return response;
  }
  return directFetch(request.url, opts);
}

let _installed = false;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

// Synthesize the /api/config payload from local connections (matches the shape
// the server's publicConfig() returns).
export function synthConfig(connections) {
  const services = {};
  for (const [key, c] of Object.entries(connections || {})) {

    services[key] = {
      key: key,
      label: c.label || key,
      type: c.type,
      hasCloudflareAccess: !!(c.cfClientId && c.cfClientSecret),
      configured: !!c.baseUrl && hasRequiredCredentials(c.type, c),
      sample: false,
      embed: false,
      embedUrl: undefined,
    };
  }
  return { mock: false, local: true, services: services, auth: { plexEnabled: false, user: null } };
}

// Categorize a local /api path (pure — used for routing and tests).
export function classifyLocalPath(pathname) {
  if (pathname === '/api/config') return 'config';
  if (pathname === '/api/version') return 'version';
  if (pathname === '/api/status') return 'status';
  if (pathname.startsWith('/api/status/')) return 'status-one';
  if (pathname.startsWith('/api/proxy/')) return 'proxy';
  if (pathname === '/api/operations') return 'operations';
  if (pathname === '/api/links' || pathname.startsWith('/api/links/')) return 'links';
  if (pathname === '/api/login-log') return 'empty-array';
  if (pathname.startsWith('/api/config/service')) return 'config-write';
  // Features that require the host/companion server.
  if (pathname === '/api/system'
    || pathname === '/api/diagnostics'
    || pathname.startsWith('/api/plex/')
    || pathname.startsWith('/api/push/')
    || pathname.startsWith('/api/automation')
    || pathname.startsWith('/api/truenas/')
    || pathname.startsWith('/api/trash/')
    || pathname.startsWith('/api/insights/')
    || pathname === '/api/activity'
    || pathname === '/api/config-history'
    || pathname.startsWith('/api/calendar/feed')
    || pathname.startsWith('/api/discover/')
    || pathname.startsWith('/api/backups/')
    || pathname.startsWith('/api/webhooks')
    || pathname.startsWith('/api/setup/')
    || pathname.startsWith('/api/account')
    || pathname.startsWith('/api/indexer/')
    || pathname.startsWith('/api/disks/')
    || pathname.startsWith('/api/space/')
    || pathname === '/api/recap'
    || pathname.startsWith('/api/self-backup')
    || pathname.startsWith('/api/media/')
    || pathname.startsWith('/api/doctor')
    || pathname.startsWith('/api/compat')
    || pathname.startsWith('/api/digest')
    || pathname.startsWith('/api/bot')
    || pathname.startsWith('/api/library-count/')
    || pathname.startsWith('/api/library/')
    || pathname === '/api/live' || pathname.startsWith('/api/live/')) return 'server-only';
  return 'passthrough';
}

// Per-type health endpoint for status pings.
const PORTAINER_ACTION = /^api\/endpoints\/\d+\/docker\/containers\/[A-Za-z0-9_.-]{1,128}\/(start|stop|restart)$/;
export function localWriteBlock(type, method, subPath, body) {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return null;
  if (type === 'portainer' && !(m === 'POST' && PORTAINER_ACTION.test(subPath))) return 'Only start, stop and restart are allowed for Portainer';
  if (type === 'unraid') {
    let q = '';
    try { q = JSON.parse(typeof body === 'string' ? body : '').query || ''; } catch { q = ''; }
    if (m !== 'POST' || subPath.replace(/\/+$/, '') !== 'graphql' || !q || /\b(mutation|subscription)\b/i.test(q.replace(/#[^\n]*/g, '').replace(/"(?:\\.|[^"\\])*"/g, '""'))) return 'Only read queries are allowed for Unraid';
  }
  return null;
}

export function statusPath(type) {
  switch (type) {
    case 'lidarr': case 'readarr': case 'bindery': return 'api/v1/system/status';
    case 'listenarr': return 'api/v1/system/info';
    case 'overseerr': return 'api/v1/status';
    case 'prowlarr': return 'api/v1/system/status';
    case 'sabnzbd': return 'api?mode=version&output=json';
    case 'tautulli': return 'api/v2?cmd=status';
    case 'bazarr': return 'api/system/status';
    case 'qbittorrent': return 'api/v2/app/version';
    case 'jellyfin': case 'emby': return 'System/Info';
    case 'flood': return 'api/client/connection-test';
    case 'audiobookshelf': return 'status';
    case 'autobrr': return 'api/config';
    case 'maintainerr': return 'api/app/status';
    case 'tdarr': return 'api/v2/status';
    case 'transmission': return 'transmission/rpc';
    case 'deluge': return 'json';
    case 'nzbget': return 'jsonrpc';
    case 'indexer': return 'api?t=caps&o=json';
    case 'portainer': return 'api/system/status';
    case 'glances': return 'api/4/version';
    case 'adguard': return 'control/status';
    case 'syncthing': return 'rest/system/version';
    case 'pulsarr': return 'v1/approval/stats';
    case 'unpackerr': return 'api/stats';
    case 'speedtest': return 'api/v1/results/latest';
    case 'unraid': return 'graphql';
    default: return 'api/v3/system/status'; // sonarr / radarr
  }
}

async function pingConnection(conn) {
  const started = Date.now();
  try {
    const requests = await reachableCandidates(
      buildDirectRequestCandidates(`/api/proxy/${conn.key}/${statusPath(conn.type)}`, conn, { preferredBaseUrl: activeBases.get(conn.key) }),
      { policy: conn.connectionPolicy },
    );
    const rpc = conn.type === 'transmission'
      ? { method: 'POST', body: JSON.stringify({ method: 'session-get', arguments: {} }) }
      : conn.type === 'deluge'
        ? { method: 'POST', body: JSON.stringify({ method: 'web.connected', params: [], id: 1 }) }
        : conn.type === 'nzbget'
          ? { method: 'POST', body: JSON.stringify({ method: 'version', params: [], id: 1 }) }
          : conn.type === 'unraid'
            ? { method: 'POST', body: JSON.stringify({ query: '{ online info { versions { core { unraid } } } }' }) }
            : {};
    let r; let used;
    for (const request of requests) {
      const opts = { ...rpc, headers: { accept: 'application/json', ...request.headers } };
      if (rpc.body) opts.headers['content-type'] = 'application/json';
      try { r = await directServiceFetch(conn, request, opts); }
      catch { r = new Response('', { status: 502 }); }
      if (r.status !== 502 && r.status !== 504) { used = request.baseUrl; break; }
      markUnreachable(request.baseUrl);
    }
    if (!r) r = new Response('', { status: 502 });
    if (used) activeBases.set(conn.key, used);
    let data; let version; let rpcError;
    try {
      data = await r.clone().json();
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { /* plain string */ } }
      if (typeof data === 'string' && conn.type === 'glances') data = { version: data };
      if (conn.type === 'unraid') { if (!data || !data.data || data.data.online !== true) rpcError = (data && data.errors && data.errors[0] && data.errors[0].message) || 'Unraid API error'; else data = { version: data.data.info && data.data.info.versions && data.data.info.versions.core && data.data.info.versions.core.unraid }; }
      version = data && (data.serverVersion || data.version || data.Version || data.arguments?.version || (conn.type === 'nzbget' ? data.result : undefined) || data.data?.version);
      if (conn.type === 'transmission' && data.result !== 'success') rpcError = data.result || 'Transmission RPC error';
      if (conn.type === 'deluge' && (data.error || data.result !== true)) rpcError = data.error?.message || 'Deluge Web is not connected to a daemon';
      if (conn.type === 'nzbget' && data.error) rpcError = data.error.message || 'NZBGet RPC error';
      if (conn.type === 'flood' && data.isConnected !== true) rpcError = 'Flood is not connected to its torrent client';
    } catch { /* non-json */ }
    const ok = r.ok && !rpcError;
    const error = ok ? undefined : (r.status === 401 || r.status === 403) ? 'Auth / access denied' : rpcError || `HTTP ${r.status}`;
    return { label: conn.label || conn.key, type: conn.type, ok, status: r.status, ms: Date.now() - started, version, error };
  } catch (e) {
    return { label: conn.label || conn.key, type: conn.type, ok: false, status: 0, ms: Date.now() - started, error: (e && e.message) || 'unreachable' };
  }
}

function reqMethod(input, init) {
  if (init && init.method) return String(init.method).toUpperCase();
  if (input && typeof input === 'object' && input.method) return String(input.method).toUpperCase();
  return 'GET';
}
function headerVal(h, name) {
  if (!h) return null;
  if (typeof h.get === 'function') return h.get(name);
  return h[name] || h[name.toLowerCase()] || null;
}

async function handleLocal(u, input, init) {
  const pathname = u.pathname;
  const kind = classifyLocalPath(pathname);
  const conns = getConnections();

  if (kind === 'config') return json(synthConfig(conns));
  if (kind === 'version') return json({ version: 'local', startedAt: Date.now() });
  if (kind === 'status') {
    const entries = await Promise.all(Object.values(conns).map(async (c) => [c.key, await pingConnection(c)]));
    return json(Object.fromEntries(entries));
  }
  if (kind === 'status-one') {
    const key = pathname.split('/')[3];
    const c = conns[key];
    return c ? json(await pingConnection(c)) : json({ error: 'Unknown service' }, 404);
  }
  if (kind === 'proxy') {
    const key = pathname.split('/')[3];
    const c = conns[key];
    if (!c) return json({ error: `No local connection for “${key}”. Add it in Settings.` }, 502);
    // Same write limits as the server proxy: Portainer only start/stop/restart,
    // Unraid only GraphQL queries.
    const blocked = localWriteBlock(c.type, reqMethod(input, init), pathname.split('/').slice(4).join('/'), (init && init.body) || (typeof input === 'object' && input && input.body) || null);
    if (blocked) return json({ error: blocked }, 405);
    const requests = await reachableCandidates(
      buildDirectRequestCandidates(pathname + u.search, c, { preferredBaseUrl: activeBases.get(key) }),
      { policy: c.connectionPolicy },
    );
    const src = init || (typeof input === 'object' ? input : null);
    let last = null;
    for (const request of requests) {
      const opts = { method: reqMethod(input, init), headers: { ...request.headers } };
      if (src) {
        const ct = headerVal(src.headers, 'content-type'); if (ct) opts.headers['content-type'] = ct;
        const acc = headerVal(src.headers, 'accept'); if (acc) opts.headers['accept'] = acc;
        if (src.body !== undefined && src.body !== null) opts.body = src.body;
      }
      try { last = await directServiceFetch(c, request, opts); }
      catch { last = new Response(JSON.stringify({ error: 'Network error' }), { status: 502, headers: { 'content-type': 'application/json' } }); }
      if (last.status !== 502 && last.status !== 504) { activeBases.set(key, request.baseUrl); return last; }
      if (c.connectionPolicy !== 'auto') return last;
      markUnreachable(request.baseUrl);
    }
    return last || json({ error: 'No local or remote URL configured' }, 502);
  }
  if (kind === 'operations') {
    return json({ summary: { total: 0, critical: 0, warning: 0, health: 0, missing: 0 }, inbox: [], seerr: [], seerrSummary: { requests: 0, pending: 0, issues: 0 }, activity: [] });
  }
  if (kind === 'links' || kind === 'empty-array') return json([]);
  if (kind === 'config-write') return json({ error: 'Editing services is not available in local mode' }, 400);
  if (kind === 'server-only') return json({ error: 'This feature requires the companion server', serverOnly: true }, 501);
  // passthrough — shouldn't normally happen for /api in local mode
  return _origFetch(input, init);
}

// Wrap window.fetch. In server mode it's a straight pass-through; in local mode
// it services /api/* requests locally. Non-/api requests always pass through.
export function installLocalBackend() {
  if (_installed || typeof window === 'undefined' || !window.fetch) return;
  _installed = true;
  _origFetch = window.fetch.bind(window);
  // A network change (Wi-Fi <-> cellular, VPN up/down) or returning to the
  // app can change which URL works, so re-check reachability.
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('online', resetReachability);
    window.addEventListener('offline', resetReachability);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resetReachability(); });
  }
  window.fetch = function (input, init) {
    try {
      if (isLocalMode()) {
        const raw = typeof input === 'string' ? input : (input && input.url) || '';
        if (raw) {
          const u = new URL(raw, (typeof location !== 'undefined' ? location.href : 'http://localhost/'));
          if (u.pathname.startsWith('/api/')) return handleLocal(u, input, init);
        }
      }
    } catch (e) { /* fall through to network */ }
    return _origFetch(input, init);
  };
}

// Self-install on import (no-op off-DOM / in server mode).
installLocalBackend();

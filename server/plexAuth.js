// Optional "Sign in with Plex" gate for the whole dashboard.
// Uses Plex's OAuth PIN flow entirely server-side, so the Plex auth token never
// touches the browser. On success the browser receives a signed, HttpOnly session
// cookie. Access can be restricted to an allowlist of Plex usernames/emails.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.js';
import { writeFileAtomic } from './store.js';
import { createRoleDirectory } from './roles.js';
import { createAuthLimiter } from './authGuard.js';
import { createSessions, checkTotp, newSecret, otpauthUrl, newRecoveryCodes, useRecoveryCode, describeAgent } from './twoFactor.js';
import { rpIdFor, registrationOptions, authenticationOptions, verifyRegistration, verifyAuthentication } from './webauthn.js';
import { mediaServerSignIn } from './proxy.js';
import { oidcSettings, createOidcClient, newSecret as randomToken, pkceChallenge, roleFromGroups } from './oidc.js';
import { providerOf, accountKey, accountLabel, mediaServerSettings, mediaServerRole, PROVIDER_LABEL } from './signInProviders.js';

const PLEX_API = 'https://plex.tv/api/v2';
const COOKIE = 'acc_session';
const MFA_COOKIE = 'acc_mfa';
const DEVICE_COOKIE = 'acc_device';
const DEVICES_NS = 'signInDevices';
const DEVICE_DAYS = 400; // the longest browsers keep a cookie
const TF_NS = 'twoFactor';
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
const STATE_FILE = 'auth-state.json';

// Persist a stable Plex client identifier + session secret across restarts.
// Lives in the data directory (a mounted volume in Docker): the app root is not
// writable by the container's non-root user, so state written there was lost on
// every rebuild — signing everyone out and registering a new Plex "device".
// A legacy <root>/.auth-state.json is migrated so existing sessions survive.
function loadState(root, dataDir) {
  const file = path.join(dataDir, STATE_FILE);
  const read = (f) => { try { const s = JSON.parse(fs.readFileSync(f, 'utf8')); return s && s.clientId && s.sessionSecret ? s : null; } catch { return null; } };
  let state = read(file);
  if (state) return state;
  const legacy = read(path.join(root, '.auth-state.json'));
  state = legacy || { clientId: crypto.randomUUID(), sessionSecret: crypto.randomBytes(32).toString('hex') };
  try {
    writeFileAtomic(file, JSON.stringify(state, null, 2));
    if (legacy) console.log(`[auth] migrated sign-in state to ${file}`);
  } catch (e) {
    console.warn(`[auth] could not persist sign-in state to ${file} (${e.message}); sessions will reset on restart. Mount a writable data volume or set SESSION_SECRET.`);
  }
  return state;
}

function getCookie(req, name) {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) {
      try { return decodeURIComponent(v.join('=')); } catch { return null; }
    }
  }
  return null;
}

function plexHeaders(clientId, product) {
  return {
    'X-Plex-Product': product,
    'X-Plex-Client-Identifier': clientId,
    'X-Plex-Version': '1.0',
    Accept: 'application/json',
  };
}

export function createPlexAuth(cfg, { root, publicDir, dataDir = path.join(root, 'data'), authStore = store, onNewDevice = () => {} }) {
  const pcfg = (cfg.auth && cfg.auth.plex) || {};
  // Sign-in methods: Plex, Jellyfin, Emby (their own accounts) and OIDC. Any
  // of them turns accounts on; sessions, roles and two-factor work the same.
  const plexEnabled = !!pcfg.enabled;
  const media = { jellyfin: mediaServerSettings(cfg, 'jellyfin'), emby: mediaServerSettings(cfg, 'emby') };
  const oidc = oidcSettings(cfg);
  const providerOn = { plex: plexEnabled, jellyfin: media.jellyfin.enabled && !!media.jellyfin.service, emby: media.emby.enabled && !!media.emby.service, oidc: oidc.ready };
  const enabled = Object.values(providerOn).some(Boolean);
  for (const kind of ['jellyfin', 'emby']) if (media[kind].enabled && !media[kind].service) console.warn(`[auth] Sign in with ${PROVIDER_LABEL[kind]} is on, but there's no ${PROVIDER_LABEL[kind]} service${cfg.auth[kind].service ? ` called "${cfg.auth[kind].service}"` : ''} to check passwords with. It stays off.`);
  if (oidc.enabled && !oidc.ready) console.warn('[auth] Sign in with OIDC is on, but auth.oidc needs an issuer (https://…) and a clientId. It stays off.');
  const oidcName = oidc.name;
  // "Mum (Jellyfin)", with the name as the account itself spells it.
  const labelOf = (id) => {
    const p = providerOf(id);
    if (p === 'plex') return accountLabel(id);
    const r = acctGet(id);
    return r && r.name ? `${r.name} (${p === 'oidc' ? oidcName : PROVIDER_LABEL[p]})` : accountLabel(id, { oidcName });
  };
  const product = pcfg.product || 'Arr Command Center';
  const allowed = (pcfg.allowedUsers || []).map((u) => String(u).toLowerCase().trim()).filter(Boolean);
  const roles = createRoleDirectory(cfg, authStore);
  const ttlSeconds = (pcfg.sessionDays || (cfg.auth && cfg.auth.sessionDays) || 30) * 86400;
  const secureCookies = !!pcfg.secureCookies || !!(cfg.auth && cfg.auth.secureCookies) || process.env.SECURE_COOKIES === 'true';
  const allowAny = !!pcfg.allowAnyPlexUser || process.env.PLEX_ALLOW_ANY === 'true';

  // Fail-closed by default: an empty allowlist denies all logins unless the
  // operator explicitly opts into open access.
  const managedCount = () => { const l = typeof authStore.get === 'function' ? authStore.get('plexUsers', []) : []; return Array.isArray(l) ? l.length : 0; };
  if (plexEnabled && !allowed.length && !allowAny && !managedCount()) {
    console.warn('[auth] Plex auth is ENABLED but the allowlist is EMPTY and allowAnyPlexUser is false — all logins will be DENIED. Add auth.plex.allowedUsers, or set auth.plex.allowAnyPlexUser: true to allow any Plex account.');
  } else if (plexEnabled && allowAny && !allowed.length) {
    console.warn('[auth] Plex auth is ENABLED with allowAnyPlexUser=true — ANY Plex account can sign in. Set auth.plex.allowedUsers to restrict access.');
    if (!managedCount()) console.warn('[auth] No admin is listed, so every signed-in Plex user is an admin. Add yourself as an admin in Settings → Users & roles (or auth.plex.allowedUsers) to apply roles.');
  }

  const state = loadState(root, dataDir);
  const clientId = pcfg.clientId || state.clientId;
  const secret = process.env.SESSION_SECRET || pcfg.sessionSecret || state.sessionSecret;

  // Sessions and two-factor records live in the auth store; a write-only store
  // (some tests) gets an in-memory stand-in for them.
  const mem = {};
  const kv = typeof authStore.get === 'function' ? authStore : { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; return v; } };
  const sessions = createSessions(kv, { ttlMs: ttlSeconds * 1000 });
  // Two-factor records: { [user]: { secret, enabledAt, lastStep, recovery: [hash], pending: { secret, at } } }
  const tfKey = (u) => String(u || '').toLowerCase();
  const tfGet = (u) => ((kv.get(TF_NS, {}) || {})[tfKey(u)]) || {};
  const tfSet = (u, v) => { const all = { ...(kv.get(TF_NS, {}) || {}) }; if (v) all[tfKey(u)] = v; else delete all[tfKey(u)]; kv.set(TF_NS, all); };
  // Two-factor is on when there's an authenticator app or at least one passkey.
  const tfOn = (u) => { const r = tfGet(u); return !!r.secret || !!(r.passkeys && r.passkeys.length); };
  // Each account that signed in: { provider, name, email, emailVerified,
  // admin, groups, mediaUserId, plexId, lastSignIn }. Roles from a media
  // server's administrators or OIDC groups come from here, and other apps
  // (Seerr requests) find the person by it.
  const ACCOUNTS_NS = 'signInAccounts';
  const acctGet = (id) => ((kv.get(ACCOUNTS_NS, {}) || {})[tfKey(id)]) || null;
  const acctSet = (id, rec) => { const all = { ...(kv.get(ACCOUNTS_NS, {}) || {}) }; all[tfKey(id)] = rec; kv.set(ACCOUNTS_NS, all); };
  const lc = (v) => String(v || '').toLowerCase();
  // The role of an account right now, or null. `candidate` is an account
  // record that isn't saved yet (a sign-in being checked).
  function roleFor(id, email, candidate = null) {
    const p = providerOf(id);
    if (!providerOn[p]) return null;
    if (p === 'plex') return roles.lookup(id, email);
    const acct = candidate || acctGet(id);
    const verifiedEmail = acct && acct.email && (acct.emailVerified || (p === 'oidc' && oidc.trustEmail)) ? acct.email : '';
    // A listed entry wins: the account itself, or (OIDC) its verified email.
    const listed = roles.explicit(id, verifiedEmail);
    if (listed) return listed;
    return methodRole(p, acct, verifiedEmail);
  }
  // The role an unlisted Jellyfin, Emby or OIDC account gets from its own
  // sign-in method (the server's administrators, groups, "anyone").
  function methodRole(p, acct, verifiedEmail) {
    if (!acct) return null;
    if (p === 'oidc') {
      if (oidc.admins.length && [acct.name, verifiedEmail].filter(Boolean).map(lc).some((x) => oidc.admins.includes(x))) return 'admin';
      return roleFromGroups(acct.groups, oidc) || (oidc.allowAnyUser ? oidc.defaultRole : null);
    }
    return mediaServerRole(acct, media[p]);
  }
  const VERIFY_MS = 10 * 60000; // how long "confirm it's you" lasts
  const rpIdOf = (req) => rpIdFor(req.headers.host);
  const passkeyView = (p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt || null, synced: !!p.synced, rpId: p.rpId });
  // A passkey response: check it against the user's own passkeys for this site.
  function checkPasskey(u, credential, challenge, rpId) {
    const rec = tfGet(u);
    const stored = (rec.passkeys || []).find((x) => credential && x.id === credential.id && x.rpId === rpId);
    if (!stored) throw new Error('That passkey isn’t set up for this account on this site');
    const r = verifyAuthentication({ credential, challenge, rpId, stored });
    tfSet(u, { ...rec, passkeys: rec.passkeys.map((x) => (x.id === stored.id ? { ...x, signCount: r.signCount, lastUsedAt: Date.now() } : x)) });
    return stored;
  }
  const codeLimiter = createAuthLimiter({ maxFailures: 5, windowMs: 15 * 60000, baseLockMs: 5 * 60000 });
  // Plex sign-ins waiting for a two-factor code: nonce -> { uname, email, token, exp, tries }
  const pendingMfa = new Map();

  function sign(username, email, sid) {
    const payload = Buffer.from(JSON.stringify({ u: username, ...(email ? { e: email } : {}), ...(sid ? { s: sid } : {}), exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verify(token) {
    if (!token) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const a = Buffer.from(sig); const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const { u, e, s, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
      if (!exp || exp < Math.floor(Date.now() / 1000)) return null;
      return u ? { username: u, email: e || '', sid: s || null } : null;
    } catch { return null; }
  }

  function plainCookie(name, value, maxAge, cookiePath) {
    const age = Math.max(0, Math.floor(Number(maxAge) || 0));
    return [`${name}=${encodeURIComponent(value)}`, `Path=${cookiePath}`, 'HttpOnly', 'SameSite=Lax', `Max-Age=${age}`, ...(secureCookies ? ['Secure'] : [])].join('; ');
  }
  function sessionCookie(value, maxAge) {
    const age = Math.max(0, Math.floor(Number(maxAge) || 0));
    // Native launches enter from capacitor://localhost, which is cross-site to
    // the HTTPS server. Lax includes this cookie on that safe top-level GET,
    // while still withholding it from cross-site POST/fetch requests. Expires
    // complements Max-Age for persistent-cookie compatibility in WKWebView.
    const expires = age > 0 ? new Date(Date.now() + age * 1000) : new Date(0);
    const parts = [
      `${COOKIE}=${encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${age}`,
      `Expires=${expires.toUTCString()}`,
    ];
    if (secureCookies) parts.push('Secure');
    return parts.join('; ');
  }

  // Allowed = has a role (config allowlist, a Settings-managed user, or
  // allowAnyPlexUser). Empty lists fail closed unless allowAnyPlexUser.
  function isAllowed(user) { return roles.isAllowed(user.username, user.email); }
  // Re-checked on every request, so removing a user or changing a role takes
  // effect immediately instead of when the session cookie expires.
  // Cookies from before the session list have no id. Each one is tied to one
  // stored session the first time it's seen (so a page's parallel requests
  // don't each start a session) and after that works only while that session
  // exists, so signing it out ends the old cookie too.
  const LEGACY_NS = 'sessionsLegacy';
  const legacyId = (raw) => crypto.createHash('sha256').update(String(raw)).digest('base64url').slice(0, 32);
  function legacySession(raw, user, req) {
    const map = { ...(kv.get(LEGACY_NS, {}) || {}) };
    const id = legacyId(raw);
    if (map[id]) return sessions.get(map[id].sid) ? map[id].sid : null;
    const cutoff = Date.now() - ttlSeconds * 1000;
    for (const [k, v] of Object.entries(map)) if (!v || v.at < cutoff) delete map[k];
    const sid = sessions.create(user.username, { ip: clientIp(req), ua: req.headers['user-agent'] || '' });
    map[id] = { sid, at: Date.now() };
    kv.set(LEGACY_NS, map);
    return sid;
  }

  // Each cookie names a stored session; signing out a session (or the
  // account) removes it, which ends that cookie at once. Old cookies are
  // upgraded (above), except for accounts with two-factor on, which must
  // sign in again.
  function sessionUser(req) {
    const s = verify(getCookie(req, COOKIE));
    if (!s) return null;
    const role = roleFor(s.username, s.email);
    if (!role) return null;
    if (s.sid) {
      const rec = sessions.get(s.sid);
      if (!rec || rec.user.toLowerCase() !== s.username.toLowerCase()) return null;
      return { ...s, role, session: rec };
    }
    if (tfOn(s.username)) return null;
    const sid = legacySession(getCookie(req, COOKIE), s, req);
    return sid ? { ...s, role, sid, session: sessions.get(sid), upgrade: true } : null;
  }

  // ---- New-device sign-in alerts ----
  // Each browser gets a long-lived random device cookie (only its hash is
  // stored). A sign-in from a browser the account hasn't used before calls
  // onNewDevice, unless it's the account's first browser. Browsers that are
  // already signed in are remembered as they're used, so the ones signed in
  // before this existed don't set off an alert later.
  const deviceRaw = (req) => { const v = getCookie(req, DEVICE_COOKIE); return v && /^[\w-]{20,64}$/.test(v) ? v : null; };
  const deviceHash = (raw) => crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 32);
  const deviceCookie = (raw) => plainCookie(DEVICE_COOKIE, raw, DEVICE_DAYS * 86400, '/');
  const devGet = (u) => { const r = ((kv.get(DEVICES_NS, {}) || {})[tfKey(u)]) || {}; return { alerts: r.alerts !== false, devices: Array.isArray(r.devices) ? r.devices : [] }; };
  const devSet = (u, v) => { const all = { ...(kv.get(DEVICES_NS, {}) || {}) }; all[tfKey(u)] = v; kv.set(DEVICES_NS, all); };
  // Remember this browser for the account. Returns true when a sign-in
  // from it should alert.
  function noteDevice(u, raw, req, signIn = false) {
    const rec = devGet(u); const id = deviceHash(raw); const now = Date.now();
    const known = rec.devices.find((d) => d.id === id);
    if (known) {
      if (now - known.lastSeen > 86400000) { known.lastSeen = now; known.ip = clientIp(req); known.name = describeAgent(req.headers['user-agent']); devSet(u, rec); }
      return false;
    }
    const first = rec.devices.length === 0;
    rec.devices = [...rec.devices, { id, name: describeAgent(req.headers['user-agent']), firstSeen: now, lastSeen: now, ip: clientIp(req) }]
      .sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 20);
    devSet(u, rec);
    return signIn && !first && rec.alerts;
  }

  // Finish a sign-in: keep a Plex token server-side (Plex sign-ins only),
  // note the account, log it, start a session. A sign-in with two-factor
  // counts as "confirm it's you" for 10 minutes.
  function completeSignIn(req, res, { uname, email, token, mfa, provider = 'plex', account = null }, extraCookies = []) {
    if (provider === 'plex' && token) { try { authStore.set('plex', { token, user: uname, at: Date.now() }); } catch { /* best effort */ } }
    try { acctSet(uname, { ...(account || {}), provider, name: (account && account.name) || uname, email: email || (account && account.email) || '', emailVerified: provider === 'plex' ? !!email : !!(account && account.emailVerified), lastSignIn: Date.now() }); } catch { /* best effort */ }
    const ua = req.headers['user-agent'] || '';
    let raw = deviceRaw(req); const deviceCookies = [];
    if (!raw) { raw = crypto.randomBytes(18).toString('base64url'); deviceCookies.push(deviceCookie(raw)); }
    let newDevice = false;
    try { newDevice = noteDevice(uname, raw, req, true); } catch { /* best effort */ }
    try { authStore.push('loginLog', { user: uname, provider, at: Date.now(), ip: clientIp(req), ua, device: describeAgent(ua), ...(mfa ? { mfa: true } : {}), ...(newDevice ? { newDevice: true } : {}) }); } catch { /* best effort */ }
    const sid = sessions.create(uname, { ip: clientIp(req), ua, mfa, verifiedAt: mfa ? Date.now() : null });
    res.setHeader('Set-Cookie', [sessionCookie(sign(uname, email, sid), ttlSeconds), ...extraCookies, ...deviceCookies]);
    if (newDevice) {
      try { onNewDevice({ user: uname, label: labelOf(uname), email, role: roleFor(uname, email), device: describeAgent(ua), ip: clientIp(req), at: Date.now(), mfa: !!mfa }); } catch { /* never block a sign-in */ }
    }
    return sid;
  }

  // ---- Router: /api/auth/* ----
  const router = express.Router();
  router.use(express.json());

  router.get('/me', (req, res) => {
    const s = enabled ? sessionUser(req) : null;
    res.json({ enabled, user: s ? s.username : null, label: s ? labelOf(s.username) : null, provider: s ? providerOf(s.username) : null, role: enabled ? (s ? s.role : null) : 'admin' });
  });

  // ---- Which sign-in methods are on (the sign-in page) ----
  router.get('/methods', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      plex: providerOn.plex,
      jellyfin: providerOn.jellyfin ? { label: media.jellyfin.label } : null,
      emby: providerOn.emby ? { label: media.emby.label } : null,
      oidc: providerOn.oidc ? { label: oidcName } : null,
    });
  });

  const sameText = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const methodsFor = (uname, req) => {
    const rec = tfGet(uname); const rpId = rpIdOf(req);
    return { code: !!rec.secret, recovery: (rec.recovery || []).length > 0, passkey: !!rpId && (rec.passkeys || []).some((x) => x.rpId === rpId) };
  };
  // Where a sign-in may return to: a path on this site, not the API.
  const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)[^\s\\]*$/.test(n) && !n.startsWith('/api/') ? n : '/');
  const providerName = (p) => (p === 'oidc' ? oidcName : media[p] ? media[p].label : PROVIDER_LABEL[p] || p);

  // A checked account from Jellyfin, Emby or OIDC: refused (no role), the
  // two-factor step, or signed in. `json` for the password form; otherwise
  // the browser is redirected (OIDC).
  function finishProvider(req, res, { id, email, account, json, next = '/', extraCookies = [] }) {
    const role = roleFor(id, email, account);
    if (!role) {
      const msg = `This ${providerName(account.provider)} account (${account.name}) isn’t allowed here. Ask an admin to add it in Settings → Users & roles.`;
      if (json) return res.status(403).json({ error: msg });
      if (extraCookies.length) res.setHeader('Set-Cookie', extraCookies);
      return res.redirect(302, `/login.html?error=not_allowed&who=${encodeURIComponent(account.name)}`);
    }
    if (tfOn(id)) {
      const nonce = crypto.randomBytes(24).toString('base64url');
      for (const [k, v] of pendingMfa) if (v.exp < Date.now()) pendingMfa.delete(k);
      pendingMfa.set(nonce, { uname: id, email, token: null, provider: account.provider, account, next, exp: Date.now() + 5 * 60000, tries: 0 });
      res.setHeader('Set-Cookie', [plainCookie(MFA_COOKIE, nonce, 300, '/api/auth'), ...extraCookies]);
      if (json) return res.json({ authorized: false, mfaRequired: true, methods: methodsFor(id, req) });
      return res.redirect(302, '/login.html?mfa=1');
    }
    completeSignIn(req, res, { uname: id, email, mfa: false, provider: account.provider, account }, extraCookies);
    if (json) return res.json({ authorized: true, next });
    return res.redirect(302, next);
  }

  // The second step's methods, after a redirect (OIDC) brought the browser back.
  router.get('/2fa/methods', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const nonce = getCookie(req, MFA_COOKIE);
    const p = nonce && pendingMfa.get(nonce);
    if (!p || p.exp < Date.now()) return res.status(401).json({ error: 'This sign-in has expired. Start again.' });
    res.json({ methods: methodsFor(p.uname, req), label: labelOf(p.uname) });
  });

  // ---- Sign in with Jellyfin or Emby: the account's own username and password ----
  // Wrong passwords count against the browser's address and the username.
  const passwordLimiter = createAuthLimiter({ maxFailures: 8, windowMs: 15 * 60000, baseLockMs: 5 * 60000 });
  router.post('/mediaserver/login', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const kind = req.body && req.body.provider;
    if (!['jellyfin', 'emby'].includes(kind) || !providerOn[kind]) return res.status(400).json({ error: 'That way of signing in is off' });
    const username = String((req.body && req.body.username) || '').trim().slice(0, 128);
    const password = String((req.body && req.body.password) || '').slice(0, 1024);
    if (!username) return res.status(400).json({ error: 'Enter your username' });
    const ipKey = `pw:${req.socket.remoteAddress || 'unknown'}`;
    const userKey = `pw:${kind}:${username.toLowerCase()}`;
    const wait = Math.max(passwordLimiter.blockedFor(ipKey), passwordLimiter.blockedFor(userKey));
    if (wait) return res.status(429).json({ error: `Too many tries. Try again in ${Math.ceil(wait / 60000)} min.` });
    let who;
    try { who = await mediaServerSignIn(media[kind].service, { username, password, deviceId: `arrcc-${String(clientId).slice(0, 36)}` }); }
    catch (e) {
      if (e.status === 401) { passwordLimiter.fail(ipKey); passwordLimiter.fail(userKey); return res.status(401).json({ error: 'That username or password didn’t work.' }); }
      return res.status(502).json({ error: e.message });
    }
    passwordLimiter.succeed(ipKey); passwordLimiter.succeed(userKey);
    if (who.disabled) return res.status(403).json({ error: `This ${media[kind].label} account is turned off.` });
    const id = accountKey(kind, who.name);
    // A name belongs to the server's user it first signed in as (as for OIDC).
    const prev = acctGet(id);
    if (prev && prev.mediaUserId && String(prev.mediaUserId).replace(/-/g, '').toLowerCase() !== String(who.id).replace(/-/g, '').toLowerCase()) {
      console.warn(`[auth] ${media[kind].label}: refused ${id}: another ${media[kind].label} user now has that name`);
      return res.status(403).json({ error: `That ${media[kind].label} name already belongs to another account here. Ask an admin to check Settings → Users & roles.` });
    }
    return finishProvider(req, res, { id, email: '', account: { provider: kind, name: who.name, email: '', emailVerified: false, admin: who.admin, mediaUserId: who.id }, json: true, next: safeNext(req.body && req.body.next) });
  });

  // ---- Sign in with OIDC (Authentik, Authelia, Pocket ID, …) ----
  // The flow's secrets stay here; the browser carries only the state, in a
  // short-lived cookie checked on return. The iOS app signs in in Safari
  // (where passwords and passkeys work) and gets a one-time ticket back
  // through arrcc://; only the app's WebView, which holds the matching
  // secret, can swap it for a session.
  const OIDC_COOKIE = 'acc_oidc';
  const oidcClient = providerOn.oidc ? createOidcClient(oidc) : null;
  const oidcPending = new Map(); // state -> { nonce, verifier, redirectUri, next, exp, handoff }
  const appTickets = new Map(); // ticket -> { id, email, account, handoff, next, exp }
  const clearOidc = () => plainCookie(OIDC_COOKIE, '', 0, '/api/auth/oidc');
  const redirectUriFor = (req) => {
    if (oidc.redirectUri) return oidc.redirectUri;
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket.encrypted ? 'https' : 'http');
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return `${proto}://${host}/api/auth/oidc/callback`;
  };
  const prune = (map) => { const t = Date.now(); for (const [k, v] of map) if (v.exp < t) map.delete(k); };

  router.get('/oidc/start', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!providerOn.oidc) return res.redirect(302, '/login.html?error=oidc_off');
    prune(oidcPending);
    if (oidcPending.size > 1000) return res.redirect(302, '/login.html?error=oidc_busy');
    const state = randomToken(); const nonce = randomToken(); const verifier = randomToken(48);
    const handoff = req.query.app === '1' && /^[A-Za-z0-9_-]{43}$/.test(String(req.query.handoff || '')) ? String(req.query.handoff) : null;
    const redirectUri = redirectUriFor(req);
    let url;
    try { url = await oidcClient.authorizeUrl({ state, nonce, verifier, redirectUri }); }
    catch (e) { console.warn(`[auth] OIDC: ${e.message}`); return res.redirect(302, '/login.html?error=oidc_config'); }
    oidcPending.set(state, { nonce, verifier, redirectUri, next: safeNext(req.query.next), exp: Date.now() + 10 * 60000, handoff });
    res.setHeader('Set-Cookie', plainCookie(OIDC_COOKIE, state, 600, '/api/auth/oidc'));
    res.redirect(302, url);
  });

  router.get('/oidc/callback', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const fail = (code) => { res.setHeader('Set-Cookie', clearOidc()); return res.redirect(302, `/login.html?error=${code}`); };
    if (!providerOn.oidc) return fail('oidc_off');
    const state = String(req.query.state || '');
    const p = state ? oidcPending.get(state) : null;
    if (p) oidcPending.delete(state); // single use
    if (req.query.error) return fail(req.query.error === 'access_denied' ? 'oidc_denied' : 'oidc_error');
    const cookieState = getCookie(req, OIDC_COOKIE);
    if (!p || p.exp < Date.now() || !cookieState || !sameText(cookieState, state)) return fail('oidc_state');
    let claims;
    try { claims = await oidcClient.finish({ code: String(req.query.code || ''), verifier: p.verifier, nonce: p.nonce, redirectUri: p.redirectUri }); }
    catch (e) { console.warn(`[auth] OIDC sign-in failed: ${e.message}`); return fail(e.code || 'oidc_verify'); }
    const name = String(claims.preferred_username || claims.email || claims.sub).slice(0, 120);
    const groups = claims[oidc.groupsClaim];
    const email = claims.email ? String(claims.email).toLowerCase().slice(0, 254) : '';
    const account = { provider: 'oidc', name, displayName: claims.name ? String(claims.name).slice(0, 120) : '', email, emailVerified: claims.email_verified === true, groups: (Array.isArray(groups) ? groups : groups ? [groups] : []).map(String).slice(0, 200), sub: String(claims.sub).slice(0, 255) };
    const id = accountKey('oidc', name);
    // A username is tied to the provider's id for the person (sub) the first
    // time it signs in. Some providers let people change their username, and
    // renaming yourself to someone else's name mustn't give you their account.
    const prev = acctGet(id);
    if (prev && prev.sub && prev.sub !== account.sub) {
      console.warn(`[auth] OIDC: refused ${id}: the provider sent another person (sub) for that username`);
      if (p.handoff) { res.setHeader('Set-Cookie', clearOidc()); return res.redirect(302, `arrcc://auth/oidc?error=oidc_conflict&who=${encodeURIComponent(name)}`); }
      return fail('oidc_conflict');
    }
    if (p.handoff) {
      res.setHeader('Set-Cookie', clearOidc());
      if (!roleFor(id, email, account)) return res.redirect(302, `arrcc://auth/oidc?error=not_allowed&who=${encodeURIComponent(name)}`);
      prune(appTickets);
      const ticket = randomToken();
      appTickets.set(ticket, { id, email, account, handoff: p.handoff, next: p.next, exp: Date.now() + 2 * 60000 });
      return res.redirect(302, `arrcc://auth/oidc?ticket=${ticket}`);
    }
    return finishProvider(req, res, { id, email, account, json: false, next: p.next, extraCookies: [clearOidc()] });
  });

  // The iOS app's WebView swaps the ticket for a session, with the secret
  // whose hash started the sign-in.
  router.get('/oidc/redeem', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ticket = String(req.query.ticket || ''); const secret = String(req.query.secret || '');
    const x = appTickets.get(ticket);
    appTickets.delete(ticket); // single use, whatever happens
    if (!x || x.exp < Date.now() || !secret || !sameText(pkceChallenge(secret), x.handoff)) return res.redirect(302, '/login.html?error=oidc_state');
    return finishProvider(req, res, { id: x.id, email: x.email, account: x.account, json: false, next: x.next });
  });

  router.post('/plex/pin', async (req, res) => {
    if (!plexEnabled) return res.status(400).json({ error: 'Sign in with Plex is off' });
    try {
      const r = await fetch(`${PLEX_API}/pins?strong=true`, { method: 'POST', headers: plexHeaders(clientId, product) });
      const data = await r.json();
      if (!data || !data.id) return res.status(502).json({ error: 'Could not create Plex PIN' });
      let authUrl = `https://app.plex.tv/auth#?clientID=${encodeURIComponent(clientId)}&code=${encodeURIComponent(data.code)}&context%5Bdevice%5D%5Bproduct%5D=${encodeURIComponent(product)}`;
      // Optional forwardUrl: after the user authorizes, Plex redirects the
      // top-level page back here. This is what makes the flow work inside the
      // native WKWebView (and Safari), where popups/new tabs are unreliable —
      // login.js navigates the whole WebView to Plex and resumes on return.
      // Only accept same-origin http(s) forward targets to avoid open-redirects.
      const fwd = (req.body && req.body.forwardUrl) || '';
      if (fwd && /^https?:\/\//i.test(fwd)) {
        try {
          const u = new URL(fwd);
          const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
          if (!host || u.host === host) {
            authUrl += `&forwardUrl=${encodeURIComponent(fwd)}`;
          }
        } catch { /* ignore malformed forwardUrl */ }
      }
      res.json({ pinId: data.id, code: data.code, authUrl });
    } catch (e) {
      res.status(502).json({ error: 'Plex request failed: ' + e.message });
    }
  });

  router.get('/plex/check', async (req, res) => {
    if (!plexEnabled) return res.status(400).json({ error: 'Sign in with Plex is off' });
    const { pinId, code } = req.query;
    if (!pinId || !code) return res.status(400).json({ error: 'Missing pinId/code' });
    try {
      const r = await fetch(`${PLEX_API}/pins/${encodeURIComponent(pinId)}?code=${encodeURIComponent(code)}`, { headers: plexHeaders(clientId, product) });
      const data = await r.json();
      if (!data || !data.authToken) return res.json({ authorized: false });

      const ur = await fetch(`${PLEX_API}/user`, { headers: { ...plexHeaders(clientId, product), 'X-Plex-Token': data.authToken } });
      const user = await ur.json();
      if (!user || (!user.username && !user.email)) return res.status(502).json({ authorized: false, error: 'Could not read Plex account' });

      if (!isAllowed(user)) {
        return res.status(403).json({ authorized: false, error: 'This Plex account is not permitted to access this dashboard.' });
      }
      // The Plex token is kept server-side (never sent to the browser) so the
      // dashboard can call the Plex API (watchlist, users, sessions).
      const uname = user.username || user.email;
      const email = user.username ? user.email : '';
      if (tfOn(uname)) {
        // Plex said yes; now the authenticator code. Nothing is stored and no
        // session starts until the code is right.
        const nonce = crypto.randomBytes(24).toString('base64url');
        for (const [k, v] of pendingMfa) if (v.exp < Date.now()) pendingMfa.delete(k);
        pendingMfa.set(nonce, { uname, email, token: data.authToken, provider: 'plex', account: { plexId: user.id || null }, exp: Date.now() + 5 * 60000, tries: 0 });
        res.setHeader('Set-Cookie', plainCookie(MFA_COOKIE, nonce, 300, '/api/auth'));
        const rec = tfGet(uname); const rpId = rpIdOf(req);
        return res.json({ authorized: false, mfaRequired: true, user: { username: user.username },
          methods: { code: !!rec.secret, recovery: (rec.recovery || []).length > 0, passkey: !!rpId && (rec.passkeys || []).some((x) => x.rpId === rpId) } });
      }
      completeSignIn(req, res, { uname, email, token: data.authToken, mfa: false, provider: 'plex', account: { plexId: user.id || null } });
      res.json({ authorized: true, user: { username: user.username, email: user.email, thumb: user.thumb } });
    } catch (e) {
      res.status(502).json({ authorized: false, error: 'Plex request failed: ' + e.message });
    }
  });

  // Passkey for the second step: the challenge to sign.
  router.post('/2fa/passkey/options', (req, res) => {
    if (!enabled) return res.status(400).json({ error: 'Sign-in is off' });
    const nonce = getCookie(req, MFA_COOKIE);
    const p = nonce && pendingMfa.get(nonce);
    if (!p || p.exp < Date.now()) return res.status(401).json({ error: 'This sign-in has expired. Start again.' });
    const rpId = rpIdOf(req);
    const mine = (tfGet(p.uname).passkeys || []).filter((x) => x.rpId === rpId);
    if (!rpId || !mine.length) return res.status(400).json({ error: 'No passkey is set up for this account on this address.' });
    const opts = authenticationOptions({ rpId, credentials: mine });
    p.challenge = opts.challenge; p.rpId = rpId;
    res.json(opts);
  });

  // Second step of sign-in: a code from the authenticator app, a recovery
  // code, or a passkey.
  router.post('/2fa', (req, res) => {
    if (!enabled) return res.status(400).json({ error: 'Sign-in is off' });
    const nonce = getCookie(req, MFA_COOKIE);
    const p = nonce && pendingMfa.get(nonce);
    if (!p || p.exp < Date.now()) return res.status(401).json({ error: 'This sign-in has expired. Start again.' });
    const limitKey = `2fa:${tfKey(p.uname)}`;
    const wait = codeLimiter.blockedFor(limitKey);
    if (wait) return res.status(429).json({ error: `Too many wrong codes. Try again in ${Math.ceil(wait / 60000)} min.` });
    const rec = tfGet(p.uname);
    const code = String((req.body && req.body.code) || '').trim();
    let ok = false; let usedRecovery = false; let why = '';
    if (req.body && req.body.passkey) {
      try { checkPasskey(p.uname, req.body.passkey, p.challenge, p.rpId); ok = true; } catch (e) { why = e.message; }
      p.challenge = null; // single use
    } else {
      const step = rec.secret ? checkTotp(rec.secret, code, { lastStep: rec.lastStep ?? -1 }) : null;
      if (step !== null) { tfSet(p.uname, { ...rec, lastStep: step }); ok = true; }
      else { const left = useRecoveryCode(rec.recovery, code); if (left) { tfSet(p.uname, { ...tfGet(p.uname), recovery: left }); ok = true; usedRecovery = true; } }
    }
    if (!ok) {
      codeLimiter.fail(limitKey);
      if (++p.tries >= 5) pendingMfa.delete(nonce);
      return res.status(401).json({ error: p.tries >= 5 ? 'Too many tries. Start again.' : why || 'That code didn’t work. Check the time on your phone and try the newest code.' });
    }
    codeLimiter.succeed(limitKey);
    pendingMfa.delete(nonce);
    completeSignIn(req, res, { uname: p.uname, email: p.email, token: p.token, mfa: true, provider: p.provider || 'plex', account: p.account || null }, [plainCookie(MFA_COOKIE, '', 0, '/api/auth')]);
    res.json({ authorized: true, next: p.next || '/', recoveryLeft: usedRecovery ? (tfGet(p.uname).recovery || []).length : undefined });
  });

  router.post('/logout', (req, res) => {
    const s = verify(getCookie(req, COOKIE));
    if (s && s.sid) sessions.revoke(s.sid);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    res.json({ ok: true });
  });

  // ---- Gate middleware ----
  const ALLOW_UNAUTH = new Set(['/login.html', '/login.js', '/login.css', '/styles.css', '/capacitor-bridge.js', '/favicon.ico', '/robots.txt', '/sw.js', '/manifest.webmanifest']);
  function middleware(req, res, next) {
    if (!enabled) return next();
    const p = req.path;
    if (p.startsWith('/api/auth/')) return next();
    if (ALLOW_UNAUTH.has(p) || p.startsWith('/icons/')) return next();

    // Keep this private dashboard — and especially the branded sign-in page —
    // out of search-engine indexes and Safe Browsing crawls.
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    const user = sessionUser(req);
    if (user) {
      req.plexUser = user.username; req.plexRole = user.role; req.plexEmail = user.email || null;
      req.plexSession = user.sid;
      if (user.upgrade) res.append('Set-Cookie', sessionCookie(sign(user.username, user.email, user.sid), ttlSeconds));
      else sessions.touch(user.sid, clientIp(req));
      // Remember this browser for the account (no alert: it's signed in already).
      try {
        let raw = deviceRaw(req);
        if (!raw) { raw = crypto.randomBytes(18).toString('base64url'); res.append('Set-Cookie', deviceCookie(raw)); }
        noteDevice(user.username, raw, req);
      } catch { /* best effort */ }
      return next();
    }
    if (p.startsWith('/api/')) return res.status(401).json({ error: 'Authentication required' });
    // Serve the login page with a 401 so crawlers treat it as protected and
    // don't index it as a public "deceptive login" page. No WWW-Authenticate
    // header is sent, so browsers still render the body (no basic-auth popup).
    return res.status(401).sendFile(path.join(publicDir, 'login.html'));
  }

  // ---- /api/account: your sessions and two-factor (behind the gate) ----
  const account = express.Router();
  account.use(express.json({ limit: '4kb' }));
  const off = (res) => res.status(400).json({ error: 'Sessions and two-factor need account sign-in (Plex, Jellyfin, Emby or SSO) turned on.' });
  const shape = (x, me) => ({ id: x.id, user: x.user, created: x.created, lastSeen: x.lastSeen, ip: x.ip, device: describeAgent(x.ua), mfa: !!x.mfa, current: x.id === me });
  const summary = (req) => {
    const rec = tfGet(req.plexUser);
    const admin = req.plexRole === 'admin';
    const on = tfOn(req.plexUser); const rpId = rpIdOf(req);
    const sess = sessions.get(req.plexSession);
    return {
      plexAuth: true, user: req.plexUser, label: labelOf(req.plexUser), provider: providerOf(req.plexUser), role: req.plexRole,
      twoFactor: { enabled: on, totp: !!rec.secret, enabledAt: rec.enabledAt || null, recoveryLeft: (rec.recovery || []).length, canEnroll: admin || on,
        passkeys: (rec.passkeys || []).map(passkeyView), passkeyDomain: rpId, verifiedUntil: sess && sess.verifiedAt ? sess.verifiedAt + VERIFY_MS : null },
      sessions: sessions.list(req.plexUser).map((x) => shape(x, req.plexSession)),
      signInAlerts: (() => {
        const d = devGet(req.plexUser); const raw = deviceRaw(req); const mine = raw ? deviceHash(raw) : null;
        return { enabled: d.alerts, devices: d.devices.map((x) => ({ id: x.id, name: x.name, firstSeen: x.firstSeen, lastSeen: x.lastSeen, ip: x.ip, current: x.id === mine })) };
      })(),
      everyone: admin ? sessions.list().map((x) => shape(x, req.plexSession)) : undefined,
    };
  };
  // "Confirm it's you" within the last 10 minutes (code, recovery code or passkey).
  const recentlyVerified = (req) => { const s = sessions.get(req.plexSession); return !!(s && s.verifiedAt && Date.now() - s.verifiedAt < VERIFY_MS); };
  // A current code (or recovery code, or a recent check) is needed to turn
  // two-factor off, remove a passkey, or make new recovery codes.
  const confirmCode = (req, res) => {
    if (recentlyVerified(req) && !(req.body && req.body.code)) return tfGet(req.plexUser);
    const limitKey = `2fa:${tfKey(req.plexUser)}`;
    if (codeLimiter.blockedFor(limitKey)) { res.status(429).json({ error: 'Too many wrong codes. Try again in a few minutes.' }); return null; }
    const rec = tfGet(req.plexUser); const code = String((req.body && req.body.code) || '').trim();
    const step = rec.secret ? checkTotp(rec.secret, code, { lastStep: rec.lastStep ?? -1 }) : null;
    if (step !== null) { codeLimiter.succeed(limitKey); return { ...rec, lastStep: step }; }
    const left = useRecoveryCode(rec.recovery, code);
    if (left) { codeLimiter.succeed(limitKey); return { ...rec, recovery: left }; }
    codeLimiter.fail(limitKey); res.status(401).json({ error: 'That code didn’t work.', needsVerification: true }); return null;
  };
  // Challenges for "confirm it's you" with a passkey, per session.
  const verifyChallenges = new Map();
  account.post('/verify/options', (req, res) => {
    if (!enabled) return off(res);
    const rec = tfGet(req.plexUser); const rpId = rpIdOf(req);
    const mine = rpId ? (rec.passkeys || []).filter((x) => x.rpId === rpId) : [];
    let passkey = null;
    if (mine.length) { passkey = authenticationOptions({ rpId, credentials: mine }); verifyChallenges.set(req.plexSession, { challenge: passkey.challenge, rpId, exp: Date.now() + 5 * 60000 }); }
    res.json({ methods: { code: !!rec.secret, recovery: (rec.recovery || []).length > 0, passkey: !!passkey }, passkey });
  });
  account.post('/verify', (req, res) => {
    if (!enabled) return off(res);
    if (!tfOn(req.plexUser)) return res.status(400).json({ error: 'Two-factor isn’t on, so there’s nothing to confirm with.' });
    const limitKey = `2fa:${tfKey(req.plexUser)}`;
    if (codeLimiter.blockedFor(limitKey)) return res.status(429).json({ error: 'Too many tries. Try again in a few minutes.' });
    if (req.body && req.body.passkey) {
      const v = verifyChallenges.get(req.plexSession); verifyChallenges.delete(req.plexSession);
      try {
        if (!v || v.exp < Date.now()) throw new Error('This passkey request has expired. Try again.');
        checkPasskey(req.plexUser, req.body.passkey, v.challenge, v.rpId);
      } catch (e) { codeLimiter.fail(limitKey); return res.status(401).json({ error: e.message }); }
    } else {
      const rec = tfGet(req.plexUser); const code = String((req.body && req.body.code) || '').trim();
      const step = rec.secret ? checkTotp(rec.secret, code, { lastStep: rec.lastStep ?? -1 }) : null;
      if (step !== null) tfSet(req.plexUser, { ...rec, lastStep: step });
      else { const left = useRecoveryCode(rec.recovery, code); if (!left) { codeLimiter.fail(limitKey); return res.status(401).json({ error: 'That code didn’t work.' }); } tfSet(req.plexUser, { ...rec, recovery: left }); }
    }
    codeLimiter.succeed(limitKey);
    sessions.update(req.plexSession, { verifiedAt: Date.now() });
    res.json({ ok: true, until: Date.now() + VERIFY_MS });
  });

  // ---- sign-in alerts ----
  account.post('/alerts', (req, res) => {
    if (!enabled) return off(res);
    const on = !!(req.body && req.body.enabled);
    // Turning alerts off is what someone else in your account would want.
    if (!on && tfOn(req.plexUser) && !recentlyVerified(req)) return res.status(403).json({ error: 'Confirm it’s you to turn sign-in alerts off.', needsVerification: true });
    devSet(req.plexUser, { ...devGet(req.plexUser), alerts: on });
    res.json(summary(req));
  });
  // Forget every browser but this one: the next sign-in anywhere else alerts.
  account.post('/devices/forget', (req, res) => {
    if (!enabled) return off(res);
    const rec = devGet(req.plexUser); const raw = deviceRaw(req); const mine = raw ? deviceHash(raw) : null;
    const kept = rec.devices.filter((d) => d.id === mine);
    devSet(req.plexUser, { ...rec, devices: kept });
    res.json({ ...summary(req), forgotten: rec.devices.length - kept.length });
  });

  // ---- passkeys ----
  account.post('/passkeys/options', (req, res) => {
    if (!enabled) return off(res);
    if (req.plexRole !== 'admin' && !tfOn(req.plexUser)) return res.status(403).json({ error: 'Two-factor is for admin accounts.' });
    const rpId = rpIdOf(req);
    if (!rpId) return res.status(400).json({ error: 'Passkeys need the dashboard to be opened by name (a domain, or localhost), not by IP address.' });
    const rec = tfGet(req.plexUser);
    if ((rec.passkeys || []).length >= 10) return res.status(400).json({ error: 'At most 10 passkeys' });
    if (tfOn(req.plexUser) && !recentlyVerified(req)) return res.status(403).json({ error: 'Confirm it’s you first.', needsVerification: true });
    const userHandle = rec.userHandle || crypto.randomBytes(16).toString('base64url');
    const opts = registrationOptions({ rpId, userHandle, userName: req.plexUser, existing: (rec.passkeys || []).filter((x) => x.rpId === rpId) });
    tfSet(req.plexUser, { ...rec, userHandle, pendingPasskey: { challenge: opts.challenge, rpId, at: Date.now() } });
    res.json(opts);
  });
  account.post('/passkeys', (req, res) => {
    if (!enabled) return off(res);
    const rec = tfGet(req.plexUser); const pend = rec.pendingPasskey;
    if (!pend || Date.now() - pend.at > 5 * 60000) return res.status(400).json({ error: 'That took too long. Try adding the passkey again.' });
    let key;
    try { key = verifyRegistration({ credential: req.body && req.body.credential, challenge: pend.challenge, rpId: pend.rpId }); }
    catch (e) { tfSet(req.plexUser, { ...rec, pendingPasskey: null }); return res.status(400).json({ error: e.message }); }
    if ((rec.passkeys || []).some((x) => x.id === key.id)) return res.status(400).json({ error: 'That passkey is already added.' });
    const wasOn = tfOn(req.plexUser);
    const name = String((req.body && req.body.name) || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60) || `${describeAgent(req.headers['user-agent'])} passkey`;
    const passkey = { ...key, name, rpId: pend.rpId, createdAt: Date.now(), lastUsedAt: null };
    const next = { ...rec, pendingPasskey: null, passkeys: [...(rec.passkeys || []), passkey] };
    let recoveryCodes; let removed = 0;
    if (!wasOn) {
      const r = newRecoveryCodes(); recoveryCodes = r.codes; next.recovery = r.hashes; next.enabledAt = Date.now();
      // Other browsers signed in without it; sign them out.
      removed = sessions.revokeUser(req.plexUser, { except: req.plexSession });
    }
    tfSet(req.plexUser, next);
    sessions.update(req.plexSession, { verifiedAt: Date.now() });
    res.json({ ...summary(req), added: passkeyView(passkey), recoveryCodes, removed });
  });
  account.delete('/passkeys/:id', (req, res) => {
    if (!enabled) return off(res);
    const rec0 = tfGet(req.plexUser);
    if (!(rec0.passkeys || []).some((x) => x.id === req.params.id)) return res.status(404).json({ error: 'No such passkey' });
    const rec = confirmCode(req, res); if (!rec) return;
    const passkeys = (rec.passkeys || []).filter((x) => x.id !== req.params.id);
    // Removing the last way in turns two-factor off.
    tfSet(req.plexUser, rec.secret || passkeys.length ? { ...rec, passkeys } : (rec.userHandle ? { userHandle: rec.userHandle } : null));
    res.json(summary(req));
  });
  account.get('/', (req, res) => { if (!enabled) return res.json({ plexAuth: false }); res.set('Cache-Control', 'no-store'); res.json(summary(req)); });
  account.delete('/sessions/:id', (req, res) => {
    if (!enabled) return off(res);
    const target = sessions.get(req.params.id);
    if (!target || (target.user.toLowerCase() !== tfKey(req.plexUser) && req.plexRole !== 'admin')) return res.status(404).json({ error: 'No such session' });
    sessions.revoke(req.params.id);
    if (req.params.id === req.plexSession) { res.setHeader('Set-Cookie', sessionCookie('', 0)); return res.json({ signedOut: true }); }
    res.json(summary(req));
  });
  account.post('/sessions/others', (req, res) => { if (!enabled) return off(res); const n = sessions.revokeUser(req.plexUser, { except: req.plexSession }); res.json({ ...summary(req), removed: n }); });
  account.post('/2fa/start', (req, res) => {
    if (!enabled) return off(res);
    if (req.plexRole !== 'admin') return res.status(403).json({ error: 'Two-factor is for admin accounts.' });
    const rec = tfGet(req.plexUser);
    if (rec.secret) return res.status(400).json({ error: 'The authenticator app is already set up.' });
    if (tfOn(req.plexUser) && !recentlyVerified(req)) return res.status(403).json({ error: 'Confirm it’s you first.', needsVerification: true });
    const secret = newSecret();
    tfSet(req.plexUser, { ...rec, pending: { secret, at: Date.now() } });
    res.json({ secret, otpauth: otpauthUrl(secret, labelOf(req.plexUser)) });
  });
  account.post('/2fa/confirm', (req, res) => {
    if (!enabled) return off(res);
    const rec = tfGet(req.plexUser);
    if (!rec.pending || Date.now() - rec.pending.at > 15 * 60000) return res.status(400).json({ error: 'Start the set-up again.' });
    const step = checkTotp(rec.pending.secret, req.body && req.body.code);
    if (step === null) return res.status(401).json({ error: 'That code didn’t work. Check the time on your phone and try the newest code.' });
    if (tfOn(req.plexUser)) {
      // Passkeys were already on: add the app, keep the recovery codes.
      tfSet(req.plexUser, { ...rec, pending: null, secret: rec.pending.secret, lastStep: step });
      return res.json({ ...summary(req), removed: 0 });
    }
    const { codes, hashes } = newRecoveryCodes();
    tfSet(req.plexUser, { ...rec, pending: null, secret: rec.pending.secret, enabledAt: Date.now(), lastStep: step, recovery: hashes });
    sessions.update(req.plexSession, { verifiedAt: Date.now() }); // a good code was just entered
    // Other browsers signed in without the code; sign them out.
    const removed = sessions.revokeUser(req.plexUser, { except: req.plexSession });
    res.json({ ...summary(req), recoveryCodes: codes, removed });
  });
  account.post('/2fa/disable', (req, res) => {
    if (!enabled) return off(res);
    if (!tfOn(req.plexUser)) return res.status(400).json({ error: 'Two-factor is not on.' });
    const rec = confirmCode(req, res); if (!rec) return;
    // Turns off the authenticator app; with passkeys left, two-factor stays on.
    const keep = (rec.passkeys || []).length;
    tfSet(req.plexUser, keep ? { ...rec, secret: null, lastStep: null } : (rec.userHandle ? { userHandle: rec.userHandle } : null));
    res.json(summary(req));
  });
  account.post('/2fa/recovery', (req, res) => {
    if (!enabled) return off(res);
    if (!tfOn(req.plexUser)) return res.status(400).json({ error: 'Two-factor is not on.' });
    const rec = confirmCode(req, res); if (!rec) return;
    const { codes, hashes } = newRecoveryCodes();
    tfSet(req.plexUser, { ...rec, recovery: hashes });
    res.json({ ...summary(req), recoveryCodes: codes });
  });

  return {
    enabled, router, middleware, verify, roles, account, sessions,
    plexEnabled, providers: { ...providerOn }, oidcName, labelOf,
    // The signed-in account, for matching it to the person in other apps
    // (Seerr requests, see seerrUsers.js). Null without account sign-in.
    accountOf: (req) => {
      if (!enabled || !req.plexUser) return null;
      const provider = providerOf(req.plexUser);
      const rec = acctGet(req.plexUser) || {};
      if (provider === 'plex') return { provider, id: req.plexUser, name: req.plexUser, email: req.plexEmail || rec.email || '', emailVerified: !!(req.plexEmail || rec.email), plexId: rec.plexId || null };
      return { provider, id: req.plexUser, name: rec.name || req.plexUser.replace(/^[a-z]+:/, ''), email: rec.email || '', emailVerified: !!rec.emailVerified || (provider === 'oidc' && oidc.trustEmail && !!rec.email), mediaUserId: rec.mediaUserId || null };
    },
    // An account's role right now (null once it lost access), for things
    // that act for an account without a session, like its calendar address.
    roleForAccount: (id, email) => (enabled ? roleFor(id, email) : 'admin'),
    // The role a Jellyfin, Emby or OIDC account gets without a Users & roles
    // entry (null for Plex accounts, whose fallback is allowAnyPlexUser).
    methodRoleOf: (id) => {
      const p = providerOf(id);
      if (p === 'plex' || !providerOn[p]) return null;
      const acct = acctGet(id);
      return methodRole(p, acct, acct && acct.email && (acct.emailVerified || (p === 'oidc' && oidc.trustEmail)) ? acct.email : '');
    },
    // Accounts that have signed in, for suggestions in Users & roles.
    knownAccounts: () => Object.entries(kv.get(ACCOUNTS_NS, {}) || {}).map(([id, r]) => ({ id, provider: (r && r.provider) || providerOf(id), label: labelOf(id), lastSignIn: (r && r.lastSignIn) || null })),
    // For other routes that want "confirm it's you" first (see index.js).
    twoFactorOn: (user) => tfOn(user), recentlyVerified,
    getCookie: (req) => { const s = verify(getCookie(req, COOKIE)); return s ? s.username : null; },
    // Role for a request that passed the gate. Without Plex sign-in there is a
    // single operator (or Basic auth), so everyone is an admin.
    roleOf: (req) => (enabled ? (req.plexRole || null) : 'admin'),
    _sign: sign,
  };
}

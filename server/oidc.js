// Sign in with OpenID Connect (Authentik, Authelia, Pocket ID, Keycloak…):
// the authorization code flow with PKCE, from the provider's discovery
// document. The ID token's signature is checked against the provider's
// published keys (JWKS), as are its issuer, audience, expiry and nonce; only
// RSA, ECDSA and Ed25519 signatures are accepted (never "none" or a shared
// secret). Nothing here talks to the browser: plexAuth.js holds the flow's
// state and the session.
import crypto from 'node:crypto';

const DISCOVERY_TTL = 3600000;
const JWKS_TTL = 3600000;
const SKEW_S = 60;
const ALGS = {
  RS256: { kty: 'RSA', hash: 'sha256' }, RS384: { kty: 'RSA', hash: 'sha384' }, RS512: { kty: 'RSA', hash: 'sha512' },
  PS256: { kty: 'RSA', hash: 'sha256', pss: true }, PS384: { kty: 'RSA', hash: 'sha384', pss: true }, PS512: { kty: 'RSA', hash: 'sha512', pss: true },
  ES256: { kty: 'EC', hash: 'sha256', crv: 'P-256' }, ES384: { kty: 'EC', hash: 'sha384', crv: 'P-384' }, ES512: { kty: 'EC', hash: 'sha512', crv: 'P-521' },
  EdDSA: { kty: 'OKP', hash: null },
};

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const trimSlash = (u) => String(u || '').replace(/\/+$/, '');
export const newSecret = (bytes = 32) => b64url(crypto.randomBytes(bytes));
export const pkceChallenge = (verifier) => b64url(crypto.createHash('sha256').update(verifier).digest());

/** The provider settings from config.json auth.oidc, with env overrides. */
export function oidcSettings(cfg, env = process.env) {
  const o = (cfg && cfg.auth && cfg.auth.oidc) || {};
  const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
  const s = {
    enabled: env.OIDC_ENABLED !== undefined ? env.OIDC_ENABLED === 'true' : !!o.enabled,
    name: String(env.OIDC_NAME || o.name || 'SSO').slice(0, 40),
    issuer: trimSlash(env.OIDC_ISSUER || o.issuer || ''),
    clientId: String(env.OIDC_CLIENT_ID || o.clientId || ''),
    clientSecret: String(env.OIDC_CLIENT_SECRET || o.clientSecret || ''),
    scopes: String(o.scopes || 'openid profile email groups'),
    redirectUri: String(env.OIDC_REDIRECT_URI || o.redirectUri || ''),
    groupsClaim: String(o.groupsClaim || 'groups'),
    adminGroups: list(o.adminGroups), userGroups: list(o.userGroups), guestGroups: list(o.guestGroups),
    admins: list(o.admins).map((x) => x.toLowerCase()),
    allowAnyUser: !!o.allowAnyUser,
    defaultRole: ['admin', 'user', 'guest'].includes(o.defaultRole) ? o.defaultRole : 'guest',
    trustEmail: !!o.trustEmail,
  };
  s.ready = s.enabled && !!s.issuer && !!s.clientId && /^https?:\/\//i.test(s.issuer);
  return s;
}

/** The role groups give, highest first; null when no group matches. */
export function roleFromGroups(groups, s) {
  const g = new Set((Array.isArray(groups) ? groups : groups ? [groups] : []).map((x) => String(x)));
  if (s.adminGroups.some((x) => g.has(x))) return 'admin';
  if (s.userGroups.some((x) => g.has(x))) return 'user';
  if (s.guestGroups.some((x) => g.has(x))) return 'guest';
  return null;
}

/** Verify an ID token's signature with a JWK. */
export function verifyJws(token, jwks, { algs = Object.keys(ALGS) } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('The ID token isn’t a signed token');
  let header; let payload;
  try { header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); }
  catch { throw new Error('The ID token can’t be read'); }
  const alg = header && header.alg;
  const spec = ALGS[alg];
  if (!spec || !algs.includes(alg)) throw new Error(`The ID token is signed with ${alg || 'nothing'}, which isn’t accepted`);
  const keys = (jwks && jwks.keys) || [];
  const candidates = keys.filter((k) => k && k.kty === spec.kty && (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig') && (!k.alg || k.alg === alg));
  if (!candidates.length) { const err = new Error('No published key matches the ID token'); err.unknownKey = true; throw err; }
  const data = Buffer.from(`${parts[0]}.${parts[1]}`);
  const sig = Buffer.from(parts[2], 'base64url');
  for (const jwk of candidates) {
    let key;
    try { key = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { continue; }
    let ok = false;
    if (spec.kty === 'OKP') ok = crypto.verify(null, data, key, sig);
    else if (spec.kty === 'EC') ok = crypto.verify(spec.hash, data, { key, dsaEncoding: 'ieee-p1363' }, sig);
    else if (spec.pss) ok = crypto.verify(spec.hash, data, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, sig);
    else ok = crypto.verify(spec.hash, data, key, sig);
    if (ok) return { header, payload };
  }
  throw new Error('The ID token’s signature doesn’t match the provider’s keys');
}

/** Check the claims of a verified ID token. */
export function checkClaims(claims, { issuer, clientId, nonce, now = Math.floor(Date.now() / 1000) }) {
  if (!claims || typeof claims !== 'object') throw new Error('The ID token has no claims');
  if (trimSlash(claims.iss) !== trimSlash(issuer)) throw new Error('The ID token is from another issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw new Error('The ID token is for another application');
  if (claims.azp && claims.azp !== clientId) throw new Error('The ID token was issued to another application');
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < now) throw new Error('The ID token has expired');
  if (typeof claims.iat === 'number' && claims.iat - SKEW_S > now) throw new Error('The ID token is from the future: check the server clocks');
  if (!nonce || claims.nonce !== nonce) throw new Error('The ID token wasn’t made for this sign-in');
  if (!claims.sub) throw new Error('The ID token doesn’t say who signed in');
  return claims;
}

export function createOidcClient(settings, { fetch: fetchFn = globalThis.fetch, now = () => Date.now() } = {}) {
  let disco = null; let jwks = null; let jwksFetchedAt = 0;
  const getJson = async (url, init = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const r = await fetchFn(url, { ...init, headers: { accept: 'application/json', ...(init.headers || {}) }, redirect: 'manual', signal: controller.signal });
      const text = await r.text();
      let body; try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      if (!r.ok) { const err = new Error((body && (body.error_description || body.error)) || `HTTP ${r.status}`); err.status = r.status; err.body = body; throw err; }
      return body;
    } finally { clearTimeout(timer); }
  };
  async function discovery() {
    if (disco && now() - disco.at < DISCOVERY_TTL) return disco.doc;
    const doc = await getJson(`${settings.issuer}/.well-known/openid-configuration`);
    if (!doc || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) throw new Error('The provider’s discovery document is missing endpoints');
    if (trimSlash(doc.issuer) !== trimSlash(settings.issuer)) throw new Error(`The provider calls itself ${doc.issuer}, not ${settings.issuer}: check the issuer address`);
    disco = { at: now(), doc };
    return doc;
  }
  async function keys(force = false) {
    const doc = await discovery();
    // A key the provider just rotated in: re-read, but at most once a minute.
    if (jwks && !force && now() - jwksFetchedAt < JWKS_TTL) return jwks;
    if (jwks && force && now() - jwksFetchedAt < 60000) return jwks;
    jwks = await getJson(doc.jwks_uri);
    jwksFetchedAt = now();
    return jwks;
  }

  /** Where to send the browser. */
  async function authorizeUrl({ state, nonce, verifier, redirectUri }) {
    const doc = await discovery();
    const u = new URL(doc.authorization_endpoint);
    const q = { response_type: 'code', client_id: settings.clientId, redirect_uri: redirectUri, scope: settings.scopes, state, nonce, code_challenge: pkceChallenge(verifier), code_challenge_method: 'S256' };
    for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
    return u.toString();
  }

  /** Swap the code for tokens and check the ID token. Returns the person's claims. */
  async function finish({ code, verifier, nonce, redirectUri }) {
    const doc = await discovery();
    const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier });
    const headers = { 'content-type': 'application/x-www-form-urlencoded' };
    const methods = doc.token_endpoint_auth_methods_supported || ['client_secret_basic'];
    if (settings.clientSecret && (methods.includes('client_secret_basic') || !methods.includes('client_secret_post'))) {
      headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(settings.clientId)}:${encodeURIComponent(settings.clientSecret)}`).toString('base64')}`;
    } else {
      form.set('client_id', settings.clientId);
      if (settings.clientSecret) form.set('client_secret', settings.clientSecret);
    }
    let tokens;
    try { tokens = await getJson(doc.token_endpoint, { method: 'POST', headers, body: form.toString() }); }
    catch (e) { throw Object.assign(new Error(`The provider refused the sign-in code: ${e.message}`), { code: 'oidc_token' }); }
    if (!tokens || !tokens.id_token) throw Object.assign(new Error('The provider sent no ID token'), { code: 'oidc_token' });
    let verified;
    try { verified = verifyJws(tokens.id_token, await keys()); }
    catch (e) {
      if (!e.unknownKey) throw Object.assign(e, { code: 'oidc_verify' });
      try { verified = verifyJws(tokens.id_token, await keys(true)); } catch (e2) { throw Object.assign(e2, { code: 'oidc_verify' }); }
    }
    let claims;
    try { claims = checkClaims(verified.payload, { issuer: settings.issuer, clientId: settings.clientId, nonce, now: Math.floor(now() / 1000) }); }
    catch (e) { throw Object.assign(e, { code: 'oidc_verify' }); }
    // Groups or email only in userinfo (some providers keep the ID token small).
    if ((claims[settings.groupsClaim] === undefined || !claims.email) && doc.userinfo_endpoint && tokens.access_token) {
      try {
        const info = await getJson(doc.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens.access_token}` } });
        if (info && info.sub === claims.sub) claims = { ...info, ...claims, [settings.groupsClaim]: claims[settings.groupsClaim] ?? info[settings.groupsClaim], email: claims.email || info.email, email_verified: claims.email_verified ?? info.email_verified };
      } catch { /* the ID token's claims are enough */ }
    }
    return claims;
  }

  return { discovery, authorizeUrl, finish };
}

// Demo OIDC provider ("Demo SSO") for testing Sign in with OIDC: discovery,
// an authorize page listing demo accounts, a token endpoint that checks the
// client, the code, the redirect address and PKCE, RS256 ID tokens, JWKS and
// userinfo. Client "arrcc-demo", secret "demo-secret". Never for real use.
import express from 'express';
import crypto from 'node:crypto';

export const OIDC_DEMO = { clientId: 'arrcc-demo', clientSecret: 'demo-secret' };
const ACCOUNTS = [
  { sub: 'u-boss', preferred_username: 'boss', name: 'The Boss', email: 'boss@example.com', email_verified: true, groups: ['arrcc-admins'] },
  { sub: 'u-sam', preferred_username: 'sam', name: 'Sam', email: 'sam@example.com', email_verified: true, groups: ['family'] },
  { sub: 'u-visitor', preferred_username: 'visitor', name: 'Visitor', email: 'visitor@example.com', email_verified: false, groups: [] },
];

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function makeOidc({ port }) {
  const app = express();
  const issuer = `http://127.0.0.1:${port}`;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = crypto.randomBytes(6).toString('hex');
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  const codes = new Map(); // code -> { account, clientId, redirectUri, challenge, nonce, exp }
  const tokens = new Map(); // access token -> account
  const sign = (payload) => {
    const head = b64u({ alg: 'RS256', typ: 'JWT', kid });
    const body = b64u(payload);
    return `${head}.${body}.${crypto.sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url')}`;
  };
  const okRedirect = (u) => { try { const x = new URL(u); return (x.hostname === '127.0.0.1' || x.hostname === 'localhost') && /\/api\/auth\/oidc\/callback$/.test(x.pathname); } catch { return false; } };

  app.get('/.well-known/openid-configuration', (req, res) => res.json({
    issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, userinfo_endpoint: `${issuer}/userinfo`,
    response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'], code_challenge_methods_supported: ['S256'], scopes_supported: ['openid', 'profile', 'email', 'groups'],
  }));
  app.get('/jwks', (req, res) => res.json({ keys: [jwk] }));

  app.get('/authorize', (req, res) => {
    const q = req.query;
    if (q.client_id !== OIDC_DEMO.clientId) return res.status(400).send('Unknown client');
    if (!okRedirect(q.redirect_uri)) return res.status(400).send('That redirect address isn’t registered');
    if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !q.code_challenge) return res.status(400).send('Needs the code flow with PKCE');
    const hidden = ['redirect_uri', 'state', 'nonce', 'code_challenge'].map((k) => `<input type="hidden" name="${k}" value="${esc(q[k] || '')}">`).join('');
    const buttons = ACCOUNTS.map((a) => `<button name="sub" value="${esc(a.sub)}">${esc(a.preferred_username)}<small>${esc(a.groups.join(', ') || 'no groups')}</small></button>`).join('');
    res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width"><title>Demo SSO</title>
<style>body{font:15px system-ui;margin:40px auto;max-width:360px;padding:0 16px}button{display:block;width:100%;margin:8px 0;padding:12px;font:inherit;text-align:left;cursor:pointer}small{display:block;color:#666;font-size:12px}a{color:#555}</style>
<h1>Demo SSO</h1><p>Sign in to Arr Command Center as:</p><form method="post" action="/authorize">${hidden}${buttons}</form>
<p><a href="${esc(q.redirect_uri)}?error=access_denied&state=${encodeURIComponent(q.state || '')}">Cancel</a></p>`);
  });
  app.post('/authorize', express.urlencoded({ extended: false }), (req, res) => {
    const b = req.body || {};
    const account = ACCOUNTS.find((a) => a.sub === b.sub);
    if (!account || !okRedirect(b.redirect_uri)) return res.status(400).send('Bad request');
    const code = crypto.randomBytes(18).toString('base64url');
    codes.set(code, { account, clientId: OIDC_DEMO.clientId, redirectUri: b.redirect_uri, challenge: b.code_challenge, nonce: b.nonce, exp: Date.now() + 60000 });
    const u = new URL(b.redirect_uri);
    u.searchParams.set('code', code); u.searchParams.set('state', b.state || '');
    res.redirect(302, u.toString());
  });

  app.post('/token', express.urlencoded({ extended: false }), (req, res) => {
    const b = req.body || {};
    let id = b.client_id; let secret = b.client_secret;
    const basic = /^Basic (.+)$/.exec(req.get('authorization') || '');
    if (basic) { const [i, s] = Buffer.from(basic[1], 'base64').toString().split(':'); id = decodeURIComponent(i); secret = decodeURIComponent(s || ''); }
    if (id !== OIDC_DEMO.clientId || secret !== OIDC_DEMO.clientSecret) return res.status(401).json({ error: 'invalid_client' });
    const c = codes.get(b.code);
    codes.delete(b.code);
    if (!c || c.exp < Date.now() || b.grant_type !== 'authorization_code') return res.status(400).json({ error: 'invalid_grant' });
    if (b.redirect_uri !== c.redirectUri) return res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
    if (crypto.createHash('sha256').update(String(b.code_verifier || '')).digest('base64url') !== c.challenge) return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE check failed' });
    const now = Math.floor(Date.now() / 1000);
    const access = crypto.randomBytes(18).toString('base64url');
    tokens.set(access, c.account);
    const { groups, ...profile } = c.account;
    // Groups only in userinfo, as some providers do, so that path is used.
    const idToken = sign({ iss: issuer, aud: OIDC_DEMO.clientId, azp: OIDC_DEMO.clientId, iat: now, exp: now + 300, nonce: c.nonce, ...profile });
    res.json({ access_token: access, token_type: 'Bearer', expires_in: 300, id_token: idToken });
  });
  app.get('/userinfo', (req, res) => {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    const a = m && tokens.get(m[1]);
    if (!a) return res.status(401).json({ error: 'invalid_token' });
    res.json(a);
  });
  return app;
}

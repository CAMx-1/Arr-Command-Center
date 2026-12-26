// The sign-in page: Plex (its PIN flow), Jellyfin or Emby (username and
// password, checked by the server), and OIDC (a redirect to the provider).
// Talks only to our own backend, which does the provider calls and sets a
// signed session cookie on success.
const btn = document.getElementById('plex-btn');
const statusEl = document.getElementById('login-status');
const methodsEl = document.getElementById('login-methods');
const introEl = document.getElementById('login-intro');
const msForm = document.getElementById('ms-form');
let busy = false;
// A form (password or two-factor) is open: on phones the box makes room for it.
function formOpen(on) { for (const el of document.querySelectorAll('.login-card, .login-face')) el.classList.toggle('form-open', on); }

// Clear any persisted pending-PIN state (both stores).
function clearPending() {
  try { sessionStorage.removeItem(PENDING_KEY); } catch (e) {}
  try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
}

const PENDING_KEY = 'acc:plex-pending';

function setStatus(msg, isError) {
  statusEl.replaceChildren();
  const span = document.createElement('span');
  if (isError) span.className = 'err';
  span.textContent = msg;
  statusEl.appendChild(span);
}

// Poll the backend "check" endpoint until Plex authorizes the PIN (or we fail /
// time out). Shared by the popup, the iPhone app's in-app browser and the
// forwardUrl-return paths. closeWindow shuts the window Plex was opened in, if
// any. Returns { done, last, stop }: last() looks once more (after any check in
// flight), for when the user closes Plex's window.
function pollForAuth(pinId, code, closeWindow = () => {}) {
  const start = Date.now();
  let finished = false;
  let inflight = null;
  let timer = null;

  const cleanup = () => {
    finished = true;
    if (timer) clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onVisible);
  };

  const run = async () => {
    if (Date.now() - start > 180000) { // 3 min timeout
      cleanup(); busy = false; btn.disabled = false;
      clearPending();
      closeWindow();
      setStatus('Sign-in timed out. Please try again.', true);
      return;
    }
    try {
      const cr = await fetch(`/api/auth/plex/check?pinId=${encodeURIComponent(pinId)}&code=${encodeURIComponent(code)}`);
      const cd = await cr.json();
      if (finished) return; // stopped while this check was on its way
      if (cr.status === 403) {
        cleanup(); busy = false; btn.disabled = false;
        clearPending();
        setStatus(cd.error || 'This Plex account is not permitted.', true);
        closeWindow();
        return;
      }
      if (cd.mfaRequired) {
        cleanup(); clearPending();
        closeWindow();
        showCodeStep(cd.methods || { code: true, recovery: true });
        return;
      }
      if (cd.authorized) {
        cleanup();
        clearPending();
        setStatus('Signed in! Redirecting…');
        closeWindow();
        location.href = '/';
      }
    } catch { /* keep polling */ }
  };
  const checkOnce = () => {
    if (finished) return Promise.resolve();
    if (!inflight) inflight = run().finally(() => { inflight = null; });
    return inflight;
  };

  // Mobile browsers throttle timers in backgrounded tabs, so re-check on
  // visibility/focus (e.g. returning from the Plex tab).
  const onVisible = () => { if (!document.hidden) checkOnce(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);

  timer = setInterval(checkOnce, 2000);
  checkOnce();
  return {
    get done() { return finished; },
    async last() { if (inflight) await inflight; await checkOnce(); return finished; },
    stop: cleanup,
  };
}

// The iPhone app: Plex's page opens in Safari's in-app browser, where the
// keyboard, paste and saved passwords work as they do in Safari. (In the app's
// own WebView the keyboard covered Plex's password field.) The app keeps
// checking the PIN and closes the browser once Plex has answered. No return
// address is sent: Plex would load this site in that browser, which doesn't
// share the app's sign-in.
async function plexInApp(browser, d) {
  let handle = null;
  const unlisten = () => { try { if (handle && handle.remove) handle.remove(); } catch { /* gone */ } handle = null; };
  const close = () => {
    unlisten();
    try { Promise.resolve(browser.close()).catch(() => { /* already closed */ }); } catch { /* already closed */ }
  };
  const poll = pollForAuth(d.pinId, d.code, close);
  try {
    // The user closed Plex's window (Done, or swiped it away).
    handle = await browser.addListener('browserFinished', async () => {
      if (poll.done || await poll.last()) return; // Plex finished just before
      poll.stop(); unlisten();
      busy = false; btn.disabled = false;
      setStatus('Plex sign-in was closed before it finished. Try again.', true);
    });
    await browser.open({ url: d.authUrl, presentationStyle: 'popover' });
  } catch (e) {
    poll.stop(); unlisten();
    throw e;
  }
  if (!poll.done) setStatus('Waiting for Plex sign-in…');
}

// If we're returning from Plex (forwardUrl round-trip), resume polling for the
// pending PIN instead of waiting for another button press.
(function resumePendingPlex() {
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { pending = null; }
  // Fall back to localStorage in case sessionStorage was dropped across the
  // external Plex round-trip (some in-app browsers reset session storage).
  if (!pending) {
    try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { pending = null; }
  }
  if (!pending || !pending.pinId || !pending.code) return;
  // Stale guard: PINs expire (~30 min); don't resume ancient attempts.
  if (pending.at && Date.now() - pending.at > 30 * 60 * 1000) {
    clearPending();
    return;
  }
  busy = true;
  btn.disabled = true;
  setStatus('Finishing Plex sign-in…');
  pollForAuth(pending.pinId, pending.code);
})();

btn.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  btn.disabled = true;
  setStatus('Opening Plex…');

  // The iPhone app opens Plex's page in Safari's in-app browser (plexInApp).
  const browser = native() ? plugin('Browser') : null;
  const inApp = !!(browser && browser.open && browser.addListener);

  // Elsewhere, try to open a popup synchronously from the user gesture (Safari
  // blocks window.open after an await). If the environment blocks popups (an
  // app build without the in-app browser, in-app Safari, or a mobile browser),
  // window.open returns null (or an immediately-closed window). In that case we
  // fall back to a top-level navigation + forwardUrl round-trip, which is the
  // only reliable way to run Plex OAuth in those contexts. This detection is
  // environment-based, so it doesn't depend on user-agent sniffing.
  let popup = null;
  if (!inApp) { try { popup = window.open('', 'plexAuth', 'width=800,height=720'); } catch (e) { popup = null; } }
  const popupOk = !!popup && !popup.closed;
  // If we can't use a popup, do the redirect flow (needs a same-origin forwardUrl).
  const useRedirect = !inApp && !popupOk;

  try {
    const forwardUrl = useRedirect ? `${location.origin}/login.html?plexReturn=1` : undefined;
    const r = await fetch('/api/auth/plex/pin', {
      method: 'POST',
      headers: forwardUrl ? { 'content-type': 'application/json' } : undefined,
      body: forwardUrl ? JSON.stringify({ forwardUrl }) : undefined,
      redirect: 'manual', // don't silently follow a Cloudflare Access 302
    });

    // Diagnostic: if Cloudflare Access intercepted this API call (302 / opaque
    // redirect / non-JSON), the request never reached our server. Surface it
    // clearly instead of hanging.
    const ct = r.headers.get('content-type') || '';
    if (r.type === 'opaqueredirect' || r.status === 0 || (r.status >= 300 && r.status < 400) || !ct.includes('application/json')) {
      throw new Error(`AUTH-EDGE: status=${r.status} type=${r.type} ct=${ct || 'none'} — the API call did not reach the server (Cloudflare Access blocked it). The app needs a Cloudflare service token or a bypass policy for /api/auth/*.`);
    }

    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Could not start Plex sign-in');

    if (inApp) { await plexInApp(browser, d); return; }

    if (useRedirect) {
      // Persist the pending PIN so we can resume when Plex forwards us back.
      try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ pinId: d.pinId, code: d.code, at: Date.now() })); } catch (e) {}
      // Also mirror to localStorage in case sessionStorage is dropped across the
      // external round-trip in some in-app browser contexts.
      try { localStorage.setItem(PENDING_KEY, JSON.stringify({ pinId: d.pinId, code: d.code, at: Date.now() })); } catch (e) {}
      setStatus('Redirecting to Plex…');
      window.location.href = d.authUrl; // top-level navigation — reliable everywhere
      return;
    }

    // Desktop with a working popup.
    try { popup.location.href = d.authUrl; } catch (e) { /* ignore */ }
    setStatus('Waiting for Plex sign-in… (complete it in the Plex tab)');
    pollForAuth(d.pinId, d.code, () => { if (popup && !popup.closed) popup.close(); });
  } catch (e) {
    busy = false; btn.disabled = false;
    if (popup && !popup.closed) popup.close();
    setStatus(e.message, true);
  }
});

// Honeycomb background — mirrors the app's dual-field hive (left + right) with
// per-hex random reach so both inner edges jut out irregularly.
function buildLoginHive() {
  const el = document.getElementById('hive-bg');
  if (!el) return;
  const VW = window.innerWidth, VH = window.innerHeight;
  const W = 100, H = 88, dxc = 0.75 * W;
  const ax = 58, ay = 54, maxDim = Math.max(VW, VH);
  const hexPts = (cx, cy) => {
    const x = cx - W / 2, y = cy - H / 2;
    return [[x + 0.25 * W, y], [x + 0.75 * W, y], [x + W, y + 0.5 * H], [x + 0.75 * W, y + H], [x + 0.25 * W, y + H], [x, y + 0.5 * H]].map((q) => q.join(',')).join(' ');
  };
  const cl = (x) => Math.max(0, Math.min(255, Math.round(x)));
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const DEEP = [109, 40, 217], VIOLET = [168, 85, 247], SLATE = [226, 232, 240];
  const colorAt = (t) => (t < 0.5 ? mix(DEEP, VIOLET, t / 0.5) : mix(VIOLET, SLATE, (t - 0.5) / 0.5));
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const fadeL = 12 * dxc, fadeR = 10 * dxc;
  let polys = '';
  const cStart = Math.floor((-W - ax) / dxc) - 1;
  const cEnd = Math.ceil((VW + W - ax) / dxc) + 1;
  for (let c = cStart; c <= cEnd; c++) {
    const xc = ax + c * dxc;
    const parity = ((c % 2) + 2) % 2;
    for (let row = -2; row < Math.ceil(VH / H) + 2; row++) {
      const yc = ay + parity * (H / 2) + row * H;
      if (yc < -H || yc > VH + H) continue;
      const jutL = hash(c * 2.3 + 4.1, row * 3.3 + 2.7);
      const reachL = fadeL * (0.5 + jutL * 1.0);
      const leftOp = 0.34 * Math.max(0, Math.min(1, 1 - xc / reachL));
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
buildLoginHive();
let _lhTimer;
window.addEventListener('resize', () => { clearTimeout(_lhTimer); _lhTimer = setTimeout(buildLoginHive, 200); });

// Passkeys (WebAuthn): base64url ↔ ArrayBuffer for the browser API.
function b64uToBuf(s) { const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
function bufToB64u(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function passkeysUsable() { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext && !/^\d{1,3}(\.\d{1,3}){3}$/.test(location.hostname)); }
async function passkeyAnswer() {
  const r = await fetch('/api/auth/2fa/passkey/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const o = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(o.error || 'Couldn’t start the passkey check');
  let cred;
  try { cred = await navigator.credentials.get({ publicKey: { ...o, challenge: b64uToBuf(o.challenge), allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: b64uToBuf(c.id) })) } }); }
  catch (e) { throw new Error(e && e.name === 'NotAllowedError' ? 'Cancelled, or no passkey for this account on this device.' : (e && e.message) || 'The passkey didn’t work.'); }
  const a = cred.response;
  return { id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type, response: { clientDataJSON: bufToB64u(a.clientDataJSON), authenticatorData: bufToB64u(a.authenticatorData), signature: bufToB64u(a.signature), userHandle: a.userHandle ? bufToB64u(a.userHandle) : null } };
}

// Two-factor: Plex approved the account; now a code from the authenticator
// app, a recovery code, or a passkey. The server holds the sign-in for 5 min.
function showCodeStep(methods) {
  const face = document.querySelector('.login-face');
  methodsEl.hidden = true; msForm.hidden = true; formOpen(true);
  const form = document.createElement('form');
  form.className = 'login-code';
  form.autocomplete = 'off';
  const label = document.createElement('p');
  label.className = 'dim';
  const input = document.createElement('input');
  input.className = 'input'; input.id = 'mfa-code'; input.maxLength = 11; input.setAttribute('aria-label', 'Two-factor code');
  input.setAttribute('autocapitalize', 'none'); input.setAttribute('autocorrect', 'off'); input.spellcheck = false;
  // Recovery codes have letters and a dash (1a2b3-c4d5e), which the number
  // pad can't type, so the field switches to the normal keyboard for them.
  // iPhones only change the keyboard when the field is focused again.
  const toggle = methods.code && methods.recovery !== false ? document.createElement('button') : null;
  const setRecovery = (on) => {
    input.inputMode = on ? 'text' : 'numeric';
    input.autocomplete = on ? 'off' : 'one-time-code';
    input.placeholder = on ? '1a2b3-c4d5e' : '123456';
    label.textContent = !methods.code ? 'Or enter one of your recovery codes.'
      : on ? 'Enter one of your recovery codes.' : 'Enter the 6-digit code from your authenticator app.';
    if (toggle) toggle.textContent = on ? 'Use the code from your app' : 'Use a recovery code';
  };
  setRecovery(!methods.code);
  if (toggle) {
    toggle.type = 'button'; toggle.className = 'login-link'; toggle.id = 'mfa-recovery';
    toggle.addEventListener('click', () => {
      input.blur();
      setRecovery(input.inputMode !== 'text');
      input.value = '';
      input.focus();
    });
  }
  const go = document.createElement('button');
  go.className = 'btn primary login-btn'; go.type = 'submit'; go.textContent = 'Continue';
  form.append(label, input, go);
  if (toggle) form.append(toggle);
  face.insertBefore(form, statusEl);
  setStatus('');
  const finish = (d) => {
    setStatus(typeof d.recoveryLeft === 'number' ? `Signed in with a recovery code (${d.recoveryLeft} left). Redirecting…` : 'Signed in! Redirecting…');
    setTimeout(() => { location.href = safePath(d.next); }, typeof d.recoveryLeft === 'number' ? 1500 : 0);
  };
  // Passkey first when there is one: it's one tap.
  if (methods.passkey && passkeysUsable()) {
    const pk = document.createElement('button');
    pk.type = 'button'; pk.className = 'btn primary login-btn'; pk.id = 'passkey-btn'; pk.textContent = 'Use a passkey';
    form.insertBefore(pk, label);
    go.className = 'btn login-btn';
    pk.addEventListener('click', async () => {
      pk.disabled = true; setStatus('Waiting for your passkey…');
      try {
        const passkey = await passkeyAnswer();
        const r = await fetch('/api/auth/2fa', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passkey }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.authorized) return finish(d);
        setStatus(d.error || 'The passkey didn’t work.', true);
      } catch (e) { setStatus(e.message, true); }
      pk.disabled = false;
    });
  } else input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = input.value.trim();
    if (!code) return;
    go.disabled = true;
    try {
      const r = await fetch('/api/auth/2fa', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.authorized) return finish(d);
      setStatus(d.error || 'That code didn’t work.', true);
      if (r.status === 401 && /expired|Start again/.test(d.error || '')) { form.remove(); methodsEl.hidden = false; formOpen(false); btn.disabled = false; busy = false; }
      else { input.select(); }
    } catch { setStatus('Could not reach the server. Try again.', true); }
    finally { go.disabled = false; }
  });
}

// ---------------------------------------------------------------- other ways to sign in

// Only a path on this site (no other host, not the API).
function safePath(p) { return typeof p === 'string' && /^\/(?!\/)/.test(p) && !p.startsWith('/api/') ? p : '/'; }
const returnPath = () => `/${location.hash || ''}`;
const ERRORS = {
  oidc_denied: () => 'Sign-in was cancelled.',
  oidc_state: () => 'That sign-in expired or was already used. Try again.',
  oidc_token: (n) => `${n} didn’t accept the sign-in. Try again; if it keeps failing, an admin can check the server log.`,
  oidc_verify: (n) => `${n}’s answer couldn’t be checked. Try again; if it keeps failing, an admin can check the server log.`,
  oidc_error: (n) => `${n} reported a problem with the sign-in. Try again.`,
  oidc_config: (n) => `${n} sign-in isn’t set up correctly. An admin can check the server log.`,
  oidc_off: () => 'That way of signing in is off.',
  oidc_busy: () => 'Too many sign-ins at once. Try again in a minute.',
  oidc_conflict: (n) => `That ${n} username already belongs to another ${n} account here. Ask an admin to check Settings → Users & roles.`,
  not_allowed: (n, who) => `This ${n} account${who ? ` (${who})` : ''} isn’t allowed here. Ask an admin to add it in Settings → Users & roles.`,
};
const native = () => !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
const plugin = (name) => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;

function methodButton(label, onClick, primary) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = `btn login-btn${primary ? ' primary' : ''}`; b.textContent = label;
  b.addEventListener('click', onClick);
  methodsEl.appendChild(b);
  return b;
}

// Jellyfin and Emby: the account's own username and password.
function showPasswordForm(kind, label) {
  methodsEl.hidden = true; msForm.hidden = false; setStatus('');
  formOpen(true);
  document.getElementById('ms-title').textContent = `Sign in with your ${label} account.`;
  msForm.dataset.kind = kind;
  document.getElementById('ms-user').focus();
}
document.getElementById('ms-back').addEventListener('click', () => { msForm.hidden = true; methodsEl.hidden = false; setStatus(''); formOpen(false); });
msForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const go = document.getElementById('ms-go');
  const username = document.getElementById('ms-user').value.trim();
  const password = document.getElementById('ms-pass').value;
  if (!username) return setStatus('Enter your username.', true);
  go.disabled = true; setStatus('Signing in…');
  try {
    const r = await fetch('/api/auth/mediaserver/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: msForm.dataset.kind, username, password, next: returnPath() }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.mfaRequired) { document.getElementById('ms-pass').value = ''; return showCodeStep(d.methods || { code: true, recovery: true }); }
    if (r.ok && d.authorized) { setStatus('Signed in! Redirecting…'); location.href = safePath(d.next); return; }
    setStatus(d.error || 'That didn’t work. Try again.', true);
    document.getElementById('ms-pass').select();
  } catch { setStatus('Could not reach the server. Try again.', true); }
  finally { go.disabled = false; }
});

// OIDC in the iOS app: sign in in Safari (saved passwords and passkeys work
// there), then the server hands back a one-time ticket through arrcc://.
// Only this WebView knows the secret that turns the ticket into a session.
const SECRET_KEY = 'acc:oidc-secret';
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// SHA-256 for pages served over plain http (a LAN address), where
// crypto.subtle isn't available.
function sha256(bytes) {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length; const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes); padded[len] = 0x80;
  new DataView(padded.buffer).setUint32(padded.length - 4, len * 8);
  const w = new Uint32Array(64); const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    const dv = new DataView(padded.buffer, off, 64);
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(i * 4);
    for (let i = 16; i < 64; i++) { const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3); const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((x, i) => { H[i] = (H[i] + x) >>> 0; });
  }
  const out = new Uint8Array(32); const dv = new DataView(out.buffer);
  H.forEach((x, i) => dv.setUint32(i * 4, x));
  return out;
}
const digest = async (text) => { const bytes = new TextEncoder().encode(text); return window.crypto && crypto.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)) : sha256(bytes); };
async function startAppOidc(label) {
  const secretBytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = b64u(secretBytes);
  const hash = b64u(await digest(secret));
  try { sessionStorage.setItem(SECRET_KEY, secret); } catch { /* the redeem step will fail cleanly */ }
  const url = `${location.origin}/api/auth/oidc/start?app=1&handoff=${encodeURIComponent(hash)}&next=${encodeURIComponent(returnPath())}`;
  const browser = plugin('Browser');
  setStatus(`Opening ${label}…`);
  if (browser && browser.open) await browser.open({ url, presentationStyle: 'popover' });
  else location.href = url;
}
function handleAppLink(url, label) {
  let u; try { u = new URL(url); } catch { return; }
  if (u.protocol !== 'arrcc:' || `${u.hostname}${u.pathname}` !== 'auth/oidc') return;
  try { const b = plugin('Browser'); if (b && b.close) b.close(); } catch { /* already closed */ }
  const err = u.searchParams.get('error');
  if (err) return setStatus((ERRORS[err] || ERRORS.oidc_error)(label, u.searchParams.get('who')), true);
  const ticket = u.searchParams.get('ticket');
  let secret = ''; try { secret = sessionStorage.getItem(SECRET_KEY) || ''; sessionStorage.removeItem(SECRET_KEY); } catch { /* none */ }
  if (!ticket || !secret) return setStatus(ERRORS.oidc_state(), true);
  setStatus('Finishing sign-in…');
  location.href = `/api/auth/oidc/redeem?ticket=${encodeURIComponent(ticket)}&secret=${encodeURIComponent(secret)}`;
}

async function initMethods() {
  const q = new URLSearchParams(location.search);
  let m = null;
  try { const r = await fetch('/api/auth/methods', { cache: 'no-store' }); if (r.ok) m = await r.json(); } catch { /* keep the Plex button */ }
  if (!m) return; // an older server, or blocked: Plex as before
  const oidcLabel = (m.oidc && m.oidc.label) || 'SSO';
  btn.hidden = !m.plex;
  const others = [['jellyfin', m.jellyfin], ['emby', m.emby]].filter(([, x]) => x);
  for (const [kind, x] of others) methodButton(`Sign in with ${x.label}`, () => showPasswordForm(kind, x.label), !m.plex && !m.oidc && kind === others[0][0]);
  if (m.oidc) {
    methodButton(`Sign in with ${oidcLabel}`, () => {
      if (native()) startAppOidc(oidcLabel).catch((e) => setStatus(e.message, true));
      else location.href = `/api/auth/oidc/start?next=${encodeURIComponent(returnPath())}`;
    }, !m.plex);
  }
  const count = (m.plex ? 1 : 0) + others.length + (m.oidc ? 1 : 0);
  introEl.textContent = count === 1 && m.plex ? 'Sign in with your Plex account to continue.' : 'Sign in to continue.';
  // Only one way, with a password: show the form straight away.
  if (count === 1 && others.length === 1) { showPasswordForm(others[0][0], others[0][1].label); document.getElementById('ms-back').hidden = true; }
  // Back from the provider, or from the iOS app's Safari sign-in.
  const err = q.get('error');
  if (err) setStatus((ERRORS[err] || ERRORS.oidc_error)(oidcLabel, q.get('who')), true);
  if (q.get('mfa') === '1') {
    try {
      const r = await fetch('/api/auth/2fa/methods', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) showCodeStep(d.methods || { code: true, recovery: true });
      else setStatus(d.error || ERRORS.oidc_state(), true);
    } catch { setStatus('Could not reach the server. Try again.', true); }
  }
  if (m.oidc && native()) {
    const app = plugin('App');
    try { if (app && app.addListener) await app.addListener('appUrlOpen', (e) => e && e.url && handleAppLink(e.url, oidcLabel)); } catch { /* ignore */ }
  }
  if (err || q.get('mfa')) { try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* ignore */ } }
}
initMethods();

// ---------------------------------------------------------------- the iPhone app's keyboard

// The app's Keyboard plugin stops its WebView from moving the page when the
// keyboard opens (the app lays itself out around the keyboard instead), so a
// field in the lower half of this page ended up under the keyboard. Move the
// box up until the field being typed in, its form's button and any message sit
// just above the keyboard. Also turn on the bar above the keyboard (Passwords,
// Done) for saved passwords; the app turns it off again after sign-in.
function installKeyboardLift() {
  const keyboard = plugin('Keyboard');
  const card = document.querySelector('.login-card');
  if (!native() || !keyboard || !keyboard.addListener || !card) return;
  try { Promise.resolve(keyboard.setAccessoryBarVisible && keyboard.setAccessoryBarVisible({ isVisible: true })).catch(() => {}); } catch { /* older app */ }
  let height = 0;
  // How far the box is moved right now (it may be on its way).
  const moved = () => { const t = getComputedStyle(card).transform; return t && t !== 'none' ? new DOMMatrixReadOnly(t).m42 : 0; };
  const lift = () => {
    const field = document.activeElement;
    if (!height || !field || field.tagName !== 'INPUT' || !card.contains(field)) return;
    const now = moved();
    const box = field.getBoundingClientRect();
    let bottom = box.bottom;
    const go = field.form && field.form.querySelector('button[type="submit"]');
    if (go) bottom = Math.max(bottom, go.getBoundingClientRect().bottom);
    if (statusEl.textContent.trim()) bottom = Math.max(bottom, statusEl.getBoundingClientRect().bottom);
    // The plugin measures the keyboard from the bottom of the screen, which is
    // at or below the bottom of the page, so this errs on the high side.
    const keyboardTop = window.innerHeight - height;
    // 12 px above the keyboard, but never past the top of the screen.
    const up = Math.max(0, Math.min(bottom - now + 12 - keyboardTop, box.top - now - 8));
    card.style.transform = up ? `translateY(${-Math.round(up)}px)` : '';
  };
  const shown = (info) => { height = Math.max(0, Number(info && info.keyboardHeight) || 0); lift(); };
  const listen = (name, fn) => { try { Promise.resolve(keyboard.addListener(name, fn)).catch(() => {}); } catch { /* ignore */ } };
  listen('keyboardWillShow', shown);
  listen('keyboardDidShow', shown);
  listen('keyboardWillHide', () => { height = 0; card.style.transform = ''; });
  // Another field, the two-factor step taking the password form's place, or a
  // message under the form.
  document.addEventListener('focusin', lift);
  new MutationObserver(lift).observe(statusEl, { childList: true, subtree: true, characterData: true });
}
installKeyboardLift();

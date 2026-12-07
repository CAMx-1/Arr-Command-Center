// Account names and settings for the sign-in methods besides Plex.
//
// Accounts other than Plex are named "<provider>:<name>" (jellyfin:mum,
// emby:dad, oidc:sam), so they can't be mistaken for a Plex username or email
// (neither can contain a colon) in Users & roles, sessions, two-factor and
// everything else that is kept per account. Plex accounts keep their Plex
// username, as before.

export const PROVIDERS = ['plex', 'jellyfin', 'emby', 'oidc'];
export const PROVIDER_LABEL = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby', oidc: 'SSO' };
const PREFIX = /^(jellyfin|emby|oidc):(.+)$/;

export function providerOf(id) {
  const m = PREFIX.exec(String(id || ''));
  return m ? m[1] : 'plex';
}
export function accountKey(provider, name) {
  const n = String(name || '').trim().toLowerCase();
  return provider === 'plex' ? n : `${provider}:${n}`;
}
/** "mum (Jellyfin)" for jellyfin:mum; a Plex name as it is. */
export function accountLabel(id, { oidcName = 'SSO' } = {}) {
  const m = PREFIX.exec(String(id || ''));
  if (!m) return String(id || '');
  return `${m[2]} (${m[1] === 'oidc' ? oidcName : PROVIDER_LABEL[m[1]]})`;
}

/** auth.jellyfin / auth.emby from config.json. */
export function mediaServerSettings(cfg, kind) {
  const a = (cfg && cfg.auth && cfg.auth[kind]) || {};
  const services = Object.entries((cfg && cfg.services) || {}).filter(([, s]) => s && s.type === kind && s.enabled !== false && s.baseUrl);
  const chosen = a.service ? services.find(([k]) => k === a.service) : services[0];
  return {
    enabled: !!a.enabled,
    serviceKey: chosen ? chosen[0] : null,
    service: chosen ? { ...chosen[1], key: chosen[0] } : null,
    label: chosen ? chosen[1].label || PROVIDER_LABEL[kind] : PROVIDER_LABEL[kind],
    allowAnyUser: !!a.allowAnyUser,
    defaultRole: ['admin', 'user', 'guest'].includes(a.defaultRole) ? a.defaultRole : 'guest',
    adminsAreAdmins: a.adminsAreAdmins !== false,
  };
}

/** Role from the media server itself: its administrators, then "anyone". */
export function mediaServerRole(account, s) {
  if (!account) return null;
  if (account.admin && s.adminsAreAdmins) return 'admin';
  return s.allowAnyUser ? s.defaultRole : null;
}

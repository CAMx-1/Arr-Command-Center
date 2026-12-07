// Who a Seerr request is filed under.
//
// ArrCC calls Seerr with Seerr's API key, which Seerr treats as its owner
// account (user 1) unless an X-API-User header names another user
// (server/middleware/auth.ts in Seerr). Without it every request made in ArrCC
// was filed as the owner's: approved straight away, outside the person's
// request limits, and "requested by" the owner. Seerr decides approval from
// the calling user and limits from the request user (entity/MediaRequest.ts),
// so the header is the only way to get both right.
//
// The signed-in person is matched to a Seerr user: a Plex account by Plex id,
// username or email; a Jellyfin or Emby account by user id or username; an
// OIDC account by its verified email. Someone with no Seerr account is added
// through Seerr's own import (the "Import Plex/Jellyfin users" buttons), but
// only when Seerr itself lets new media-server accounts sign in
// (newPlexLogin); otherwise the request is refused with a plain reason.
// Admins without a Seerr account keep using the owner account.
//
// Only creating requests and issues (and issue comments) is sent as the
// person: approving, declining and the rest stay with the owner account, as
// ArrCC's roles already decide who may do those.

const LIST_TTL = 5 * 60000;
const REFRESH_GAP = 30000; // re-read the user list at most this often on a miss
const MEDIA_SERVER = { 1: 'plex', 2: 'jellyfin', 3: 'emby' };

const lc = (v) => String(v || '').trim().toLowerCase();
// Jellyfin ids come with and without dashes.
const guid = (v) => lc(v).replace(/-/g, '');

/** Which Seerr calls are made as the signed-in person. */
export function filedAsPerson(method, subPath) {
  if (String(method).toUpperCase() !== 'POST') return false;
  const p = String(subPath || '').replace(/^\/+|\/+$/g, '').split('?')[0].toLowerCase();
  return p === 'api/v1/request' || p === 'api/v1/issue' || /^api\/v1\/issue\/\d+\/comment$/.test(p);
}

/**
 * The Seerr user for an account, or null.
 *   account: { provider: 'plex'|'jellyfin'|'emby'|'oidc', id, name, email, emailVerified, plexId, mediaUserId }
 */
export function matchSeerrUser(users, account) {
  if (!account || !Array.isArray(users)) return null;
  const list = users.filter((u) => u && Number.isFinite(Number(u.id)));
  if (account.provider === 'plex') {
    if (account.plexId) {
      const byId = list.find((u) => u.plexId && String(u.plexId) === String(account.plexId));
      if (byId) return byId;
    }
    const names = [account.name, account.email].map(lc).filter(Boolean);
    return list.find((u) => names.includes(lc(u.plexUsername))) || list.find((u) => u.email && names.includes(lc(u.email))) || null;
  }
  if (account.provider === 'jellyfin' || account.provider === 'emby') {
    if (account.mediaUserId) {
      const byId = list.find((u) => u.jellyfinUserId && guid(u.jellyfinUserId) === guid(account.mediaUserId));
      if (byId) return byId;
    }
    const name = lc(account.name);
    return (name && list.find((u) => lc(u.jellyfinUsername) === name)) || null;
  }
  if (account.provider === 'oidc') {
    const email = account.emailVerified ? lc(account.email) : '';
    return (email && list.find((u) => lc(u.email) === email)) || null;
  }
  return null;
}

export function createSeerrRequester({ get, post, now = () => Date.now() }) {
  const lists = new Map(); // service key -> { at, users }
  const settings = new Map(); // service key -> { at, value }
  const misses = new Map(); // `${service}:${account}` -> last refresh on a miss

  async function users(svc, fresh = false) {
    const hit = lists.get(svc.key);
    if (!fresh && hit && now() - hit.at < LIST_TTL) return hit.users;
    const data = await get(svc, 'api/v1/user?take=1000&skip=0&sort=created');
    const list = (data && data.results) || (Array.isArray(data) ? data : []);
    lists.set(svc.key, { at: now(), users: list });
    return list;
  }
  async function publicSettings(svc) {
    const hit = settings.get(svc.key);
    if (hit && now() - hit.at < LIST_TTL) return hit.value;
    const value = (await get(svc, 'api/v1/settings/public').catch(() => null)) || {};
    settings.set(svc.key, { at: now(), value });
    return value;
  }

  // Seerr's own import, for someone it doesn't know yet.
  async function importAccount(svc, account) {
    const s = await publicSettings(svc);
    if (s.newPlexLogin === false) return false;
    const server = MEDIA_SERVER[s.mediaServerType] || null;
    if (account.provider === 'plex' && (!server || server === 'plex')) {
      let plexId = account.plexId;
      if (!plexId) {
        // The people the server is shared with, as Seerr sees them.
        const friends = await get(svc, 'api/v1/settings/plex/users').catch(() => []);
        const names = [account.name, account.email].map(lc).filter(Boolean);
        const f = (Array.isArray(friends) ? friends : []).find((x) => names.includes(lc(x.username)) || names.includes(lc(x.email)) || names.includes(lc(x.title)));
        plexId = f && f.id;
      }
      if (!plexId) return false;
      await post(svc, 'api/v1/user/import-from-plex', { plexIds: [String(plexId)] });
      return true;
    }
    if ((account.provider === 'jellyfin' || account.provider === 'emby') && account.mediaUserId && (server === 'jellyfin' || server === 'emby')) {
      await post(svc, 'api/v1/user/import-from-jellyfin', { jellyfinUserIds: [String(account.mediaUserId)] });
      return true;
    }
    return false;
  }

  /**
   * { userId } to file the request under, { userId: null } for the owner
   * account (no sign-in, or an admin Seerr doesn't know), or { error, status }.
   */
  async function resolve(svc, account, role) {
    if (!account) return { userId: null };
    let found = matchSeerrUser(await users(svc), account);
    const missKey = `${svc.key}:${account.provider}:${lc(account.id)}`;
    if (!found && now() - (misses.get(missKey) || 0) > REFRESH_GAP) {
      misses.set(missKey, now());
      found = matchSeerrUser(await users(svc, true), account);
      if (!found) {
        try { if (await importAccount(svc, account)) found = matchSeerrUser(await users(svc, true), account); }
        catch { /* refused below */ }
      }
    }
    if (found) return { userId: Number(found.id), name: found.displayName || found.plexUsername || found.jellyfinUsername || found.email || '' };
    if (role === 'admin') return { userId: null };
    const label = svc.label || 'Seerr';
    return {
      status: 403,
      error: account.provider === 'oidc' && !account.emailVerified
        ? `${label} can’t tell who you are: your sign-in didn’t include a verified email. Ask an admin to add you in ${label}.`
        : `You don’t have an account in ${label} yet, so requests can’t be filed under your name. Ask an admin to add you in ${label} (Users → Import).`,
    };
  }

  return { resolve, users, forget: (key) => { lists.delete(key); settings.delete(key); } };
}

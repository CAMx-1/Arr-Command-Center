// Sonarr, Radarr and Whisparr libraries on this device. ArrCC's server keeps
// them in memory and versions them (server/libraryStore.js), so the fetchers
// here send the version this device already has and get "not modified" back,
// a few hundred bytes, when nothing changed.
//
// Two copies share the cache:
//   arr:<key>:series|movie            every field (Search, Cleanup, Seerr, …)
//   arr:<key>:series-grid|movie-grid  what the library screens show, about a
//                                     tenth of the size; whatever opens an
//                                     item reads it in full (withFullItem)
import { versioned, notModified, invalidate } from './cache.js';
import { isLocalMode } from './connections.js';
import { toast } from './ui.js';

export function libraryFetcher(api, key, path) {
  return async ({ etag = null } = {}) => {
    const r = await api.proxyVersioned(key, `api/v3/${path}`, etag);
    return r.notModified ? notModified({ refreshing: r.refreshing }) : versioned(r.data, r.etag, { refreshing: r.refreshing });
  };
}

export const gridKey = (key, path) => `arr:${key}:${path}-grid`;

// Local-only mode has no server, so its screens get the whole list (which has
// every field the grid has).
export function gridFetcher(api, key, path) {
  const whole = libraryFetcher(api, key, path);
  return async ({ etag = null } = {}) => {
    if (isLocalMode()) return whole({ etag });
    const r = await api.getVersioned(`/api/library/${encodeURIComponent(key)}/grid`, etag);
    return r.notModified ? notModified({ refreshing: r.refreshing }) : versioned(r.data, r.etag, { refreshing: r.refreshing });
  };
}

// After an add, edit or delete: both copies are out of date.
export function invalidateLibrary(key, path) {
  invalidate(`arr:${key}:${path}`);
  invalidate(gridKey(key, path));
}
export const libraryKeys = (key, path) => [`arr:${key}:${path}`, gridKey(key, path)];

// Open something that needs every field of an item from a library screen
// (file info, seasons, search, edit). It's read from the app itself, so an
// edit starts from what the app has now.
export async function withFullItem(arr, path, item, open) {
  let full;
  try { full = await arr.get(`${path}/${encodeURIComponent(item.id)}`); }
  catch (e) { toast(`${item.title}: ${e.message}`, 'error'); return null; }
  return open(full);
}

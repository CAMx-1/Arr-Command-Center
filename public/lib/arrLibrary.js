// The fetcher for a Sonarr, Radarr or Whisparr library (every series or
// movie), for the shared cache entries arr:<key>:series and arr:<key>:movie.
// ArrCC's server keeps those lists in memory and versions them
// (server/libraryStore.js), so this sends the version this device already has
// and gets "not modified" back, a few hundred bytes, when nothing changed.
// Every screen that reads a library uses this, so they share one copy.
import { versioned, notModified } from './cache.js';

export function libraryFetcher(api, key, path) {
  return async ({ etag = null } = {}) => {
    const r = await api.proxyVersioned(key, `api/v3/${path}`, etag);
    return r.notModified ? notModified({ refreshing: r.refreshing }) : versioned(r.data, r.etag, { refreshing: r.refreshing });
  };
}

// How many series, movies, artists or authors an app has, for the Overview's
// hexagons. The apps have no count endpoint, so a count means reading the
// whole library list, and those are big: Radarr sends about 6 KB per movie
// (9 MB for 1,500 movies). The server reads each list at most once every few
// minutes, shares the number with everyone looking, and sends the page a few
// bytes instead of the list.

const LISTS = {
  sonarr: 'api/v3/series',
  whisparr: 'api/v3/series',
  radarr: 'api/v3/movie',
  lidarr: 'api/v1/artist',
  readarr: 'api/v1/author',
  bindery: 'api/v1/author',
};

export const libraryListPath = (type) => LISTS[type] || null;

// Writes that can change how many there are (adding or deleting a series,
// movie, artist, author or book), as proxied sub-paths.
const LIBRARY_WRITE = /^(?:api\/v\d+\/)?(series|movie|artist|author|book)(\/|$)/i;
export const changesLibrary = (subPath) => LIBRARY_WRITE.test(String(subPath || '').replace(/^\/+/, ''));

// A list's length, or the total a paged answer reports.
export function countOf(data) {
  if (Array.isArray(data)) return data.length;
  const total = Number(data && (data.total ?? data.totalRecords));
  if (data && Number.isFinite(total) && total >= 0) return total;
  return null;
}

// get(svc, path, opts) -> parsed JSON (proxy.js serviceGet).
export function createLibraryCounts({ get, ttlMs = 5 * 60 * 1000, now = () => Date.now() }) {
  const entries = new Map(); // key -> { count, at, gen, pending }

  async function read(svc) {
    if (svc.type === 'bindery') {
      // Bindery pages its authors and reports the total, so one tiny page
      // is enough; an answer without a total is the whole list.
      const page = await get(svc, `${LISTS.bindery}?limit=1&offset=0`, { timeout: 30000 });
      if (!Array.isArray(page) && countOf(page) != null) return countOf(page);
    }
    const count = countOf(await get(svc, LISTS[svc.type], { timeout: 30000 }));
    if (count == null) throw new Error('The app didn’t send a library list');
    return count;
  }

  function refresh(key, svc) {
    let e = entries.get(key);
    if (!e) { e = { count: null, at: 0, gen: 0, pending: null }; entries.set(key, e); }
    if (e.pending) return e.pending;
    const gen = e.gen;
    e.pending = read(svc).then((count) => {
      e.count = count;
      // Changed while it was being read: keep the number, but read it again next time.
      e.at = e.gen === gen ? now() : -Infinity;
      return count;
    }).finally(() => { e.pending = null; });
    return e.pending;
  }

  // The last count straight away (read again in the background once it's
  // older than ttlMs); waits only when there's no count yet.
  async function count(key, svc) {
    if (!LISTS[svc && svc.type]) return null;
    const e = entries.get(key);
    if (e && e.count != null) {
      if (now() - e.at >= ttlMs) refresh(key, svc).catch(() => {});
      return { count: e.count, at: e.at > 0 ? e.at : null };
    }
    await refresh(key, svc);
    const done = entries.get(key);
    return { count: done.count, at: done.at > 0 ? done.at : null };
  }

  // Something was added or deleted: the next request reads the list again.
  function forget(key) {
    const e = entries.get(key);
    if (!e) return;
    e.gen += 1;
    if (e.pending) return; // the read in flight is marked stale when it lands
    entries.delete(key);
  }

  return { count, forget };
}

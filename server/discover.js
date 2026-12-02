// Discover: browse what's trending, popular, coming soon and top rated, by
// genre, studio, network or keyword, plus collections and people. Every
// title is marked as in the library, partly there, or requested.
//
// Titles come from TMDB when there's an API key (Settings → Discover, or the
// TMDB_API_KEY environment variable), else from Seerr when it's connected,
// which has TMDB built in. The key stays on the server. Marks come from every
// Sonarr and Radarr the person can see, and from Seerr's requests.
import { serviceGet } from './proxy.js';

const NS = 'discover';
export const MASK = '••••••••';
const TTL = 15 * 60 * 1000; // TMDB and Seerr answers
const LIB_TTL = 2 * 60 * 1000; // Sonarr/Radarr libraries
const REQ_TTL = 30 * 1000; // Seerr requests
const MAX_CACHE = 400;
export const TMDB_IMAGES = 'https://image.tmdb.org/t/p/';
const SOURCES = ['auto', 'tmdb', 'seerr'];
const MEDIA = new Set(['movie', 'tv']);

const httpError = (status, message) => Object.assign(new Error(message), { status });
const int = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const yearOf = (d) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);

/** Filters from a query string: { year, language, rating }, each checked. */
export function readFilters(q = {}) {
  const year = int(q.year, 1870, 2100);
  const language = /^[a-z]{2}$/.test(String(q.language || '')) ? String(q.language) : null;
  const rating = q.rating !== undefined && q.rating !== '' && Number.isFinite(Number(q.rating)) && Number(q.rating) >= 0 && Number(q.rating) <= 10 ? Number(q.rating) : null;
  return { year, language, rating };
}
const hasFilters = (f) => !!(f.year || f.language || f.rating);
const passes = (item, f) => (!f.year || item.year === f.year) && (!f.language || item.language === f.language) && (!f.rating || (Number(item.rating) || 0) >= f.rating);

// ---------------------------------------------------------------- normalising

/** One title, from TMDB (snake_case) or Seerr (camelCase). */
export function normalizeItem(x, { media, image = TMDB_IMAGES } = {}) {
  if (!x || typeof x !== 'object') return null;
  const mediaType = x.media_type || x.mediaType || media;
  if (!MEDIA.has(mediaType)) return null;
  const date = x.release_date || x.first_air_date || x.releaseDate || x.firstAirDate || '';
  const poster = x.poster_path ?? x.posterPath;
  const backdrop = x.backdrop_path ?? x.backdropPath;
  const info = x.mediaInfo || null;
  return {
    id: Number(x.id), mediaType, title: x.title || x.name || x.original_title || x.original_name || x.originalTitle || x.originalName || 'Untitled',
    date, year: yearOf(date), poster: imageUrl(image, poster, 'w342'), backdrop: imageUrl(image, backdrop, 'w780'),
    overview: x.overview || '', rating: Number(x.vote_average ?? x.voteAverage) || 0, votes: Number(x.vote_count ?? x.voteCount) || 0,
    language: x.original_language || x.originalLanguage || '', popularity: Number(x.popularity) || 0,
    genreIds: x.genre_ids || x.genreIds || [],
    ...(x.character ? { character: x.character } : {}), ...(x.job ? { job: x.job } : {}),
    ...(info && info.status ? { seerr: { status: Number(info.status) } } : {}),
  };
}

export function imageUrl(base, path, size) {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  return `${base}${size}${path.startsWith('/') ? '' : '/'}${path}`;
}

// Details in the shape the details pop-up already reads (Seerr's), with
// absolute image URLs.
function normalizeDetails(d, media, image, fromTmdb) {
  const camel = fromTmdb ? {
    id: d.id, title: d.title, name: d.name, releaseDate: d.release_date, firstAirDate: d.first_air_date, overview: d.overview, tagline: d.tagline,
    genres: d.genres || [], voteAverage: d.vote_average, voteCount: d.vote_count, runtime: d.runtime, episodeRunTime: d.episode_run_time, status: d.status,
    posterPath: d.poster_path, backdropPath: d.backdrop_path, originalLanguage: d.original_language,
    credits: { cast: ((d.credits && d.credits.cast) || []).map((c) => ({ id: c.id, name: c.name, character: c.character, profilePath: c.profile_path, order: c.order })) },
    collection: d.belongs_to_collection ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name, posterPath: d.belongs_to_collection.poster_path } : null,
    externalIds: { tvdbId: (d.external_ids && d.external_ids.tvdb_id) || null, imdbId: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null },
    seasons: (d.seasons || []).map((s) => ({ seasonNumber: s.season_number, name: s.name, episodeCount: s.episode_count })),
    networks: (d.networks || []).map((n) => ({ id: n.id, name: n.name })), productionCompanies: (d.production_companies || []).map((c) => ({ id: c.id, name: c.name })),
  } : { ...d };
  // Seerr's own details carry who requested what; only the status is needed.
  if (camel.mediaInfo) camel.mediaInfo = { status: camel.mediaInfo.status, seasons: (camel.mediaInfo.seasons || []).map((x) => ({ seasonNumber: x.seasonNumber, status: x.status })) };
  const abs = (p, size) => imageUrl(image, p, size);
  return {
    ...camel, mediaType: media,
    posterPath: abs(camel.posterPath, 'w342'), backdropPath: abs(camel.backdropPath, 'w780'),
    credits: { cast: ((camel.credits && camel.credits.cast) || []).slice(0, 30).map((c) => ({ ...c, profilePath: abs(c.profilePath, 'w185') })) },
    collection: camel.collection ? { ...camel.collection, posterPath: abs(camel.collection.posterPath, 'w342') } : null,
  };
}

// ---------------------------------------------------------------- marks

// What a title is in Sonarr/Radarr and Seerr. `index` is built per person
// from the instances they can see.
export function markFor(item, { movies, series, requests }) {
  const key = `${item.mediaType}:${item.id}`;
  let state = null; let detail = '';
  const where = [];
  if (item.mediaType === 'movie') {
    const hits = movies.get(item.id) || [];
    const withFile = hits.filter((m) => m.hasFile);
    if (withFile.length) { state = 'available'; where.push(...withFile.map((m) => m.service)); }
    else if (hits.length) { state = 'wanted'; where.push(...hits.map((m) => m.service)); }
  } else {
    const t = words(item.title);
    const hits = (series.byTmdb.get(item.id) || []).concat(item.tvdbId ? series.byTvdb.get(item.tvdbId) || [] : [])
      .concat(!series.byTmdb.get(item.id) ? (series.byTitle.get(t) || []).filter((s) => !s.tmdbId && (!item.year || !s.year || Math.abs(s.year - item.year) <= 1)) : []);
    const uniq = [...new Map(hits.map((s) => [`${s.service}:${s.id}`, s])).values()];
    if (uniq.some((s) => s.total > 0 && s.have >= s.total)) { state = 'available'; where.push(...uniq.filter((s) => s.total > 0 && s.have >= s.total).map((s) => s.service)); }
    else if (uniq.some((s) => s.have > 0)) { state = 'partial'; where.push(...uniq.filter((s) => s.have > 0).map((s) => s.service)); }
    else if (uniq.length) { state = 'wanted'; where.push(...uniq.map((s) => s.service)); }
  }
  // Seerr: the title's own status, else its request.
  const seerr = (item.seerr && item.seerr.status) || (requests.get(key) || {}).mediaStatus || null;
  const req = requests.get(key);
  let fromSeerr = false;
  if (!state || state === 'wanted') {
    if (seerr === 5) { state = 'available'; fromSeerr = true; }
    else if (seerr === 4) { state = 'partial'; fromSeerr = true; }
    else if (seerr === 2 || seerr === 3 || (req && (req.status === 1 || req.status === 2))) {
      state = 'requested';
      detail = req && req.status === 1 ? 'Waiting for approval in Seerr' : seerr === 3 ? 'Downloading' : 'Requested in Seerr';
    }
  } else if (state === 'partial' && seerr === 5) { state = 'available'; fromSeerr = true; }
  if (!state) return null;
  const places = [...new Set(where)];
  if (state === 'wanted') return { state: 'requested', label: 'Requested', detail: `In ${places.join(', ')}, not downloaded yet` };
  if (state === 'requested') return { state, label: 'Requested', detail };
  const label = state === 'available' ? 'In library' : 'Partly there';
  return { state, label, detail: fromSeerr || !places.length ? (state === 'available' ? 'Available, says Seerr' : 'Partly available, says Seerr') : `In ${places.join(', ')}` };
}

// Just what marks need from a library, so large ones stay small in memory.
export function compactLibrary(kind, items) {
  return (Array.isArray(items) ? items : []).map((x) => (kind === 'movie'
    ? { tmdbId: Number(x.tmdbId) || null, hasFile: !!(x.hasFile || x.movieFile) }
    : { id: x.id, tmdbId: Number(x.tmdbId) || null, tvdbId: Number(x.tvdbId) || null, title: words(x.title), year: Number(x.year) || null, have: Number((x.statistics || {}).episodeFileCount) || 0, total: Number((x.statistics || {}).episodeCount) || 0 }));
}

function buildIndex(lists) {
  const movies = new Map();
  const series = { byTmdb: new Map(), byTvdb: new Map(), byTitle: new Map() };
  const push = (map, k, v) => { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
  for (const { svc, kind, items } of lists) {
    const service = svc.label || svc.key;
    for (const x of items || []) {
      if (kind === 'movie') push(movies, x.tmdbId, { service, hasFile: x.hasFile });
      else {
        const s = { id: x.id, service, tmdbId: x.tmdbId, year: x.year, have: x.have, total: x.total };
        push(series.byTmdb, s.tmdbId, s);
        push(series.byTvdb, x.tvdbId, s);
        push(series.byTitle, x.title, s);
      }
    }
  }
  return { movies, series };
}

// ---------------------------------------------------------------- the service

export function createDiscover({
  cfg, store, allowed = () => true, fetchImpl = (...a) => fetch(...a), getService = serviceGet,
  tmdbBase = 'https://api.themoviedb.org/3', imageBase = TMDB_IMAGES, defaultKey = null, now = () => Date.now(),
} = {}) {
  const cache = new Map();
  const remember = async (key, ttl, fn) => {
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttl) return hit.value;
    const pending = hit && hit.pending;
    if (pending) return pending;
    const p = fn().then((value) => { cache.set(key, { at: now(), value }); if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value); return value; }, (e) => { cache.delete(key); throw e; });
    cache.set(key, { at: -Infinity, pending: p });
    return p;
  };

  const settings = () => ({ source: 'auto', language: 'en-US', ...(store.get(NS, {}) || {}) });
  const keyInfo = () => {
    const saved = settings().tmdbKey;
    if (saved) return { key: saved, fromEnv: false };
    if (process.env.TMDB_API_KEY) return { key: process.env.TMDB_API_KEY, fromEnv: true };
    if (defaultKey) return { key: defaultKey, fromEnv: true };
    return { key: null, fromEnv: false };
  };
  const seerrFor = (role) => Object.entries(cfg.services || {}).map(([k, s]) => ({ ...s, key: k }))
    .find((s) => s.type === 'overseerr' && s.enabled !== false && s.baseUrl && s.apiKey && allowed(role, s.key)) || null;

  /** Where titles come from for this person: { kind: 'tmdb' } | { kind: 'seerr', svc } | null. */
  function sourceFor(role) {
    const pref = settings().source;
    const { key } = keyInfo();
    const seerr = seerrFor(role);
    if (pref === 'seerr' && seerr) return { kind: 'seerr', svc: seerr };
    if (key && pref !== 'seerr') return { kind: 'tmdb', key };
    if (seerr) return { kind: 'seerr', svc: seerr };
    return null;
  }

  async function tmdb(path, params = {}, key = keyInfo().key) {
    if (!key) throw httpError(503, 'Add a TMDB API key in Settings → Discover');
    const url = new URL(`${tmdbBase.replace(/\/+$/, '')}/${path}`);
    const lang = settings().language;
    for (const [k, v] of Object.entries({ language: lang, ...params })) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const bearer = /^eyJ/.test(key);
    if (!bearer) url.searchParams.set('api_key', key);
    const cacheKey = `tmdb:${url.pathname}?${[...url.searchParams].filter(([k]) => k !== 'api_key').map(([k, v]) => `${k}=${v}`).join('&')}`;
    return remember(cacheKey, TTL, async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const r = await fetchImpl(url, { headers: { accept: 'application/json', ...(bearer ? { authorization: `Bearer ${key}` } : {}) }, redirect: 'error', signal: controller.signal });
        if (r.status === 401) throw httpError(502, 'TMDB refused the API key. Check it in Settings → Discover.');
        if (r.status === 404) throw httpError(404, 'TMDB doesn’t have that');
        if (!r.ok) throw httpError(502, `TMDB answered ${r.status}`);
        return await r.json();
      } catch (e) {
        if (e.status) throw e;
        throw httpError(502, e.name === 'AbortError' ? 'TMDB took too long to answer' : `Couldn’t reach TMDB (${e.message})`);
      } finally { clearTimeout(timer); }
    });
  }

  const seerr = (svc, path) => remember(`seerr:${svc.key}:${path}`, TTL, () => getService(svc, `api/v1/${path}`, { timeout: 15000 }).catch((e) => {
    throw httpError(e.status === 404 ? 404 : 502, e.status === 404 ? 'Seerr doesn’t have that' : `Seerr: ${e.message}`);
  }));

  // ---- marks ----
  const arrsFor = (role) => Object.entries(cfg.services || {}).map(([k, s]) => ({ ...s, key: k }))
    .filter((s) => (s.type === 'radarr' || s.type === 'sonarr') && s.enabled !== false && s.baseUrl && s.apiKey && allowed(role, s.key));
  // After a request the next answer re-reads libraries and requests (at most
  // every few seconds, so it can't be used to hammer Sonarr and Radarr).
  let forgotAt = -Infinity;
  function forget(role) {
    if (now() - forgotAt < 5000) return;
    forgotAt = now();
    for (const svc of arrsFor(role)) cache.delete(`lib:${svc.key}`);
    const s = seerrFor(role);
    if (s) cache.delete(`req:${s.key}`);
  }
  async function indexFor(role) {
    const arrs = arrsFor(role);
    const lists = await Promise.all(arrs.map((svc) => {
      const kind = svc.type === 'radarr' ? 'movie' : 'tv';
      return remember(`lib:${svc.key}`, LIB_TTL, () => getService(svc, `api/v3/${kind === 'movie' ? 'movie' : 'series'}`, { timeout: 30000 }).then((items) => compactLibrary(kind, items)))
        .then((items) => ({ svc, kind, items })).catch(() => ({ svc, kind: 'none', items: [] }));
    }));
    const index = buildIndex(lists);
    const s = seerrFor(role);
    index.requests = new Map();
    if (s) {
      try {
        const data = await remember(`req:${s.key}`, REQ_TTL, () => getService(s, 'api/v1/request?take=500&skip=0&filter=all&sort=added', { timeout: 15000 }));
        for (const r of (data && data.results) || []) {
          const m = r.media || {};
          if (!m.tmdbId) continue;
          const k = `${m.mediaType || r.type}:${m.tmdbId}`;
          const prev = index.requests.get(k);
          if (!prev || r.status === 1 || r.status === 2) index.requests.set(k, { status: r.status, mediaStatus: m.status });
        }
      } catch { /* marks without requests */ }
    }
    return index;
  }
  async function mark(items, role) {
    const index = await indexFor(role);
    return items.filter(Boolean).map((it) => { const m = markFor(it, index); return m ? { ...it, mark: m } : it; });
  }

  // ---- lists ----
  const today = () => new Date(now()).toISOString().slice(0, 10);
  function tmdbDiscoverParams(media, f, extra = {}) {
    const p = { include_adult: 'false', ...extra };
    if (f.year) p[media === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = f.year;
    if (f.language) p.with_original_language = f.language;
    if (f.rating) { p['vote_average.gte'] = f.rating; p['vote_count.gte'] = Math.max(Number(p['vote_count.gte']) || 0, 50); }
    return p;
  }
  function seerrDiscoverQuery(media, f, extra = {}) {
    const p = { ...extra };
    if (f.year) {
      const [gte, lte] = media === 'movie' ? ['primaryReleaseDateGte', 'primaryReleaseDateLte'] : ['firstAirDateGte', 'firstAirDateLte'];
      p[gte] = p[gte] && p[gte] > `${f.year}-01-01` ? p[gte] : `${f.year}-01-01`;
      p[lte] = `${f.year}-12-31`;
    }
    if (f.language) p.language = f.language;
    if (f.rating) { p.voteAverageGte = f.rating; p.voteCountGte = Math.max(Number(p.voteCountGte) || 0, 50); }
    return new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  }

  const ROW_TMDB = {
    popular: (media) => ({ sort_by: 'popularity.desc' }),
    top: (media) => ({ sort_by: 'vote_average.desc', 'vote_count.gte': media === 'movie' ? 500 : 200 }),
    upcoming: (media) => (media === 'movie' ? { sort_by: 'popularity.desc', 'primary_release_date.gte': today() } : { sort_by: 'popularity.desc', 'first_air_date.gte': today() }),
  };
  const ROW_SEERR = {
    popular: () => ({ sortBy: 'popularity.desc' }),
    top: (media) => ({ sortBy: 'vote_average.desc', voteCountGte: media === 'movie' ? 500 : 200 }),
    upcoming: (media) => (media === 'movie' ? { sortBy: 'popularity.desc', primaryReleaseDateGte: today() } : { sortBy: 'popularity.desc', firstAirDateGte: today() }),
  };

  async function onePage(src, row, media, page, f) {
    if (src.kind === 'tmdb') {
      if (row === 'trending') return tmdb(`trending/${media}/week`, { page });
      const extra = ROW_TMDB[row](media);
      // A year filter and "coming soon" both limit the dates.
      if (row === 'upcoming' && f.year) { const k = media === 'movie' ? 'primary_release_date' : 'first_air_date'; extra[`${k}.lte`] = `${f.year}-12-31`; if (`${f.year}-01-01` > extra[`${k}.gte`]) extra[`${k}.gte`] = `${f.year}-01-01`; }
      const params = tmdbDiscoverParams(media, row === 'upcoming' ? { ...f, year: null } : f, { page, ...extra });
      return tmdb(`discover/${media}`, params);
    }
    if (row === 'trending') return seerr(src.svc, `discover/trending?page=${page}`);
    const q = seerrDiscoverQuery(media, f, { page, ...ROW_SEERR[row](media) });
    return seerr(src.svc, `discover/${media === 'movie' ? 'movies' : 'tv'}?${q}`);
  }

  const pageOf = (data) => ({ totalPages: Number(data && (data.total_pages ?? data.totalPages)) || 1, results: (data && data.results) || [] });

  async function list({ row = 'trending', media = 'all', page = 1, ...q } = {}, role) {
    if (!['trending', 'popular', 'upcoming', 'top'].includes(row)) throw httpError(400, 'Unknown list');
    if (!['all', 'movie', 'tv'].includes(media)) throw httpError(400, 'Unknown media type');
    const p = int(page, 1, 500) || 1;
    const f = readFilters(q);
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    let items = []; let totalPages = 1;
    if (row === 'trending') {
      // TMDB can't filter what's trending, so with filters (or Seerr's mixed
      // list and one type) look a few pages further for enough matches.
      const want = src.kind === 'seerr' && media !== 'all' ? 12 : hasFilters(f) ? 12 : 1;
      let page = p;
      for (let tries = 0; tries < (want > 1 ? 5 : 1); tries++, page++) {
        const data = pageOf(await onePage(src, row, src.kind === 'tmdb' ? media : 'all', page, f));
        totalPages = data.totalPages;
        items.push(...data.results.map((x) => normalizeItem(x, { image: imageBase })).filter((x) => x && (media === 'all' || x.mediaType === media) && passes(x, f)));
        if (items.length >= want || page >= totalPages) break;
      }
    } else if (media === 'all') {
      const [m, t] = await Promise.all(['movie', 'tv'].map((md) => onePage(src, row, md, p, f).then(pageOf)));
      totalPages = Math.max(m.totalPages, t.totalPages);
      const a = m.results.map((x) => normalizeItem(x, { media: 'movie', image: imageBase }));
      const b = t.results.map((x) => normalizeItem(x, { media: 'tv', image: imageBase }));
      for (let i = 0; i < Math.max(a.length, b.length); i++) { if (a[i]) items.push(a[i]); if (b[i]) items.push(b[i]); }
    } else {
      const data = pageOf(await onePage(src, row, media, p, f));
      totalPages = data.totalPages;
      items = data.results.map((x) => normalizeItem(x, { media, image: imageBase }));
    }
    return { source: src.kind, page: p, totalPages: Math.min(totalPages, 500), results: await mark(items.filter(Boolean), role) };
  }

  const BROWSE = { genre: ['with_genres', 'genre'], studio: ['with_companies', 'studio'], network: ['with_networks', 'network'], keyword: ['with_keywords', 'keywords'] };
  const SORTS = {
    popular: [{ sort_by: 'popularity.desc' }, { sortBy: 'popularity.desc' }],
    top: [{ sort_by: 'vote_average.desc', 'vote_count.gte': 200 }, { sortBy: 'vote_average.desc', voteCountGte: 200 }],
    newest: [{ sort_by: 'primary_release_date.desc' }, { sortBy: 'primary_release_date.desc' }],
  };
  async function browse({ media = 'movie', by, id, page = 1, sort = 'popular', ...q } = {}, role) {
    if (!MEDIA.has(media)) throw httpError(400, 'Pick movies or TV');
    if (!BROWSE[by]) throw httpError(400, 'Browse by genre, studio, network or keyword');
    const ids = String(id || '').split(',').map((x) => int(x, 1, 1e9)).filter(Boolean);
    if (!ids.length || ids.length > 5) throw httpError(400, 'Bad id');
    if (by === 'network' && media !== 'tv') throw httpError(400, 'Networks are for TV');
    const p = int(page, 1, 500) || 1;
    const f = readFilters(q);
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    const [tSort, sSort] = SORTS[sort] || SORTS.popular;
    let data;
    if (src.kind === 'tmdb') {
      const s = { ...tSort };
      if (media === 'tv' && s.sort_by === 'primary_release_date.desc') s.sort_by = 'first_air_date.desc';
      if (s.sort_by && s.sort_by.endsWith('_date.desc')) s[media === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte'] = today();
      data = await tmdb(`discover/${media}`, tmdbDiscoverParams(media, f, { page: p, ...s, [BROWSE[by][0]]: ids.join(by === 'keyword' ? '|' : ',') }));
    } else {
      if (by === 'studio' && media === 'tv') throw httpError(400, 'Seerr can’t list TV by studio; pick a network');
      const s = { ...sSort };
      if (media === 'tv' && s.sortBy === 'primary_release_date.desc') s.sortBy = 'first_air_date.desc';
      data = await seerr(src.svc, `discover/${media === 'movie' ? 'movies' : 'tv'}?${seerrDiscoverQuery(media, f, { page: p, ...s, [BROWSE[by][1]]: ids.join(',') })}`);
    }
    const { totalPages, results } = pageOf(data);
    return { source: src.kind, page: p, totalPages: Math.min(totalPages, 500), results: await mark(results.map((x) => normalizeItem(x, { media, image: imageBase })), role) };
  }

  async function genres({ media = 'movie' } = {}, role) {
    if (!MEDIA.has(media)) throw httpError(400, 'Pick movies or TV');
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    const data = src.kind === 'tmdb' ? (await tmdb(`genre/${media}/list`)).genres : await seerr(src.svc, `genres/${media}`);
    return (Array.isArray(data) ? data : []).map((g) => ({ id: g.id, name: g.name }));
  }

  async function search({ type, q } = {}, role) {
    if (!['company', 'keyword'].includes(type)) throw httpError(400, 'Search companies or keywords');
    const term = String(q || '').trim().slice(0, 100);
    if (!term) return [];
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    const data = src.kind === 'tmdb' ? await tmdb(`search/${type}`, { query: term }) : await seerr(src.svc, `search/${type}?query=${encodeURIComponent(term)}`);
    return ((data && data.results) || []).slice(0, 20).map((x) => ({ id: x.id, name: x.name, ...(x.origin_country || x.originCountry ? { country: x.origin_country || x.originCountry } : {}) }));
  }

  async function title(media, id, role) {
    if (!MEDIA.has(media)) throw httpError(400, 'Pick movies or TV');
    const n = int(id, 1, 1e9);
    if (!n) throw httpError(400, 'Bad id');
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    let details; let recs = [];
    if (src.kind === 'tmdb') {
      const d = await tmdb(`${media}/${n}`, { append_to_response: 'credits,external_ids,recommendations' });
      details = normalizeDetails(d, media, imageBase, true);
      recs = ((d.recommendations && d.recommendations.results) || []).map((x) => normalizeItem(x, { media, image: imageBase }));
    } else {
      const [d, r] = await Promise.all([seerr(src.svc, `${media}/${n}`), seerr(src.svc, `${media}/${n}/recommendations?page=1`).catch(() => null)]);
      details = normalizeDetails(d, media, imageBase, false);
      recs = ((r && r.results) || []).map((x) => normalizeItem(x, { media, image: imageBase }));
    }
    const self = normalizeItem({ ...details, posterPath: null, backdropPath: null, mediaType: media, tvdbId: undefined }, { media, image: imageBase });
    const [marked] = await mark([{ ...self, tvdbId: details.externalIds && details.externalIds.tvdbId }], role);
    return { ...details, source: src.kind, mark: marked.mark || null, recommendations: await mark(recs.slice(0, 20), role) };
  }

  async function collection(id, role) {
    const n = int(id, 1, 1e9);
    if (!n) throw httpError(400, 'Bad id');
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    const d = src.kind === 'tmdb' ? await tmdb(`collection/${n}`) : await seerr(src.svc, `collection/${n}`);
    const parts = (d.parts || []).map((x) => normalizeItem(x, { media: 'movie', image: imageBase })).filter(Boolean).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    return {
      id: d.id, name: d.name, overview: d.overview || '', source: src.kind,
      poster: imageUrl(imageBase, d.poster_path ?? d.posterPath, 'w342'), backdrop: imageUrl(imageBase, d.backdrop_path ?? d.backdropPath, 'w780'),
      parts: await mark(parts, role),
    };
  }

  async function person(id, role) {
    const n = int(id, 1, 1e9);
    if (!n) throw httpError(400, 'Bad id');
    const src = sourceFor(role);
    if (!src) throw httpError(503, 'Discover needs a TMDB API key (Settings → Discover) or Seerr');
    let p; let credits;
    if (src.kind === 'tmdb') { p = await tmdb(`person/${n}`, { append_to_response: 'combined_credits' }); credits = p.combined_credits || {}; }
    else { [p, credits] = await Promise.all([seerr(src.svc, `person/${n}`), seerr(src.svc, `person/${n}/combined_credits`).catch(() => ({}))]); }
    const seen = new Map();
    for (const c of [...(credits.cast || []), ...(credits.crew || []).filter((c) => /^(Director|Creator|Screenplay|Writer|Novel)$/.test(c.job || ''))]) {
      const it = normalizeItem(c, { image: imageBase });
      if (!it) continue;
      const k = `${it.mediaType}:${it.id}`;
      const prev = seen.get(k);
      if (prev) { if (it.job && !prev.job) prev.job = it.job; continue; }
      seen.set(k, it);
    }
    const all = [...seen.values()].sort((a, b) => b.votes - a.votes || b.popularity - a.popularity).slice(0, 80);
    return {
      id: p.id, name: p.name, biography: p.biography || '', birthday: p.birthday || null, deathday: p.deathday || null,
      placeOfBirth: p.place_of_birth || p.placeOfBirth || null, knownFor: p.known_for_department || p.knownForDepartment || '',
      profile: imageUrl(imageBase, p.profile_path ?? p.profilePath, 'w342'), source: src.kind,
      credits: await mark(all, role),
    };
  }

  function status(role) {
    const src = sourceFor(role);
    const s = seerrFor(role);
    return { source: src ? src.kind : null, seerr: s ? { key: s.key, label: s.label || s.key } : null, hasKey: !!keyInfo().key };
  }

  // ---- settings (admins) ----
  function readSettings() {
    const s = settings(); const k = keyInfo();
    return { tmdbKey: s.tmdbKey ? MASK : '', fromEnv: k.fromEnv, source: SOURCES.includes(s.source) ? s.source : 'auto', language: s.language || 'en-US' };
  }
  async function saveSettings(body = {}) {
    const cur = settings();
    const next = { ...cur };
    if (body.source !== undefined) { if (!SOURCES.includes(body.source)) throw httpError(400, 'Source must be auto, tmdb or seerr'); next.source = body.source; }
    if (body.language !== undefined) { if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(String(body.language))) throw httpError(400, 'Language looks like en-US'); next.language = body.language; }
    if (body.tmdbKey !== undefined && body.tmdbKey !== MASK) {
      const key = String(body.tmdbKey || '').trim();
      if (!key) delete next.tmdbKey;
      else {
        if (!/^[A-Za-z0-9._-]{20,400}$/.test(key)) throw httpError(400, 'That doesn’t look like a TMDB API key or read access token');
        cache.clear();
        await tmdb('configuration', {}, key); // refuses a key TMDB doesn't accept
        next.tmdbKey = key;
      }
    }
    store.set(NS, next);
    cache.clear();
    return readSettings();
  }

  return { list, browse, genres, search, title, collection, person, status, readSettings, saveSettings, sourceFor, forget };
}

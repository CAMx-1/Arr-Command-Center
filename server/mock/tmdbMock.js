// The demo's TMDB (MOCK=1): the parts of the v3 API that Discover uses, over
// the catalogue in tmdbData.js, and drawn posters at /t/p/<size>/<file>.svg.
import express from 'express';
import { MOVIES, SHOWS, PEOPLE, COLLECTIONS, COMPANIES, NETWORKS, KEYWORDS, GENRES, listFields, titleOf, personPath, collectionPath } from './tmdbData.js';

export const MOCK_TMDB_KEY = 'MOCK_TMDB_KEY_0123456789abcdef';
const PAGE = 20;

const pageOf = (list, page) => {
  const p = Math.max(1, Number(page) || 1);
  return { page: p, total_pages: Math.max(1, Math.ceil(list.length / PAGE)), total_results: list.length, results: list.slice((p - 1) * PAGE, p * PAGE).map(listFields) };
};
const dateOf = (x) => x.release_date || x.first_air_date || '';
const anyOf = (v) => String(v || '').split(/[|,]/).map(Number).filter(Boolean);

// TMDB's discover filters, as far as the demo needs them.
export function discover(kind, q) {
  let list = kind === 'movie' ? MOVIES : SHOWS;
  const genres = anyOf(q.with_genres);
  if (genres.length) list = list.filter((x) => (String(q.with_genres).includes('|') ? genres.some((g) => x.genre_ids.includes(g)) : genres.every((g) => x.genre_ids.includes(g))));
  if (q.with_companies) list = list.filter((x) => anyOf(q.with_companies).some((c) => (x.companies || []).includes(c)));
  if (q.with_networks) list = list.filter((x) => anyOf(q.with_networks).some((c) => (x.networks || []).includes(c)));
  if (q.with_keywords) list = list.filter((x) => anyOf(q.with_keywords).some((c) => (x.keywords || []).includes(c)));
  const year = q.primary_release_year || q.first_air_date_year;
  if (year) list = list.filter((x) => dateOf(x).startsWith(String(year)));
  const gte = q['primary_release_date.gte'] || q['first_air_date.gte']; const lte = q['primary_release_date.lte'] || q['first_air_date.lte'];
  if (gte) list = list.filter((x) => dateOf(x) >= gte);
  if (lte) list = list.filter((x) => dateOf(x) && dateOf(x) <= lte);
  if (q.with_original_language) list = list.filter((x) => x.original_language === q.with_original_language);
  if (q['vote_average.gte']) list = list.filter((x) => x.vote_average >= Number(q['vote_average.gte']));
  if (q['vote_count.gte']) list = list.filter((x) => x.vote_count >= Number(q['vote_count.gte']));
  const sort = String(q.sort_by || 'popularity.desc');
  const key = sort.startsWith('vote_average') ? (x) => x.vote_average : sort.includes('date') ? (x) => dateOf(x) : (x) => x.popularity;
  list = [...list].sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
  return pageOf(list, q.page);
}

const credit = (x, extra) => ({ ...listFields(x), ...extra });

export function details(kind, id) {
  const x = (kind === 'movie' ? MOVIES : SHOWS).find((m) => m.id === id);
  if (!x) return null;
  const cast = (x.cast || []).map((pid, i) => { const p = PEOPLE.find((q) => q[0] === pid); return p ? { id: p[0], name: p[1], character: `Role ${i + 1}`, profile_path: personPath(p[0]), order: i } : null; }).filter(Boolean);
  const similar = (kind === 'movie' ? MOVIES : SHOWS).filter((m) => m.id !== id && m.genre_ids.some((g) => x.genre_ids.includes(g))).slice(0, 12);
  return {
    ...listFields(x), genres: x.genre_ids.map((g) => ({ id: g, name: (GENRES[kind].find(([gid]) => gid === g) || [g, 'Other'])[1] })),
    tagline: '', status: dateOf(x) > new Date().toISOString().slice(0, 10) ? (kind === 'movie' ? 'Post Production' : 'In Production') : (kind === 'movie' ? 'Released' : 'Returning Series'),
    ...(kind === 'movie' ? { runtime: 120 + (id % 50), imdb_id: `tt${String(id).padStart(7, '0')}`, belongs_to_collection: x.collection ? { id: x.collection, name: COLLECTIONS[x.collection].name, poster_path: collectionPath(x.collection) } : null, production_companies: (x.companies || []).map((c) => ({ id: c, name: COMPANIES[c] })) }
      : { episode_run_time: [45], number_of_seasons: 2, seasons: [{ season_number: 1, name: 'Season 1', episode_count: 8 }, { season_number: 2, name: 'Season 2', episode_count: 10 }], networks: (x.networks || []).map((n) => ({ id: n, name: NETWORKS[n] })) }),
    credits: { cast, crew: [] },
    external_ids: { tvdb_id: x.tvdbId || null, imdb_id: `tt${String(id).padStart(7, '0')}` },
    recommendations: { page: 1, results: similar.map(listFields), total_pages: 1 },
  };
}

export function person(id) {
  const p = PEOPLE.find((q) => q[0] === id);
  if (!p) return null;
  const cast = [...MOVIES, ...SHOWS].filter((x) => (x.cast || []).includes(id)).map((x, i) => credit(x, { character: `Role ${i + 1}` }));
  return { id, name: p[1], known_for_department: p[2], birthday: p[3], deathday: null, place_of_birth: p[4], biography: p[5], profile_path: personPath(id), combined_credits: { cast, crew: [] } };
}

export function collection(id) {
  const c = COLLECTIONS[id];
  if (!c) return null;
  return { id, name: c.name, overview: c.overview, poster_path: collectionPath(id), backdrop_path: collectionPath(id), parts: MOVIES.filter((m) => m.collection === id).map(listFields) };
}

export const searchCompanies = (q) => Object.entries(COMPANIES).filter(([, n]) => n.toLowerCase().includes(String(q || '').toLowerCase())).map(([id, name]) => ({ id: Number(id), name, origin_country: 'US' }));
export const searchKeywords = (q) => Object.entries(KEYWORDS).filter(([, n]) => n.includes(String(q || '').toLowerCase())).map(([id, name]) => ({ id: Number(id), name }));
export const trending = (media, page) => pageOf([...(media !== 'tv' ? MOVIES : []), ...(media !== 'movie' ? SHOWS : [])].filter((x) => dateOf(x) <= new Date().toISOString().slice(0, 10)).sort((a, b) => b.popularity * (dateOf(b) > '2024' ? 1.6 : 1) - a.popularity * (dateOf(a) > '2024' ? 1.6 : 1)), page);

// A drawn poster: a gradient and shapes from the id, and the title's first
// letter (cards print the title over it).
function svg(kind, id, wide) {
  const title = id ? titleOf(kind.replace('backdrop-', ''), id) : '';
  let hash = 0; for (const ch of `${kind}${id}`) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360; const hue2 = (hue + 40 + (hash % 60)) % 360;
  const [w, h] = wide ? [780, 439] : kind === 'person' ? [300, 450] : [342, 513];
  const r = (n) => (hash >> n) % 100 / 100;
  const shapes = [0, 4, 8].map((n, i) => `<circle cx="${Math.round(w * r(n))}" cy="${Math.round(h * r(n + 2))}" r="${Math.round(Math.min(w, h) * (0.25 + 0.2 * r(n + 1)))}" fill="hsla(${(hue + i * 25) % 360},70%,${55 + i * 8}%,0.22)"/>`).join('');
  const letter = (title.replace(/^(the|a|an)\s+/i, '').match(/[A-Za-z0-9\u00C0-\u024F]/) || [''])[0].toUpperCase();
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const mark = kind === 'person'
    ? `<circle cx="${w / 2}" cy="${h * 0.36}" r="${w * 0.2}" fill="rgba(255,255,255,.28)"/><rect x="${w * 0.22}" y="${h * 0.58}" width="${w * 0.56}" height="${h * 0.42}" rx="${w * 0.28}" fill="rgba(255,255,255,.22)"/>`
    : `<text x="50%" y="58%" text-anchor="middle" dominant-baseline="middle" font-family="Georgia, serif" font-weight="700" font-size="${Math.round(h * 0.55)}" fill="rgba(255,255,255,0.16)">${esc(letter)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},58%,42%)"/><stop offset="1" stop-color="hsl(${hue2},55%,16%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>${shapes}${mark}</svg>`;
}

export function makeTmdb() {
  const app = express();
  // Images need no key, like TMDB's image CDN.
  app.get('/t/p/:size/:file', (req, res) => {
    const m = /^mock-((?:backdrop-)?(?:movie|tv)|person|collection)-(\d+)\.svg$/.exec(req.params.file);
    // Other names (real TMDB paths some demo data uses) get a plain drawn poster.
    const [kind, id] = m ? [m[1], Number(m[2])] : ['movie', 0];
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(svg(kind, id, /^backdrop/.test(kind) || /^w(780|1280)$/.test(req.params.size)));
  });
  app.use('/3', (req, res, next) => {
    const bearer = (/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1];
    if (req.query.api_key === MOCK_TMDB_KEY || bearer === MOCK_TMDB_KEY) return next();
    res.status(401).json({ status_code: 7, status_message: 'Invalid API key: You must be granted a valid key.', success: false });
  });
  const one = (fn) => (req, res) => { const v = fn(req); return v ? res.json(v) : res.status(404).json({ status_code: 34, status_message: 'The resource you requested could not be found.' }); };
  app.get('/3/configuration', (req, res) => res.json({ images: { secure_base_url: 'https://image.tmdb.org/t/p/', poster_sizes: ['w342'] } }));
  app.get('/3/trending/:media/:window', (req, res) => res.json(trending(req.params.media, req.query.page)));
  app.get('/3/discover/:kind', (req, res) => (['movie', 'tv'].includes(req.params.kind) ? res.json(discover(req.params.kind, req.query)) : res.status(404).end()));
  app.get('/3/genre/:kind/list', (req, res) => res.json({ genres: (GENRES[req.params.kind] || []).map(([id, name]) => ({ id, name })) }));
  app.get('/3/search/company', (req, res) => res.json({ page: 1, results: searchCompanies(req.query.query), total_pages: 1 }));
  app.get('/3/search/keyword', (req, res) => res.json({ page: 1, results: searchKeywords(req.query.query), total_pages: 1 }));
  app.get('/3/movie/:id', one((req) => details('movie', Number(req.params.id))));
  app.get('/3/tv/:id', one((req) => details('tv', Number(req.params.id))));
  app.get('/3/person/:id', one((req) => person(Number(req.params.id))));
  app.get('/3/collection/:id', one((req) => collection(Number(req.params.id))));
  return app;
}

// ---------------------------------------------------------------- Seerr's view of the same catalogue

const camel = (x, mediaInfo) => {
  const isTv = x.media_type === 'tv' || !!x.first_air_date || !!x.name;
  return {
    id: x.id, mediaType: isTv ? 'tv' : 'movie',
    ...(isTv ? { name: x.name, originalName: x.original_name, firstAirDate: x.first_air_date } : { title: x.title, originalTitle: x.original_title, releaseDate: x.release_date }),
    genreIds: x.genre_ids, originalLanguage: x.original_language, voteAverage: x.vote_average, voteCount: x.vote_count, popularity: x.popularity, overview: x.overview,
    posterPath: x.poster_path, backdropPath: x.backdrop_path, ...(x.character ? { character: x.character } : {}), ...(mediaInfo ? { mediaInfo } : {}),
  };
};
const seerrPage = (p, info) => ({ page: p.page, totalPages: p.total_pages, totalResults: p.total_results, results: p.results.map((x) => camel(x, info(x))) });

// Seerr's discover query, as TMDB's.
function tmdbQuery(q, kind) {
  const out = { page: q.page, sort_by: q.sortBy, with_genres: q.genre, with_keywords: q.keywords, with_original_language: q.language, 'vote_average.gte': q.voteAverageGte, 'vote_count.gte': q.voteCountGte };
  if (kind === 'movie') Object.assign(out, { with_companies: q.studio, 'primary_release_date.gte': q.primaryReleaseDateGte, 'primary_release_date.lte': q.primaryReleaseDateLte });
  else Object.assign(out, { with_networks: q.network, 'first_air_date.gte': q.firstAirDateGte, 'first_air_date.lte': q.firstAirDateLte });
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && v !== ''));
}

/** Discover routes for the Seerr mock. `mediaInfo(type, tmdbId)` gives a title's Seerr status. */
export function mountSeerrDiscoverMock(app, { mediaInfo = () => null } = {}) {
  const info = (x) => mediaInfo(x.media_type || (x.first_air_date ? 'tv' : 'movie'), x.id);
  app.get('/api/v1/discover/movies', (req, res) => res.json(seerrPage(discover('movie', tmdbQuery(req.query, 'movie')), info)));
  app.get('/api/v1/discover/tv', (req, res) => res.json(seerrPage(discover('tv', tmdbQuery(req.query, 'tv')), info)));
  app.get('/api/v1/genres/:kind', (req, res) => res.json((GENRES[req.params.kind] || []).map(([id, name]) => ({ id, name }))));
  app.get('/api/v1/search/company', (req, res) => res.json({ page: 1, totalPages: 1, results: searchCompanies(req.query.query) }));
  app.get('/api/v1/search/keyword', (req, res) => res.json({ page: 1, totalPages: 1, results: searchKeywords(req.query.query) }));
  app.get('/api/v1/collection/:id', (req, res) => {
    const c = collection(Number(req.params.id));
    if (!c) return res.status(404).json({ message: 'Collection not found' });
    res.json({ id: c.id, name: c.name, overview: c.overview, posterPath: c.poster_path, backdropPath: c.backdrop_path, parts: c.parts.map((x) => camel(x, info(x))) });
  });
  app.get('/api/v1/person/:id/combined_credits', (req, res) => {
    const p = person(Number(req.params.id));
    if (!p) return res.status(404).json({ message: 'Person not found' });
    res.json({ id: p.id, cast: p.combined_credits.cast.map((x) => camel(x, info(x))), crew: [] });
  });
  app.get('/api/v1/person/:id', (req, res) => {
    const p = person(Number(req.params.id));
    if (!p) return res.status(404).json({ message: 'Person not found' });
    res.json({ id: p.id, name: p.name, biography: p.biography, birthday: p.birthday, deathday: null, placeOfBirth: p.place_of_birth, knownForDepartment: p.known_for_department, profilePath: p.profile_path });
  });
  for (const kind of ['movie', 'tv']) {
    app.get(`/api/v1/${kind}/:id/recommendations`, (req, res) => {
      const d = details(kind, Number(req.params.id));
      res.json({ page: 1, totalPages: 1, totalResults: d ? d.recommendations.results.length : 0, results: d ? d.recommendations.results.map((x) => camel({ ...x, media_type: kind }, info({ ...x, media_type: kind }))) : [] });
    });
  }
}

/** A catalogue title's details as Seerr returns them, or null. */
export function seerrDetails(kind, id) {
  const d = details(kind, id);
  if (!d) return null;
  return {
    ...camel({ ...d, media_type: kind }), genres: d.genres, tagline: d.tagline, status: d.status,
    ...(kind === 'movie' ? { runtime: d.runtime, collection: d.belongs_to_collection ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name, posterPath: d.belongs_to_collection.poster_path } : null }
      : { episodeRunTime: d.episode_run_time, seasons: d.seasons.map((s) => ({ seasonNumber: s.season_number, name: s.name, episodeCount: s.episode_count })) }),
    credits: { cast: d.credits.cast.map((c) => ({ id: c.id, name: c.name, character: c.character, profilePath: c.profile_path, order: c.order })), crew: [] },
    externalIds: { tvdbId: d.external_ids.tvdb_id, imdbId: d.external_ids.imdb_id },
  };
}

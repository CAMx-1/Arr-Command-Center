import { h, mount, spinner, empty, openModal, closeModal, fmtBytes, copyable, toast } from '../lib/ui.js';
import { loadSubtitleStatus, bazarrServices } from '../lib/bazarrStatus.js';
import { cachedGet } from '../lib/cache.js';
import { gridFetcher, gridKey } from '../lib/arrLibrary.js';
import { quickAddControls, seerrResolver, idResolver } from '../lib/quickAdd.js';
import { openInArr } from '../app.js';
import { openSeasonModal, openMovieRequestModal } from './overseerr.js';
import { normalizeRatings, providersFor, guessRegion } from '../lib/ratings.js';
import { openPerson, openCollection, titleSection, discoverStatus, discoverUrl, marksChanged } from '../lib/discoverUI.js';

const TMDB_IMG = 'https://image.tmdb.org/t/p/';
// Discover sends whole image URLs; Seerr sends TMDB paths.
const img = (path, size) => (!path ? null : /^https?:\/\//.test(path) ? path : `${TMDB_IMG}${size}${path}`);

function findMetadataProvider(ctx) {
  // Seerr (Overseerr/Jellyseerr) exposes rich TMDB data (incl. cast) via its API.
  return ctx.state.services.find((s) => s.type === 'overseerr');
}

// Open a details popout for a movie/show.
//   opts: { mediaType: 'movie'|'tv', tmdbId, fallback: { title, year, overview, genres, rating, posterUrl }, discover, details }
// `details`: reads the library item in full, for its overview and genres
// when neither Seerr nor TMDB has the title (library screens list less).
// `discover` (from the Discover page) reads the details through
// /api/discover, which also brings "More like this". Elsewhere Seerr is
// asked first, then Discover's TMDB key if there's no Seerr.
export async function openDetailModal(ctx, opts) {
  const { mediaType, tmdbId, fallback = {} } = opts;
  const body = h('div', {}, spinner());
  openModal({ title: fallback.title || 'Details', body, wide: true });

  let data = null;
  const provider = findMetadataProvider(ctx);
  const media = mediaType === 'tv' ? 'tv' : 'movie';
  const fromDiscover = () => ctx.api.getJson(discoverUrl(`/api/discover/title/${media}/${encodeURIComponent(tmdbId)}`)).catch(() => null);
  if (tmdbId && opts.discover) data = await fromDiscover();
  if (!data && provider && tmdbId) {
    try {
      data = await ctx.api.seerr(provider.key).get(`${media}/${tmdbId}`);
    } catch { /* fall back below */ }
  }
  if (!data && tmdbId && !provider) data = await fromDiscover();
  let shown = fallback;
  if (!data && typeof opts.details === 'function' && !(fallback.overview && fallback.genres)) {
    const full = await Promise.resolve().then(opts.details).catch(() => null);
    if (full) shown = { ...fallback, overview: fallback.overview || full.overview, genres: fallback.genres || full.genres };
  }
  if (!body.isConnected) return;
  renderDetail(body, data, shown, mediaType, !!(provider || data));
  hydrateDiscoverExtras(body, ctx, data);
  // Library status + Add/Request actions load after the details so the popup
  // never waits on Sonarr/Radarr.
  const slot = body.querySelector('.detail-actions');
  if (slot) hydrateDetailActions(slot, ctx, { mediaType, tmdbId, data, fallback, provider }).catch(() => mount(slot));
  const extra = body.querySelector('.detail-extra');
  if (extra && provider && tmdbId) hydrateRatingsAndProviders(extra, ctx, provider, mediaType, tmdbId, data).catch(() => mount(extra));
}

// Find the title in any configured Sonarr/Radarr library (the library
// screens' copy: it has the ids and titles, and is a tenth of the size).
async function findInLibrary(ctx, mediaType, { tmdbId, tvdbId }) {
  const type = mediaType === 'tv' ? 'sonarr' : 'radarr';
  const path = mediaType === 'tv' ? 'series' : 'movie';
  const arrs = (ctx.state.services || []).filter((s) => s.type === type && s.configured !== false);
  for (const svc of arrs) {
    try {
      const items = await cachedGet(gridKey(svc.key, path), gridFetcher(ctx.api, svc.key, path), 300000);
      const hit = (items || []).find((it) => (tmdbId && it.tmdbId === tmdbId) || (tvdbId && it.tvdbId === tvdbId));
      if (hit) return { svc, item: hit };
    } catch { /* unreachable instance: keep looking */ }
  }
  return null;
}

const SEERR_STATUS = { 2: 'Requested', 3: 'Processing', 4: 'Partially available', 5: 'Available' };

async function hydrateDetailActions(slot, ctx, { mediaType, tmdbId, data, fallback, provider }) {
  if (!tmdbId) { mount(slot); return; }
  const title = (data && (data.title || data.name)) || fallback.title || 'this title';
  const tvdbId = (data && data.externalIds && data.externalIds.tvdbId) || fallback.tvdbId || null;
  const found = await findInLibrary(ctx, mediaType, { tmdbId, tvdbId });
  if (found) {
    mount(slot, h('div', { class: 'detail-actions-row' },
      h('span', { class: 'pill ok' }, `In ${found.svc.label}`),
      h('button', { class: 'btn sm primary', type: 'button', onclick: () => openInArr({ svc: found.svc, title: found.item.title }) }, `Open in ${found.svc.label}`)));
    return;
  }
  const st = data && data.mediaInfo && data.mediaInfo.status;
  const r = { id: tmdbId, mediaType, title: data && data.title, name: data && data.name, firstAirDate: data && data.firstAirDate };
  const canRequest = provider && (!st || st === 1 || (mediaType === 'tv' && st === 4));
  const request = () => {
    marksChanged();
    const seerr = ctx.api.seerr(provider.key);
    const c = { service: { key: provider.key } };
    return mediaType === 'tv' ? openSeasonModal(seerr, c, r, title) : openMovieRequestModal(seerr, c, r, title);
  };
  const requestLabel = mediaType === 'tv' ? (st === 4 ? 'Request more seasons' : 'Request') : 'Request';
  const year = (data && (data.releaseDate || data.firstAirDate) || '').slice(0, 4) || fallback.year;
  const qa = quickAddControls({
    services: ctx.state.services, mediaType, title,
    resolveItem: provider ? seerrResolver(provider, r) : idResolver({ mediaType, tmdbId, tvdbId, title, year }),
    extraActions: canRequest ? [h('button', { class: 'btn sm', type: 'button', onclick: request }, 'Request via Seerr…')] : [],
  });
  const mark = data && data.mark;
  const statusPill = SEERR_STATUS[st] ? h('span', { class: `pill ${st >= 5 ? 'ok' : 'info'}` }, SEERR_STATUS[st])
    : mark ? h('span', { class: `pill ${mark.state === 'available' ? 'ok' : mark.state === 'partial' ? 'info' : 'warn'}`, title: mark.detail || null }, mark.label)
      : h('span', { class: 'pill info' }, 'Not in library');
  if (qa.available) { mount(slot, h('div', { class: 'detail-actions-row' }, statusPill, ...qa.actions), qa.panel); return; }
  mount(slot, h('div', { class: 'detail-actions-row' }, statusPill,
    canRequest ? h('button', { class: 'btn sm primary', type: 'button', onclick: request }, requestLabel) : null));
}

function renderDetail(root, data, fallback, mediaType, hasProvider) {
  // Merge live TMDB data over the fallback fields.
  const title = (data && (data.title || data.name)) || fallback.title || 'Unknown';
  const dateStr = (data && (data.releaseDate || data.firstAirDate)) || fallback.date || '';
  const year = dateStr ? new Date(dateStr).getFullYear() : (fallback.year || '');
  const overview = (data && data.overview) || fallback.overview || 'No description available.';
  const tagline = data && data.tagline;
  const genres = (data && (data.genres || []).map((g) => g.name)) || fallback.genres || [];
  const rating = data ? data.voteAverage : fallback.rating;
  const voteCount = data && data.voteCount;
  const runtime = data ? (data.runtime || (data.episodeRunTime && data.episodeRunTime[0])) : fallback.runtime;
  const status = data && data.status;
  const posterUrl = img(data && data.posterPath, 'w300') || fallback.posterUrl;
  const backdropUrl = img(data && data.backdropPath, 'w780');
  const cast = (data && data.credits && data.credits.cast) || [];

  const hero = h('div', { class: 'detail-hero', style: backdropUrl ? { backgroundImage: `linear-gradient(180deg, rgba(20,22,38,0.35), rgba(20,22,38,0.92)), url("${backdropUrl}")` } : {} },
    h('div', { class: 'detail-hero-inner' },
      posterUrl ? h('img', { class: 'detail-poster', src: posterUrl, alt: '' }) : h('div', { class: 'detail-poster placeholder' }, mediaType === 'tv' ? '' : ''),
      h('div', { class: 'detail-heading' },
        h('div', { class: 'detail-title' }, title, year ? h('span', { class: 'detail-year' }, ` (${year})`) : null),
        tagline ? h('div', { class: 'detail-tagline' }, tagline) : null,
        h('div', { class: 'detail-badges' },
          (rating != null && rating !== 0) ? h('span', { class: 'rating-badge' }, '★ ', Number(rating).toFixed(1), voteCount ? h('span', { class: 'dim' }, ` (${formatCount(voteCount)})`) : null) : null,
          runtime ? h('span', { class: 'pill muted' }, `${runtime} min`) : null,
          status ? h('span', { class: 'pill info' }, status) : null,
          h('span', { class: 'pill muted' }, mediaType === 'tv' ? 'TV' : 'Movie'),
        ),
        genres.length ? h('div', { class: 'detail-genres' }, ...genres.slice(0, 5).map((g) => h('span', { class: 'genre-chip' }, g))) : null,
      ),
    ),
  );

  const overviewEl = h('div', { class: 'detail-section' },
    h('div', { class: 'section-title' }, 'Overview'),
    h('p', { class: 'detail-overview' }, overview),
  );

  let castEl;
  if (cast.length) {
    castEl = h('div', { class: 'detail-section' },
      h('div', { class: 'section-title' }, 'Cast'),
      h('div', { class: 'cast-strip' }, ...cast.slice(0, 20).map((p) => castCard(p))),
    );
  } else if (!hasProvider) {
    castEl = h('div', { class: 'detail-section' }, h('div', { class: 'dim', style: { fontSize: '13px' } }, 'Cast info needs a Seerr service configured.'));
  } else {
    castEl = null;
  }

  const actions = h('div', { class: 'detail-actions', 'aria-live': 'polite' });
  const extra = h('div', { class: 'detail-extra', 'aria-live': 'polite' });
  const collection = data && data.collection && data.collection.id ? h('div', { class: 'detail-section detail-collection' },
    h('div', { class: 'dc-collection-link' },
      data.collection.posterPath ? h('img', { src: img(data.collection.posterPath, 'w154'), alt: '', loading: 'lazy' }) : null,
      h('div', { class: 'row-main' }, h('div', { class: 'dim' }, 'Part of'), h('div', { class: 'row-title' }, data.collection.name)),
      h('button', { class: 'btn sm', type: 'button', dataset: { collectionId: String(data.collection.id) } }, 'See the collection'))) : null;
  const more = h('div', { class: 'detail-more' });
  mount(root, hero, actions, extra, overviewEl, collection, castEl, more);
}

// Cast pages, the collection and "More like this" (Discover's).
function hydrateDiscoverExtras(root, ctx, data) {
  if (!data) return;
  for (const el of root.querySelectorAll('.cast-card[data-person-id]')) {
    el.classList.add('clickable');
    el.setAttribute('role', 'button'); el.tabIndex = 0;
    const open = () => openPerson(ctx, el.dataset.personId);
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  const btn = root.querySelector('[data-collection-id]');
  if (btn) btn.addEventListener('click', () => openCollection(ctx, btn.dataset.collectionId));
  const more = root.querySelector('.detail-more');
  const recs = (data.recommendations || []).filter((r) => r && r.id);
  if (more && recs.length) {
    discoverStatus().catch(() => null).then((status) => {
      if (!more.isConnected) return;
      mount(more, h('div', { class: 'section-title' }, 'More like this'), titleSection(ctx, { status, items: recs, first: 12, step: 12, small: true }));
    });
  }
}

function castCard(person) {
  const photo = img(person.profilePath, 'w185');
  return h('div', { class: 'cast-card', dataset: person.id ? { personId: String(person.id) } : null, title: person.id ? `${person.name}: films and series` : null },
    photo ? h('img', { class: 'cast-photo', src: photo, alt: '', loading: 'lazy', onerror: function () { this.replaceWith(h('div', { class: 'cast-photo placeholder' }, '')); } }) : h('div', { class: 'cast-photo placeholder' }, ''),
    h('div', { class: 'cast-name' }, person.name),
    person.character ? h('div', { class: 'cast-char' }, person.character) : null,
  );
}

function formatCount(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k votes`;
  return `${n} votes`;
}

// Storage / file info modal for a Sonarr series or Radarr movie (the "Info"
// action). `item` is the raw arr resource; `isTv` selects series vs movie fields.
function arrInfoRow(label, value) {
  return h('div', { class: 'setting-row' },
    h('span', { class: 'dim' }, label),
    h('span', { class: 'right', style: { textAlign: 'right', maxWidth: '72%', wordBreak: 'break-all' } }, value),
  );
}

export function openArrFileInfo(label, isTv, item, arr, ctx) {
  const stats = item.statistics || {};
  const hasFile = isTv ? (stats.episodeFileCount > 0) : item.hasFile;
  const size = isTv ? stats.sizeOnDisk : item.sizeOnDisk;
  const mf = item.movieFile;
  const quality = mf && mf.quality && mf.quality.quality && mf.quality.quality.name;
  const rows = [
    arrInfoRow('Service', label),
    arrInfoRow('Status', hasFile ? 'Downloaded' : 'Missing'),
  ];
  if (item.path) rows.push(arrInfoRow('Stored in', copyable(item.path)));
  if (size) rows.push(arrInfoRow('Size on disk', fmtBytes(size)));
  if (!isTv && mf) {
    if (mf.relativePath) rows.push(arrInfoRow('Grabbed file', copyable(mf.relativePath)));
    if (mf.size) rows.push(arrInfoRow('File size', fmtBytes(mf.size)));
    if (quality) rows.push(arrInfoRow('Quality', quality));
  }
  if (isTv && item.statistics) rows.push(arrInfoRow('Episodes on disk', `${stats.episodeFileCount ?? 0} / ${stats.episodeCount ?? 0}`));
  const body = h('div', {}, ...rows);
  // For TV, list the individual episode files (path, size, quality) on demand.
  let filesEl = null;
  if (isTv && arr && item.id) {
    filesEl = h('div', { style: { marginTop: '16px' } }, h('div', { class: 'section-title', style: { margin: '0 0 8px' } }, 'Files'), spinner());
    body.appendChild(filesEl);
  }
  // Subtitle status from Bazarr (when one is configured).
  const subsEl = ctx && item.id && bazarrServices(ctx.state && ctx.state.services).length
    ? h('div', { style: { marginTop: '16px' } }, h('div', { class: 'section-title', style: { margin: '0 0 8px' } }, 'Subtitles'), spinner())
    : null;
  if (subsEl) body.appendChild(subsEl);
  openModal({
    title: `${item.title}${item.year ? ` (${item.year})` : ''}`,
    body,
    footer: h('div', { style: { display: 'flex', justifyContent: 'flex-end', width: '100%' } },
      h('button', { class: 'btn', onclick: closeModal }, 'Close'),
    ),
  });
  if (subsEl) hydrateSubtitles(subsEl, ctx, isTv, item.id);
  if (filesEl) {
    cachedGet(`arr:${item.id}:episodefile`, () => arr.get(`episodefile?seriesId=${item.id}`), 120000)
      .then((files) => {
        const list = (files || []).slice().sort((a, b) => String(a.relativePath || '').localeCompare(String(b.relativePath || '')));
        if (!list.length) { mount(filesEl, h('div', { class: 'section-title', style: { margin: '0 0 8px' } }, 'Files'), h('div', { class: 'dim' }, 'No files on disk')); return; }
        mount(filesEl,
          h('div', { class: 'section-title', style: { margin: '0 0 8px' } }, `Files (${list.length})`),
          h('div', { class: 'list', style: { maxHeight: '340px', overflowY: 'auto' } }, ...list.map(episodeFileRow)),
        );
      })
      .catch(() => { mount(filesEl, h('div', { class: 'section-title', style: { margin: '0 0 8px' } }, 'Files'), h('div', { class: 'dim' }, 'Could not load files')); });
  }
}

const langPills = (langs, cls) => langs.map((l) => h('span', { class: `pill ${cls}` }, l));

async function hydrateSubtitles(el, ctx, isTv, id) {
  const head = (text) => h('div', { class: 'section-title', style: { margin: '0 0 8px' } }, text);
  const found = await loadSubtitleStatus(ctx.api, ctx.state.services, { isTv, id });
  if (!found) { mount(el, head('Subtitles'), h('div', { class: 'dim' }, 'Not found in Bazarr')); return; }
  const { svc, bz, status } = found;
  const run = async (btn, paths, done) => {
    btn.disabled = true;
    try { for (const p of paths) await bz.patch(p); toast(done, 'success'); hydrateSubtitles(el, ctx, isTv, id); }
    catch (e) { toast(e.message || 'Search failed', 'error'); btn.disabled = false; }
  };
  const searchBtn = (label, paths, done) => { const b = h('button', { class: 'btn sm primary', onclick: () => run(b, paths, done) }, label); return b; };
  const source = h('span', { class: 'dim', style: { fontSize: '12px' } }, ` · ${svc.label}`);
  if (!isTv) {
    mount(el, head('Subtitles'),
      h('div', { class: 'meta-line' },
        status.have.length ? h('span', { class: 'dim' }, 'Have:') : null, ...langPills(status.have, 'ok'),
        status.missing.length ? h('span', { class: 'dim' }, 'Missing:') : null, ...langPills(status.missing, 'warn'),
        !status.have.length && !status.missing.length ? h('span', { class: 'dim' }, 'No subtitle languages wanted') : null,
        source),
      status.searchPaths.length ? h('div', { style: { marginTop: '8px' } }, searchBtn('Search missing subtitles', status.searchPaths, 'Subtitle search finished')) : null);
    return;
  }
  const rows = status.missing.slice(0, 50).map((m) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '13px' } }, m.label),
      h('div', { class: 'meta-line' }, h('span', { class: 'dim' }, 'Missing:'), ...langPills(m.langs, 'warn'))),
    h('div', { class: 'row-actions' }, searchBtn('Search', m.searchPaths, 'Subtitle search finished'))));
  mount(el, head(`Subtitles · ${status.complete}/${status.episodes} episodes complete`),
    h('div', { class: 'meta-line' }, status.have.length ? h('span', { class: 'dim' }, 'Languages on disk:') : null, ...langPills(status.have, 'ok'), source),
    rows.length ? h('div', { class: 'list', style: { maxHeight: '300px', overflowY: 'auto', marginTop: '8px' } }, ...rows) : h('div', { class: 'dim', style: { marginTop: '6px' } }, 'Every episode has its subtitles'),
    status.missing.length > 50 ? h('div', { class: 'dim' }, `+${status.missing.length - 50} more`) : null,
    status.searchAllPath ? h('div', { style: { marginTop: '8px' } }, searchBtn(`Search all ${status.missing.length} missing`, [status.searchAllPath], 'Series subtitle search finished')) : null);
}

function episodeFileRow(f) {
  const q = f.quality && f.quality.quality && f.quality.quality.name;
  return h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title', style: { fontSize: '13px' } }, copyable(f.relativePath || `Season ${f.seasonNumber}`)),
      h('div', { class: 'meta-line', style: { marginTop: '2px' } },
        f.seasonNumber != null ? h('span', { class: 'pill muted' }, `S${String(f.seasonNumber).padStart(2, '0')}`) : null,
        f.size ? h('span', {}, fmtBytes(f.size)) : null,
        q ? h('span', { class: 'pill info' }, q) : null,
      ),
    ),
  );
}

// Rotten Tomatoes / IMDb scores and where the title streams in the viewer's
// region (TMDB/JustWatch data via Seerr). Both are optional extras.
async function hydrateRatingsAndProviders(slot, ctx, provider, mediaType, tmdbId, data) {
  const seerr = ctx.api.seerr(provider.key);
  const ratingsPath = mediaType === 'tv' ? `tv/${tmdbId}/ratings` : `movie/${tmdbId}/ratingscombined`;
  const ratings = normalizeRatings(await seerr.get(ratingsPath).catch(() => null));
  const where = providersFor(data && data.watchProviders, guessRegion());
  const parts = [];
  if (ratings.length) {
    parts.push(h('div', { class: 'detail-ratings' }, ...ratings.map((r) => {
      const icon = r.source === 'imdb' ? 'IMDb' : r.source === 'rt-critics' ? (r.tone === 'rotten' ? '🍅✕' : '🍅') : (r.tone === 'rotten' ? '🍿✕' : '🍿');
      const inner = [h('span', { class: 'rating-src', 'aria-hidden': 'true' }, icon), h('strong', {}, r.value), h('span', { class: 'dim' }, r.label)];
      return r.url
        ? h('a', { class: `rating-chip ${r.tone}`, href: r.url, target: '_blank', rel: 'noopener noreferrer', title: `${r.label} on ${r.source === 'imdb' ? 'IMDb' : 'Rotten Tomatoes'}` }, ...inner)
        : h('span', { class: `rating-chip ${r.tone}` }, ...inner);
    })));
  }
  if (where) {
    const group = (label, items) => (items.length ? h('div', { class: 'wp-group' }, h('span', { class: 'quick-add-label' }, label),
      h('div', { class: 'wp-list' }, ...items.slice(0, 8).map((p) => h('span', { class: 'wp-item', title: p.name },
        p.logo ? h('img', { src: p.logo, alt: '', loading: 'lazy', width: '28', height: '28' }) : null, h('span', {}, p.name))))) : null);
    parts.push(h('div', { class: 'detail-watch' },
      h('div', { class: 'section-title', style: { margin: '0 0 6px' } }, `Where to watch · ${where.region}`),
      group('Stream', where.stream), group('Free', where.free), group('Rent', where.rent), group('Buy', where.buy),
      where.link ? h('a', { class: 'dim wp-more', href: where.link, target: '_blank', rel: 'noopener noreferrer' }, 'All options (JustWatch via TMDB) ↗') : null));
  }
  mount(slot, ...parts);
}

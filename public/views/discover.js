// Discover: what's trending, popular, coming soon and top rated, and
// browsing by genre, studio, network or keyword, with year, language and
// rating filters. Every title says whether it's in the library, partly there
// or requested. Titles come from TMDB or Seerr (server/discover.js).
//
// Each list shows 24 titles in a honeycomb like the Overview's (or as a list
// or table) and More shows the next 24. The page keeps its place in the
// address: #/discover?media=tv&rating=7, or &view=browse&by=genre&id=18&name=Drama.
import { h, mount, empty, spinner } from '../lib/ui.js';
import { roleAllows } from '../lib/roleUi.js';
import { viewToggle } from '../lib/viewMode.js';
import { discoverStatus, titleSection, discoverUrl, discoverMode, DISCOVER_VIEW, MARK_CLASS } from '../lib/discoverUI.js';

const ROWS = [['trending', 'Trending this week'], ['popular', 'Popular'], ['upcoming', 'Coming soon'], ['top', 'Top rated']];
const LANGUAGES = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['hi', 'Hindi'], ['pt', 'Portuguese'], ['sv', 'Swedish'], ['da', 'Danish'], ['no', 'Norwegian'], ['nl', 'Dutch'], ['pl', 'Polish'], ['ru', 'Russian'], ['tr', 'Turkish'], ['th', 'Thai']];
const RATINGS = [['', 'Any rating'], ['5', '★ 5 and up'], ['6', '★ 6 and up'], ['7', '★ 7 and up'], ['8', '★ 8 and up']];
// TMDB ids of well-known studios and networks (anything else: search).
const STUDIOS = [[420, 'Marvel Studios'], [3, 'Pixar'], [2, 'Walt Disney Pictures'], [174, 'Warner Bros. Pictures'], [33, 'Universal Pictures'], [4, 'Paramount'], [5, 'Columbia Pictures'], [127928, '20th Century Studios'], [41077, 'A24'], [521, 'DreamWorks Animation'], [10342, 'Studio Ghibli'], [923, 'Legendary'], [3172, 'Blumhouse'], [1632, 'Lionsgate'], [21, 'Amazon MGM Studios'], [128064, 'DC Studios'], [90733, 'Neon'], [6704, 'Illumination']];
const NETWORKS = [[213, 'Netflix'], [49, 'HBO'], [2739, 'Disney+'], [2552, 'Apple TV+'], [1024, 'Prime Video'], [453, 'Hulu'], [3186, 'Max'], [4330, 'Paramount+'], [3353, 'Peacock'], [88, 'FX'], [174, 'AMC'], [67, 'Showtime'], [4, 'BBC One'], [6, 'NBC'], [16, 'CBS'], [2, 'ABC'], [1112, 'Crunchyroll'], [318, 'Starz']];

const filterParams = (p) => Object.fromEntries(['year', 'language', 'rating'].filter((k) => p[k]).map((k) => [k, p[k]]));
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();

export async function renderDiscover(root, ctx) {
  const params = ctx.params || {};
  const media = ['movie', 'tv'].includes(params.media) ? params.media : 'all';
  let status;
  mount(root, spinner());
  try { status = await discoverStatus(); }
  catch (e) { mount(root, empty('⚠', 'Discover isn’t available', e.message)); return; }
  if (!status.source) {
    mount(root, empty('🧭', 'Discover needs TMDB or Seerr',
      roleAllows('admin') ? 'Add a TMDB API key in Settings → Services → Discover (free from themoviedb.org), or connect Seerr.' : 'Ask an admin to add a TMDB API key or connect Seerr.',
      roleAllows('admin') ? { label: 'Open Settings', onClick: () => ctx.go('settings', { tab: 'services', open: 'discover' }) } : null));
    return;
  }
  // Filters and views change this page in place; opening a browse list is a
  // new page (Back returns).
  const set = (patch) => { ctx.setParams(patch); renderDiscover(root, ctx); };
  const go = (patch) => {
    const next = { ...params };
    for (const [k, v] of Object.entries(patch)) { if (v === '' || v === null || v === undefined) delete next[k]; else next[k] = String(v); }
    ctx.go('discover', next);
  };
  ctx.setActions(
    mediaToggle(media, (m) => set({ media: m === 'all' ? '' : m })),
    viewToggle(DISCOVER_VIEW, () => renderDiscover(root, ctx), discoverMode(), { table: true }));
  const bar = filterBar(params, (patch) => set(patch));
  const note = h('div', { class: 'dc-source dim' }, status.source === 'tmdb' ? 'Titles from TMDB' : `Titles from ${status.seerr ? status.seerr.label : 'Seerr'}`, ' · ', legend());
  const pageOf = (url) => (page) => ctx.api.getJson(discoverUrl(`${url}&page=${page}`));
  if (params.view === 'browse' && params.by && params.id) {
    const bmedia = params.by === 'network' ? 'tv' : params.by === 'studio' ? 'movie' : params.bmedia === 'tv' || params.bmedia === 'movie' ? params.bmedia : media === 'tv' ? 'tv' : 'movie';
    const sort = ['popular', 'top', 'newest'].includes(params.sort) ? params.sort : 'popular';
    const tools = h('div', { class: 'dc-grid-tools' },
      // Keywords are shared by movies and TV; genre ids aren't.
      params.by === 'keyword' ? segmented([['movie', 'Movies'], ['tv', 'TV']], bmedia, (m) => set({ bmedia: m, media: media === 'all' ? '' : m })) : null,
      selectEl('Sort', [['popular', 'Most popular'], ['top', 'Top rated'], ['newest', 'Newest']], sort, (v) => set({ sort: v })));
    const label = { genre: 'Genre', studio: 'Studio', network: 'Network', keyword: 'Keyword' }[params.by];
    const head = h('div', { class: 'dc-grid-head' },
      h('button', { class: 'btn sm', type: 'button', onclick: () => go({ view: '', by: '', id: '', name: '', sort: '', bmedia: '' }) }, '‹ Discover'),
      h('h2', { class: 'dc-grid-title' }, `${label}: ${params.name || params.id}`), h('span', { class: 'cfg-spacer' }), tools);
    const list = titleSection(ctx, { status, load: pageOf(`/api/discover/browse?${qs({ media: bmedia, by: params.by, id: params.id, sort, ...filterParams(params) })}`) });
    mount(root, h('div', { class: 'dc-page' }, head, bar, note, list));
    return;
  }
  const rows = h('div', { class: 'dc-rows' });
  mount(root, h('div', { class: 'dc-page' }, bar, note, rows, browseSection(ctx, media, status, go)));
  for (const [row, title] of ROWS) {
    rows.appendChild(h('section', { class: 'dc-row', dataset: { row } },
      h('h2', { class: 'section-title dc-row-title' }, title),
      titleSection(ctx, { status, load: pageOf(`/api/discover/list?${qs({ row, media, ...filterParams(params) })}`) })));
  }
}

// ---------------------------------------------------------------- browse

function chips(list, onPick) {
  return h('div', { class: 'dc-chips' }, ...list.map(([id, name]) => h('button', { class: 'chip dc-chip', type: 'button', onclick: () => onPick(id, name) }, name)));
}

function browseSection(ctx, media, status, set) {
  const open = (by, id, name, extra = {}) => set({ view: 'browse', by, id: String(id), name, sort: '', ...extra });
  const genreMedia = media === 'tv' ? 'tv' : 'movie';
  const genres = h('div', { class: 'dc-chips' }, spinner());
  ctx.api.getJson(`/api/discover/genres?media=${genreMedia}`).then((list) => {
    if (!genres.isConnected) return;
    mount(genres, ...chips(list.map((g) => [g.id, g.name]), (id, name) => open('genre', id, name, { bmedia: genreMedia })).childNodes);
  }).catch((e) => mount(genres, h('span', { class: 'dim' }, e.message)));
  const searchBox = (type, placeholder, by) => {
    const input = h('input', { class: 'input dc-search', type: 'search', placeholder, 'aria-label': placeholder, autocapitalize: 'off', spellcheck: 'false' });
    const out = h('div', { class: 'dc-chips' });
    let timer = 0; let run = 0;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = input.value.trim(); const id = ++run;
        if (!q) { mount(out); return; }
        try {
          const list = await ctx.api.getJson(`/api/discover/search?${qs({ type, q })}`);
          if (id !== run) return;
          mount(out, ...(list.length ? chips(list.map((x) => [x.id, x.name]), (xid, name) => open(by, xid, name, by === 'keyword' ? { bmedia: genreMedia } : {})).childNodes : [h('span', { class: 'dim' }, 'No matches')]));
        } catch (e) { mount(out, h('span', { class: 'dim' }, e.message)); }
      }, 300);
    });
    return h('div', { class: 'dc-search-wrap' }, input, out);
  };
  return h('div', { class: 'dc-browse' },
    h('div', { class: 'section-title' }, 'Browse'),
    h('div', { class: 'dc-browse-grid' },
      h('div', { class: 'card dc-browse-card' }, h('h3', {}, media === 'tv' ? 'TV genres' : 'Genres'), genres),
      media !== 'tv' ? h('div', { class: 'card dc-browse-card' }, h('h3', {}, 'Studios'), chips(STUDIOS, (id, name) => open('studio', id, name)), searchBox('company', 'Find a studio', 'studio')) : null,
      media !== 'movie' ? h('div', { class: 'card dc-browse-card' }, h('h3', {}, 'Networks'), chips(NETWORKS, (id, name) => open('network', id, name))) : null,
      h('div', { class: 'card dc-browse-card' }, h('h3', {}, 'Keywords'), h('p', { class: 'dim cfg-note' }, 'Anything TMDB tags titles with: time travel, heist, based on a novel…'), searchBox('keyword', 'Find a keyword', 'keyword'))));
}

// ---------------------------------------------------------------- controls

function segmented(options, current, onPick) {
  return h('div', { class: 'view-toggle', role: 'group' }, ...options.map(([v, label]) => h('button', { class: `view-seg${v === current ? ' active' : ''}`, type: 'button', 'aria-pressed': String(v === current), onclick: () => { if (v !== current) onPick(v); } }, label)));
}

function mediaToggle(media, onPick) {
  return segmented([['all', 'All'], ['movie', 'Movies'], ['tv', 'TV']], media, onPick);
}

function selectEl(label, options, value, onChange) {
  const sel = h('select', { class: 'input dc-select', 'aria-label': label }, ...options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value || '') ? 'selected' : null }, l)));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function filterBar(params, set) {
  const thisYear = new Date().getFullYear();
  const years = [['', 'Any year'], ...Array.from({ length: thisYear + 3 - 1950 }, (_, i) => { const y = thisYear + 2 - i; return [String(y), String(y)]; })];
  const active = ['year', 'language', 'rating'].some((k) => params[k]);
  return h('div', { class: 'dc-filters', role: 'group', 'aria-label': 'Filters' },
    selectEl('Year', years, params.year, (v) => set({ year: v })),
    selectEl('Original language', [['', 'Any language'], ...LANGUAGES], params.language, (v) => set({ language: v })),
    selectEl('Rating', RATINGS, params.rating, (v) => set({ rating: v })),
    active ? h('button', { class: 'btn sm', type: 'button', onclick: () => set({ year: '', language: '', rating: '' }) }, 'Clear filters') : null);
}

function legend() {
  return h('span', { class: 'dc-legend' }, ...[['available', 'In library'], ['partial', 'Partly there'], ['requested', 'Requested']].map(([s, l]) => h('span', { class: `pill ${MARK_CLASS[s]}` }, l)));
}

export const _test = { filterParams, qs };

// Discover's shared pieces: titles marked "In library", "Partly there" or
// "Requested" as hexagons (laid out like the Overview's), list rows or a
// table, sections with a More button, request buttons, and the person and
// collection pages. Data comes from /api/discover/* (server/discover.js),
// which reads TMDB or Seerr.
import { h, mount, toast, openModal, closeModal, spinner, empty, rootFolderLabel, poster } from './ui.js';
import { api } from './api.js';
import { layoutHoneycomb, HEX_STEP } from './honeycomb.js';
import { compactTable } from './tableView.js';
import { pageOverride } from './viewMode.js';
import { roleAllows } from './roleUi.js';
import { invalidateLibrary } from './arrLibrary.js';
import { buildAddPayload, getAddDefaults, setAddDefaults, initialAddChoices } from './addDefaults.js';
import { arrInstances, instanceOptions } from './quickAdd.js';
import { openSeasonModal, openMovieRequestModal } from '../views/overseerr.js';

export const MARK_CLASS = { available: 'ok', partial: 'info', requested: 'warn' };
const GRADIENTS = ['#6366f1,#1e1b4b', '#db2777,#3b0764', '#0891b2,#082f49', '#16a34a,#052e16', '#d97706,#431407', '#7c3aed,#1e1b4b'];
const gradientFor = (item) => `linear-gradient(160deg, ${GRADIENTS[(Number(item.id) || 0) % GRADIENTS.length].split(',').join(', ')})`;

// After a request, the next answer re-reads what's in the libraries.
let stale = false;
export const marksChanged = () => { stale = true; };
/** `url` with fresh=1 once after a request. */
export function discoverUrl(url) {
  if (!stale) return url;
  stale = false;
  return `${url}${url.includes('?') ? '&' : '?'}fresh=1`;
}

let statusAt = 0; let statusP = null;
/** Forget the cached status (after Discover's settings change). */
export const resetDiscoverStatus = () => { statusP = null; };
/** { source: 'tmdb'|'seerr'|null, seerr: { key, label } | null, hasKey }, cached for a minute. */
export function discoverStatus({ fresh = false } = {}) {
  if (fresh || !statusP || Date.now() - statusAt > 60000) { statusAt = Date.now(); statusP = api.getJson('/api/discover/status').catch((e) => { statusP = null; throw e; }); }
  return statusP;
}

export const yearText = (item) => (item.year ? String(item.year) : item.date ? item.date.slice(0, 4) : '');
export function subLine(item) {
  return [yearText(item), item.mediaType === 'tv' ? 'TV' : 'Movie', item.rating ? `★ ${Number(item.rating).toFixed(1)}` : ''].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- requests

/** Request through Seerr: its own dialogs (folder, profile, seasons). */
export function requestWithSeerr(seerrSvc, item) {
  marksChanged();
  const seerr = api.seerr(seerrSvc.key);
  const c = { service: { key: seerrSvc.key } };
  const r = { id: item.id, mediaType: item.mediaType, title: item.title, name: item.title };
  return item.mediaType === 'tv' ? openSeasonModal(seerr, c, r, item.title) : openMovieRequestModal(seerr, c, r, item.title);
}

/** The card's button: Request (Seerr), + Seasons, or + Add (Sonarr/Radarr, from the details). */
export function requestButton(ctx, item, status) {
  if (!roleAllows('write')) return null;
  const m = item.mark && item.mark.state;
  if (m === 'available' || m === 'requested') return null;
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  if (status && status.seerr) {
    return h('button', { class: 'btn sm primary', type: 'button', dataset: { needs: 'write' }, onclick: stop(() => requestWithSeerr(status.seerr, item)) }, m === 'partial' ? '+ Seasons' : 'Request');
  }
  if (m === 'partial') return null;
  if (arrInstances(ctx.state.services, item.mediaType).length) {
    return h('button', { class: 'btn sm primary', type: 'button', dataset: { needs: 'write' }, onclick: stop(() => openTitle(ctx, item)) }, '+ Add');
  }
  return null;
}

// ---------------------------------------------------------------- hex, list and table views

export function openTitle(ctx, item) {
  return import('../views/detail.js').then((m) => m.openDetailModal({ api, state: ctx.state }, {
    mediaType: item.mediaType, tmdbId: item.id, discover: true,
    fallback: { title: item.title, year: item.year, overview: item.overview, posterUrl: item.poster, rating: item.rating },
  }));
}

// Hex, List or Table, the same choice for every Discover list (and in its
// dialogs). Hex until changed, phones too, like the Overview.
export const DISCOVER_VIEW = 'discover';
export const discoverMode = () => pageOverride(DISCOVER_VIEW) || 'hex';

// Posters load as their tile comes near the screen, over the tile's gradient
// (which stays if the poster can't load). One already loaded shows at once,
// so a repaint (More, another view) doesn't flash the gradients.
let io = null;
const loadedPosters = new Set();
const cssUrl = (url) => `url("${String(url).replace(/["\\\n\r]/g, (c) => `\\${c}`)}")`;
function lazyPoster(el, url) {
  if (!url) return;
  const show = (target) => {
    target.style.backgroundImage = `${cssUrl(target.dataset.bg)}, ${target.style.backgroundImage}`;
    if (loadedPosters.size > 3000) loadedPosters.clear();
    loadedPosters.add(target.dataset.bg);
  };
  el.dataset.bg = url;
  if (loadedPosters.has(url) || typeof IntersectionObserver === 'undefined') { show(el); return; }
  if (!io) {
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        show(e.target);
        io.unobserve(e.target);
      }
    }, { rootMargin: '600px 0px' });
  }
  io.observe(el);
}

const markTitle = (item) => (item.mark && item.mark.detail ? `${item.title} · ${item.mark.detail}` : item.title);
const markPill = (item) => (item.mark ? h('span', { class: `pill ${MARK_CLASS[item.mark.state] || 'muted'}`, title: item.mark.detail || null }, item.mark.label) : null);
const openKeys = (fn) => (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(); } };

/** One title as a pointy hexagon with its poster, like the Overview's service tiles. */
export function titleHex(ctx, item, { status, extra } = {}) {
  const open = () => openTitle(ctx, item);
  const btn = requestButton(ctx, item, status);
  const art = h('div', { class: 'dc-hex-art', style: { backgroundImage: gradientFor(item) } });
  lazyPoster(art, item.poster);
  return h('div', {
    class: 'hex-cell dc-hex', role: 'button', tabindex: '0', title: markTitle(item),
    dataset: { state: (item.mark && item.mark.state) || 'none' }, onclick: open, onkeydown: openKeys(open),
  },
  h('div', { class: 'hex-border' }),
  h('div', { class: 'hex-face dc-hex-face' }, art,
    h('div', { class: 'dc-hex-text' },
      h('div', { class: 'dc-hex-title' }, item.title),
      extra ? h('div', { class: 'dc-hex-extra' }, extra) : null,
      markPill(item),
      h('div', { class: 'dc-hex-sub' }, subLine(item)),
      btn)));
}

/** One title as a list row: poster, title, marks and the overview. */
export function titleRow(ctx, item, { status, extra } = {}) {
  const open = () => openTitle(ctx, item);
  const btn = requestButton(ctx, item, status);
  const year = yearText(item);
  return h('div', { class: 'row clickable dc-row-item', role: 'button', tabindex: '0', title: markTitle(item), onclick: open, onkeydown: openKeys(open) },
    poster(item.poster, ''),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, item.title, year ? h('span', { class: 'dim' }, ` (${year})`) : null),
      h('div', { class: 'meta-line' },
        h('span', { class: 'pill muted' }, item.mediaType === 'tv' ? 'TV' : 'Movie'),
        markPill(item),
        item.rating ? h('span', {}, `★ ${Number(item.rating).toFixed(1)}`) : null,
        extra ? h('span', {}, extra) : null),
      item.overview ? h('div', { class: 'row-sub' }, item.overview) : null),
    btn ? h('div', { class: 'row-actions' }, btn) : null);
}

const LANGUAGE_NAMES = (() => { try { return new Intl.DisplayNames(undefined, { type: 'language' }); } catch { return null; } })();
const languageName = (code) => (code ? (LANGUAGE_NAMES && LANGUAGE_NAMES.of(code)) || code.toUpperCase() : '');
const MARK_ORDER = { available: 3, partial: 2, requested: 1 };

/** Titles as a sortable table. `sort` is { key, direction }, kept by the caller. */
export function titleTable(ctx, items, { status, extra, sort, onSort } = {}) {
  const columns = [
    { key: 'rank', label: '#', value: (x) => x.rank, render: (x) => String(x.rank) },
    { key: 'title', label: 'Title', value: (x) => x.title, render: (x) => h('span', { class: 'dc-table-title' }, x.title, extra && extra(x) ? h('span', { class: 'dim' }, ` · ${extra(x)}`) : null) },
    { key: 'year', label: 'Year', value: (x) => x.year || 0, render: (x) => yearText(x) || '—' },
    { key: 'type', label: 'Type', value: (x) => x.mediaType, render: (x) => (x.mediaType === 'tv' ? 'TV' : 'Movie') },
    { key: 'rating', label: 'Rating', value: (x) => Number(x.rating) || 0, render: (x) => (x.rating ? `★ ${Number(x.rating).toFixed(1)}` : '—') },
    { key: 'language', label: 'Language', value: (x) => languageName(x.language), render: (x) => languageName(x.language) || '—' },
    { key: 'status', label: 'Status', value: (x) => (x.mark ? MARK_ORDER[x.mark.state] || 0 : 0), render: (x) => markPill(x) || h('span', { class: 'dim' }, '—') },
    { key: 'action', label: '', value: () => '', render: (x) => requestButton(ctx, x, status) || '' },
  ];
  // # is the list's own order (most popular, top rated…), the default sort.
  const keyed = items.map((x, i) => ({ ...x, rank: i + 1, id: `${x.mediaType}:${x.id}`, tmdbId: x.id }));
  return compactTable(keyed, {
    columns, sortKey: (sort && sort.key) || 'rank', direction: (sort && sort.direction) || 'asc',
    onSort: (key, direction) => onSort && onSort({ key, direction }),
    onOpen: (row) => openTitle(ctx, { ...row, id: row.tmdbId }),
  });
}

// Tile width plus margins (styles.css): the lists use the Overview's tiles
// (HEX_STEP); dialogs use .dc-small, which fits four across.
const SMALL_STEP = 158;
const whenConnected = (el, fn, tries = 30) => requestAnimationFrame(() => { if (el.isConnected) fn(); else if (tries > 0) whenConnected(el, fn, tries - 1); });

/** `items` in the chosen view. Hex tiles nest like the Overview; `small` fits a dialog. `again`: a repaint. */
export function titleView(ctx, items, { status, extra, mode = discoverMode(), small = false, sort, onSort, again = false } = {}) {
  if (mode === 'list') return h('div', { class: `list dc-list${again ? ' dc-again' : ''}` }, ...items.map((it) => titleRow(ctx, it, { status, extra: extra ? extra(it) : undefined })));
  if (mode === 'table') return titleTable(ctx, items, { status, extra, sort, onSort });
  const comb = h('div', { class: `honeycomb dc-honeycomb${small ? ' dc-small' : ''}` });
  const tiles = items.map((it) => titleHex(ctx, it, { status, extra: extra ? extra(it) : undefined }));
  // Lay out once the honeycomb is in the page (it measures the width).
  whenConnected(comb, () => layoutHoneycomb(comb, tiles, { step: small ? SMALL_STEP : HEX_STEP }));
  return comb;
}

/**
 * A list of titles: the first `first` in the chosen view and a More button.
 * `load(page)` returns { results, totalPages }; or pass `items` when they're
 * all known. Returns the element; `done` resolves after the first page.
 */
export function titleSection(ctx, { status, load, items: known, first = 24, step = 24, extra, small = false, emptyText = 'Nothing matches these filters.', onCount } = {}) {
  const body = h('div', { class: 'dc-section-body' }, h('div', { class: 'dc-loading' }, spinner()));
  const more = h('button', { class: 'btn dc-more', type: 'button', hidden: true }, 'More');
  const el = h('div', { class: 'dc-section' }, body, h('div', { class: 'dc-more-row' }, more));
  const items = known ? [...known] : [];
  let page = 0; let totalPages = known ? 0 : 1; let shown = first; let sort = null; let busy = false; let painted = false;
  const fetchMore = async () => {
    while (load && items.length < shown && page < totalPages) {
      const data = await load(page + 1);
      page += 1;
      totalPages = Math.max(1, Number(data.totalPages) || 1);
      const seen = new Set(items.map((x) => `${x.mediaType}:${x.id}`));
      items.push(...(data.results || []).filter((x) => !seen.has(`${x.mediaType}:${x.id}`)));
      if (!(data.results || []).length) break;
    }
  };
  const paint = () => {
    const list = items.slice(0, shown);
    mount(body, list.length ? titleView(ctx, list, { status, extra, small, sort, again: painted, onSort: (s) => { sort = s; paint(); } }) : h('div', { class: 'dim dc-empty-row' }, emptyText));
    painted = list.length > 0;
    more.hidden = !(items.length > shown || (load && page < totalPages));
    if (onCount) onCount(items.length, page < totalPages);
  };
  more.onclick = async () => {
    if (busy) return;
    busy = true; more.disabled = true; mount(more, 'Loading…');
    shown += step;
    try { await fetchMore(); } catch (e) { toast(e.message, 'error'); }
    busy = false; more.disabled = false; mount(more, 'More');
    paint();
  };
  const done = known ? Promise.resolve() : (async () => {
    try { await fetchMore(); paint(); }
    catch (e) { mount(body, h('div', { class: 'dim dc-empty-row' }, e.message)); }
  })();
  if (known) paint();
  el.done = done;
  return el;
}

// ---------------------------------------------------------------- people

export async function openPerson(ctx, id) {
  const body = h('div', { class: 'dc-person' }, spinner());
  openModal({ title: 'Person', wide: true, body, footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close') });
  let p; let status;
  try { [p, status] = await Promise.all([api.getJson(discoverUrl(`/api/discover/person/${encodeURIComponent(id)}`)), discoverStatus().catch(() => null)]); }
  catch (e) { mount(body, empty('⚠', 'Couldn’t load this person', e.message)); return; }
  if (!body.isConnected) return;
  const head = body.closest('.modal') && body.closest('.modal').querySelector('.modal-head h3');
  if (head) head.textContent = p.name;
  const facts = [p.knownFor, p.birthday ? `Born ${new Date(p.birthday).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}` : '', p.placeOfBirth, p.deathday ? `Died ${new Date(p.deathday).toLocaleDateString()}` : ''].filter(Boolean);
  const bio = h('p', { class: 'dc-bio' }, p.biography || 'No biography on TMDB yet.');
  const more = p.biography && p.biography.length > 420 ? h('button', { class: 'btn sm', type: 'button', onclick: () => { bio.classList.toggle('open'); more.textContent = bio.classList.contains('open') ? 'Less' : 'More'; } }, 'More') : null;
  const have = p.credits.filter((c) => c.mark && c.mark.state !== 'requested').length;
  const grid = h('div', { class: 'dc-grid' });
  mount(body,
    h('div', { class: 'dc-person-head' },
      p.profile ? h('img', { class: 'dc-person-photo', src: p.profile, alt: '', loading: 'lazy' }) : h('div', { class: 'dc-person-photo placeholder' }, (p.name || '?').slice(0, 1)),
      h('div', { class: 'dc-person-text' },
        facts.length ? h('div', { class: 'meta-line' }, ...facts.map((f) => h('span', {}, f))) : null,
        bio, more)),
    h('div', { class: 'section-title' }, `Movies and series · ${p.credits.length}${have ? ` · ${have} in your library` : ''}`),
    grid);
  mount(grid, p.credits.length ? titleSection(ctx, { status, items: p.credits, first: 12, step: 12, small: true, extra: (c) => c.character || c.job || '' }) : empty('', 'No credits on TMDB'));
}

// ---------------------------------------------------------------- collections

const missingParts = (coll) => coll.parts.filter((x) => !x.mark);

export async function openCollection(ctx, id) {
  const body = h('div', { class: 'dc-collection' }, spinner());
  const reqBtn = h('button', { class: 'btn primary', type: 'button', disabled: 'disabled', dataset: { needs: 'write' } }, 'Request the rest');
  openModal({ title: 'Collection', wide: true, body, footer: h('div', { class: 'cfg-foot' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'), h('span', { class: 'cfg-spacer' }), roleAllows('write') ? reqBtn : null) });
  let coll; let status;
  try { [coll, status] = await Promise.all([api.getJson(discoverUrl(`/api/discover/collection/${encodeURIComponent(id)}`)), discoverStatus().catch(() => null)]); }
  catch (e) { mount(body, empty('⚠', 'Couldn’t load this collection', e.message)); return; }
  if (!body.isConnected) return;
  const head = body.closest('.modal') && body.closest('.modal').querySelector('.modal-head h3');
  if (head) head.textContent = coll.name;
  const have = coll.parts.filter((x) => x.mark && x.mark.state === 'available').length;
  const missing = missingParts(coll);
  const canAdd = status && (status.seerr || arrInstances(ctx.state.services, 'movie').length);
  reqBtn.disabled = !missing.length || !canAdd;
  mount(reqBtn, missing.length ? `Request the rest (${missing.length})` : 'Nothing left to request');
  reqBtn.onclick = () => requestCollection(ctx, coll, status);
  const grid = h('div', { class: 'dc-grid' });
  mount(body,
    coll.overview ? h('p', { class: 'dc-bio' }, coll.overview) : null,
    h('div', { class: 'meta-line dc-collection-counts' },
      h('span', { class: 'pill ok' }, `${have} of ${coll.parts.length} in your library`),
      missing.length ? h('span', { class: 'dim' }, `${missing.length} not requested yet`) : h('span', { class: 'dim' }, 'Everything is in your library or requested')),
    grid);
  mount(grid, titleSection(ctx, { status, items: coll.parts, first: 12, step: 12, small: true }));
}

/** Request every film of a collection that isn't in the library or requested. */
export async function requestCollection(ctx, coll, status) {
  const missing = missingParts(coll);
  if (!missing.length) { toast('Everything in this collection is in your library or requested', 'info'); return; }
  const viaSeerr = !!(status && status.seerr);
  const instances = arrInstances(ctx.state.services, 'movie');
  const body = h('div', { class: 'dc-request' });
  const checks = new Map();
  const list = h('div', { class: 'list' }, ...missing.map((m) => {
    const box = h('input', { type: 'checkbox', checked: 'checked', 'aria-label': `Request ${m.title}` });
    checks.set(m.id, box);
    return h('label', { class: 'row dc-request-row' }, box, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, m.title), h('div', { class: 'row-sub dim' }, [yearText(m), m.date && m.date > new Date().toISOString().slice(0, 10) ? 'not out yet' : ''].filter(Boolean).join(' · '))), h('span', { class: 'dc-request-state dim', dataset: { id: String(m.id) } }));
  }));
  // Without Seerr: which Radarr, profile and folder.
  let pick = null;
  const where = h('div', { class: 'pw-form' });
  if (!viaSeerr) {
    if (!instances.length) { toast('Connect Seerr or Radarr to request films', 'warn'); return; }
    const inst = h('select', { class: 'input', 'aria-label': 'Radarr' }, ...instances.map((s) => h('option', { value: s.key }, s.label)));
    const prof = h('select', { class: 'input', 'aria-label': 'Quality profile' });
    const folder = h('select', { class: 'input', 'aria-label': 'Root folder' });
    const search = h('input', { type: 'checkbox', role: 'switch', checked: 'checked', 'aria-label': 'Search when added' });
    const fill = async () => {
      const svc = instances.find((s) => s.key === inst.value);
      mount(prof, h('option', {}, 'Loading…')); mount(folder, h('option', {}, 'Loading…'));
      try {
        const opts = await instanceOptions(svc);
        const c = initialAddChoices(getAddDefaults(svc.key), opts.profiles, opts.folders);
        mount(prof, ...opts.profiles.map((p) => h('option', { value: String(p.id), selected: p.id === c.qualityProfileId ? 'selected' : null }, p.name)));
        mount(folder, ...opts.folders.map((f) => h('option', { value: f.path, selected: f.path === c.rootFolderPath ? 'selected' : null }, rootFolderLabel(f))));
        search.checked = c.searchOnAdd !== false;
      } catch (e) { toast(e.message, 'error'); }
    };
    inst.addEventListener('change', fill);
    pick = () => ({ svc: instances.find((s) => s.key === inst.value), choice: { qualityProfileId: Number(prof.value), rootFolderPath: folder.value, monitored: true, searchOnAdd: search.checked } });
    const field = (label, control) => h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, label), control);
    mount(where, instances.length > 1 ? field('Radarr', inst) : null, field('Quality profile', prof), field('Root folder', folder), field('Search now', h('span', { class: 'pw-toggle' }, search)));
    fill();
  }
  const go = h('button', { class: 'btn primary', type: 'button' }, viaSeerr ? 'Request' : 'Add to Radarr');
  mount(body,
    h('p', { class: 'dim cfg-note' }, viaSeerr ? `Each film is requested in ${status.seerr.label} as you, the same as requesting it on its own.` : 'Each film is added to Radarr and monitored.'),
    list, viaSeerr ? null : h('div', { class: 'section-title' }, 'Where'), viaSeerr ? null : where);
  openModal({ title: `Request: ${coll.name}`, wide: true, body, footer: h('div', { class: 'cfg-foot' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'), h('span', { class: 'cfg-spacer' }), go) });
  go.onclick = async () => {
    const chosen = missing.filter((m) => checks.get(m.id).checked);
    if (!chosen.length) return;
    go.disabled = true;
    const target = pick ? pick() : null;
    if (target) setAddDefaults(target.svc.key, target.choice);
    let ok = 0;
    for (const m of chosen) {
      const cell = body.querySelector(`.dc-request-state[data-id="${m.id}"]`);
      if (cell) mount(cell, '…');
      try {
        if (viaSeerr) await api.seerr(status.seerr.key).post('request', { mediaType: 'movie', mediaId: m.id });
        else {
          const arr = api.arr(target.svc.key);
          const found = (await arr.get(`movie/lookup?term=${encodeURIComponent(`tmdb:${m.id}`)}`) || []).find((x) => x.tmdbId === m.id);
          if (!found) throw new Error('Radarr couldn’t find it');
          await arr.post('movie', buildAddPayload('movie', found, target.choice));
        }
        ok += 1;
        if (cell) { cell.className = 'dc-request-state ok'; mount(cell, '✓'); }
      } catch (e) {
        if (cell) { cell.className = 'dc-request-state bad'; mount(cell, e.message.slice(0, 80)); }
      }
    }
    if (target) invalidateLibrary(target.svc.key, 'movie');
    if (ok) marksChanged();
    toast(`${viaSeerr ? 'Requested' : 'Added'} ${ok} of ${chosen.length} from ${coll.name}`, ok === chosen.length ? 'success' : 'warn', 6000);
    mount(go, 'Done'); go.disabled = false; go.onclick = () => openCollection(ctx, coll.id);
  };
}

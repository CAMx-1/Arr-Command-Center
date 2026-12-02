// Row layout for the Home services honeycomb (honeycombRows is pure and
// unit-testable), and layoutHoneycomb, which lays tiles out in the page.
import { h, clear } from './ui.js';
//
// - Up to `wideOver` services: the classic nestled honeycomb that alternates
//   rows of 3 and 2 (e.g. 5 services => a 3-top / 2-bottom cluster).
// - More than `wideOver`: a HORIZONTAL two-row band — split roughly in half
//   (top = ceil, bottom = floor) so the honeycomb grows sideways, not downward.
//   Pair with the `.honeycomb.hc-wide` class (and `.hc-wide-even` when the two
//   rows are equal length, so alternate rows offset to interlock).
export function honeycombRows(items, { wideOver = 6 } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length > wideOver) {
    const top = Math.ceil(list.length / 2);
    return [list.slice(0, top), list.slice(top)];
  }
  const rows = [];
  let i = 0;
  let cap = 3;
  while (i < list.length) {
    rows.push(list.slice(i, i + cap));
    i += cap;
    cap = cap === 3 ? 2 : 3;
  }
  return rows;
}

// Whether the wide two-row band layout should be used for a given count.
export function isWide(count, wideOver = 6) { return count > wideOver; }

// Width of one .hex-cell (176) plus its horizontal margin (2 * 5). Pages with
// bigger tiles (Discover's posters) pass their own `step`.
export const HEX_STEP = 186;

// Lay the honeycomb tiles into as-wide-as-fits rows with a 2-row minimum: pack
// each row to the available width and only add a 3rd+ row once two full rows
// can't hold everything, balancing tiles across the rows. Fills the width first
// (no side dead space). Pointy-top nesting is kept via alternating row offsets
// (.hc-fill). Existing tile elements are moved between rows (never rebuilt) so
// hydrated stats/graphs are preserved. A ResizeObserver re-runs it as the width
// settles/changes; it self-detaches once the honeycomb leaves the DOM.
export function layoutHoneycomb(hiveEl, tileEls, { step = HEX_STEP } = {}) {
  let ro = null;
  let lastKey = '';
  const cleanup = () => { if (ro) { try { ro.disconnect(); } catch { /* ignore */ } ro = null; } window.removeEventListener('resize', apply); };
  const apply = () => {
    if (!hiveEl.isConnected) { cleanup(); return; }
    const total = tileEls.length;
    const mobile = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 760px)').matches;
    let perRow;
    if (mobile) {
      perRow = Math.max(1, total); // one row; CSS flex-wrap handles wrapping
    } else {
      const avail = (hiveEl.parentElement && hiveEl.parentElement.clientWidth) || hiveEl.clientWidth || 0;
      const maxPerRow = avail ? Math.max(1, Math.floor((avail - step / 2) / step)) : total;
      const rowCount = total >= 2 ? Math.max(2, Math.ceil(total / maxPerRow)) : 1;
      perRow = Math.max(1, Math.ceil(total / rowCount));
    }
    const key = `${mobile ? 'm' : 'd'}:${perRow}:${total}`;
    if (key === lastKey) return; // width didn't change the layout — avoid RO loops
    lastKey = key;
    clear(hiveEl); // detaches rows; tileEls refs survive so state is preserved
    hiveEl.classList.toggle('hc-fill', !mobile && Math.ceil(total / perRow) > 1);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < total; i += perRow) {
      const row = h('div', { class: 'hc-row' });
      for (const el of tileEls.slice(i, i + perRow)) row.appendChild(el);
      frag.appendChild(row);
    }
    hiveEl.appendChild(frag);
  };
  apply();
  const parent = hiveEl.parentElement;
  if (parent && typeof ResizeObserver !== 'undefined') {
    // Defer to the next frame: re-laying out rows synchronously inside the
    // callback changes the observed size and trips WebKit's RO loop error.
    let pending = 0;
    ro = new ResizeObserver(() => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; apply(); }); });
    ro.observe(parent);
  } else {
    window.addEventListener('resize', apply);
  }
}

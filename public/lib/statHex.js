// The stat hexagons at the top of a service page ("5.0 MB/s · Download"), in
// one place so every page draws them the same way. As on the Overview's tiles,
// a unit is smaller than its number ("29.0" with a smaller "Mbps").
import { h } from './ui.js';

export const UNIT_VALUE = /^([-+]?[\d.,]+) ([A-Za-z][A-Za-z/]*)$/;
export function statValueParts(value) {
  const m = typeof value === 'string' && UNIT_VALUE.exec(value.trim());
  return m ? [m[1], ' ', h('span', { class: 'stat-unit' }, m[2])] : [value];
}

const COLORS = { ok: 'var(--green)', warn: 'var(--amber)', info: 'var(--blue)' };
export function statCard(label, value, cls) {
  const color = COLORS[cls] || '';
  return h('div', { class: 'hex-cell hex-static' }, h('div', { class: 'hex-border' }), h('div', { class: 'hex-face' }, h('div', { class: 'hex-inner' },
    h('div', { class: 'stat' },
      h('span', { class: 'stat-value', style: color ? { color } : {} }, ...statValueParts(String(value))),
      h('span', { class: 'stat-label' }, label)),
  )));
}

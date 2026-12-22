// An app's health checks in its page actions: "⚠ 2 health issues" when the
// app reports problems, and nothing when it doesn't. It opens the list. It
// takes the place of a second bell next to the app's own bell, which looked
// like the same button twice. Prowlarr reports { type, source, message,
// wikiUrl }, Bazarr { object, issue }.
import { h, openModal } from './ui.js';

const PILL = { error: 'down', warning: 'warn' };
const norm = (c) => ({
  type: c.type || 'warning',
  message: c.message || c.issue || c.source || 'Health issue',
  source: c.source || c.object || '',
  wikiUrl: c.wikiUrl || '',
});

export function healthButton(health, appLabel) {
  const list = (Array.isArray(health) ? health : []).map(norm);
  if (!list.length) return null;
  const n = list.length;
  const error = list.some((c) => c.type === 'error');
  return h('button', {
    class: `btn health-chip${error ? ' error' : ''}`, type: 'button', title: `${appLabel}’s health checks`,
    onclick: () => openHealthList(list, appLabel),
  }, `⚠ ${n} health issue${n === 1 ? '' : 's'}`);
}

export function openHealthList(health, appLabel) {
  const list = (Array.isArray(health) ? health : []).map(norm);
  const body = list.length
    ? h('div', { class: 'list' }, ...list.map((c) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, c.message),
          h('div', { class: 'meta-line', style: { marginTop: '4px' } },
            h('span', { class: `pill ${PILL[c.type] || 'info'}` }, c.type),
            c.source ? h('span', { class: 'dim' }, c.source) : null,
            c.wikiUrl ? h('a', { class: 'btn sm', href: c.wikiUrl, target: '_blank', rel: 'noopener noreferrer' }, 'More info') : null,
          ),
        ),
      )))
    : h('div', { class: 'empty', style: { padding: '24px' } }, 'No health issues — all good.');
  openModal({ title: `${appLabel} health`, body });
}

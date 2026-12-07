// Your calendar address (server/calendarFeed.js): subscribe to it in Apple
// Calendar, Google Calendar or Outlook. Settings → You → Calendar feed, and
// Subscribe on the Calendar page.
import { h, mount, spinner, toast, copyable, confirmModal, openModal, closeModal, fmtRelative } from './ui.js';
import { api } from './api.js';

const KINDS = [['tv', 'TV episodes'], ['movies', 'Movies'], ['music', 'Albums'], ['books', 'Books']];
const call = (method, body) => (method === 'GET' ? api.getJson('/api/calendar/feed') : api.sendJson('/api/calendar/feed', body || {}, method));

/** The full address, and the webcal:// one calendar apps open directly. */
export function feedUrls(path, origin = location.origin) {
  const https = `${origin}${path}`;
  return { https, webcal: https.replace(/^https?:/, 'webcal:') };
}

export function calendarFeedCard() {
  const card = h('div', { class: 'card cal-feed-card' }, spinner());
  const paint = (data) => {
    const f = data && data.feed;
    const include = (f && f.include) || {};
    const boxes = KINDS.map(([k, label]) => {
      const box = h('input', { type: 'checkbox', checked: include[k] !== false ? 'checked' : null, 'aria-label': label });
      box.addEventListener('change', async () => {
        if (!f) return;
        try { paint(await call('PATCH', { include: picked() })); toast('Saved', 'success', 1500); } catch (e) { toast(e.message, 'error'); }
      });
      return [k, h('label', { class: 'cal-feed-kind' }, box, h('span', {}, label)), box];
    });
    const picked = () => Object.fromEntries(boxes.map(([k, , box]) => [k, box.checked]));
    const intro = h('p', { class: 'dim settings-copy' }, 'Subscribe in Apple Calendar, Google Calendar or Outlook to see upcoming episodes, movies, albums and books from the apps you can see. Episodes show at their air time, the rest on their release date. Calendar apps check for changes about once an hour.');
    const kinds = h('div', { class: 'cal-feed-kinds', role: 'group', 'aria-label': 'What the calendar shows' }, ...boxes.map(([, el]) => el));
    if (!f) {
      const make = h('button', { class: 'btn primary', type: 'button' }, 'Create calendar address');
      make.onclick = async () => { make.disabled = true; try { paint(await call('POST', { include: picked() })); } catch (e) { toast(e.message, 'error'); make.disabled = false; } };
      mount(card, intro, kinds, h('div', { class: 'cal-feed-actions' }, make));
      return;
    }
    const urls = feedUrls(f.path);
    const renew = h('button', { class: 'btn', type: 'button' }, 'New address');
    renew.onclick = () => confirmModal({ title: 'New calendar address', message: 'The current address stops working, so calendars subscribed to it stop updating. Subscribe again with the new one.', confirmLabel: 'Make a new address', onConfirm: async () => { try { paint(await call('POST', { include: picked() })); toast('New address made', 'success'); } catch (e) { toast(e.message, 'error'); } } });
    const off = h('button', { class: 'btn danger', type: 'button' }, 'Turn off');
    off.onclick = () => confirmModal({ title: 'Turn off the calendar address', message: 'Calendars subscribed to it stop updating.', confirmLabel: 'Turn off', danger: true, onConfirm: async () => { try { paint(await call('DELETE')); } catch (e) { toast(e.message, 'error'); } } });
    mount(card, intro,
      h('div', { class: 'cal-feed-url' }, copyable(urls.https)),
      h('div', { class: 'cal-feed-actions' },
        h('a', { class: 'btn primary', href: urls.webcal }, 'Open in Calendar'),
        h('button', { class: 'btn', type: 'button', onclick: () => copyText(urls.https) }, 'Copy address'),
        renew, off),
      kinds,
      h('p', { class: 'dim settings-copy' },
        'The address is private: anyone who has it can see what’s coming up, but nothing else. ',
        f.lastUsedAt ? `A calendar last read it ${fmtRelative(f.lastUsedAt)}. ` : 'No calendar has read it yet. ',
        'If Cloudflare Access or another login protects this server, let /api/calendar/feed/ through, because calendar apps can’t sign in.'));
  };
  call('GET').then(paint).catch((e) => mount(card, h('p', { class: 'dim settings-copy' }, `Couldn’t load the calendar address: ${e.message}`)));
  return card;
}

function copyText(text) {
  const done = () => toast('Copied to clipboard', 'success', 1400);
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => toast('Couldn’t copy: select the address and copy it', 'warn'));
}

export function openCalendarFeed() {
  openModal({ title: 'Subscribe to this calendar', wide: true, body: calendarFeedCard(), footer: h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close') });
}

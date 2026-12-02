// Settings → Services → Discover: the TMDB key and where titles come from.
// The key is kept on the server and shown masked (server/discover.js).
import { h, mount, toast, spinner } from './ui.js';
import { api } from './api.js';
import { resetDiscoverStatus } from './discoverUI.js';

const MASK = '••••••••';
const SOURCES = [['auto', 'TMDB when there’s a key, else Seerr'], ['tmdb', 'TMDB'], ['seerr', 'Seerr']];

export function discoverSummary() {
  return api.getJson('/api/discover/status').then((s) => (s.source === 'tmdb' ? 'From TMDB' : s.source === 'seerr' ? 'From Seerr' : 'Needs a TMDB key or Seerr'));
}

export function discoverSettingsCard() {
  const card = h('div', { class: 'card' }, spinner());
  (async () => {
    let s;
    try { s = await api.getJson('/api/discover/settings'); } catch (e) { mount(card, h('div', { class: 'dim' }, e.message)); return; }
    const key = h('input', { class: 'input mono', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: s.fromEnv ? 'Set on the server (TMDB_API_KEY)' : 'API key or read access token', value: s.tmdbKey || '', 'aria-label': 'TMDB API key' });
    const source = h('select', { class: 'input', 'aria-label': 'Titles from' }, ...SOURCES.map(([v, l]) => h('option', { value: v, selected: v === s.source ? 'selected' : null }, l)));
    const save = h('button', { class: 'btn primary', type: 'button' }, 'Save');
    const clear = s.tmdbKey ? h('button', { class: 'btn', type: 'button' }, 'Remove key') : null;
    const send = async (body, done) => {
      save.disabled = true;
      try { const out = await api.sendJson('/api/discover/settings', body, 'PUT'); resetDiscoverStatus(); toast(done, 'success'); key.value = out.tmdbKey || ''; if (clear) clear.hidden = !out.tmdbKey; }
      catch (e) { toast(e.message, 'error', 7000); }
      save.disabled = false;
    };
    save.onclick = () => send({ tmdbKey: key.value === MASK ? MASK : key.value.trim(), source: source.value }, key.value && key.value !== MASK ? 'TMDB accepted the key' : 'Saved');
    if (clear) clear.onclick = () => send({ tmdbKey: '' }, 'Removed the TMDB key');
    const field = (label, control, hint) => h('label', { class: 'pw-field' }, h('span', { class: 'pw-field-label' }, label), h('span', { class: 'cfg-control' }, control, hint ? h('span', { class: 'dim cfg-hint' }, hint) : null));
    mount(card,
      h('h3', {}, 'Discover'),
      h('p', { class: 'dim settings-copy' }, 'Discover browses TMDB: trending, popular, coming soon, top rated, genres, studios, networks, keywords, collections and people, with what’s already in your library marked. It reads TMDB with your own key, or through Seerr when that’s connected. The key never leaves this server.'),
      h('div', { class: 'pw-form' },
        field('TMDB key', key, h('span', {}, 'Free from themoviedb.org → Settings → API. Either the API key or the read access token works.')),
        field('Titles from', source)),
      h('div', { class: 'cfg-row-tail' }, save, clear));
  })();
  return card;
}

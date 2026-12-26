// Overview: a one-time card asking an admin to connect Instant updates for
// the library apps that have never called their webhook. Without it, changes
// made in those apps show here within 5 minutes (the server re-reads the
// libraries, server/libraryStore.js); with it, straight away. Its button runs
// Settings → Services → Instant updates' "Add to …" for each app in turn,
// with the same address.
import { h, mount, toast } from './ui.js';
import { api } from './api.js';
import { roleAllows } from './roleUi.js';
import { isLocalMode } from './connections.js';
import { webhookBase, saveWebhookBase, installWebhook } from './webhooksUI.js';

const LIBRARY_APPS = new Set(['sonarr', 'radarr', 'whisparr', 'lidarr', 'readarr']);
const DISMISSED_KEY = 'acc:hooks-card-dismissed';

function dismissed() {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')); } catch { return new Set(); }
}
function dismiss(keys) {
  try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...new Set([...dismissed(), ...keys])])); } catch { /* ignore */ }
}
// The apps still to connect: library apps with no event and no "Add to" yet,
// and not put off here ("Not now" leaves out only the apps it was shown for).
export function appsToConnect(hooks, skip = new Set()) {
  return (hooks || []).filter((hk) => LIBRARY_APPS.has(hk.type) && !hk.lastAt && !hk.installedAt && !skip.has(hk.key));
}
export const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

export function hooksBanner() {
  const box = h('div', { class: 'hooks-banner', hidden: 'hidden' });
  if (!roleAllows('admin') || isLocalMode()) return box;
  api.getJson('/api/webhooks').then((d) => {
    const due = appsToConnect(d && d.hooks, dismissed());
    if (!due.length || !box.isConnected) return;
    const several = due.length > 1;
    const pending = new Set(due.map((hk) => hk.key));
    const pills = new Map(due.map((hk) => [hk.key, h('span', { class: 'pill muted' }, hk.label)]));
    // Kept for next time (and for Settings) only once an app has accepted it.
    const address = h('input', { class: 'input', type: 'url', value: webhookBase(), placeholder: 'http://192.168.1.10:7373', 'aria-label': 'Address the apps use to reach this server', style: { flex: '1', minWidth: '200px' } });
    const note = h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '8px' } }, 'You can do this later in Settings → Services → Instant updates.');
    const later = h('button', { class: 'btn sm', type: 'button', onclick: () => { dismiss(due.map((hk) => hk.key)); box.remove(); } }, 'Not now');
    const connect = h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
      if (!/^https?:\/\/[^/\s]+/i.test(address.value.trim())) {
        mount(note, h('span', { style: { color: 'var(--red)' } }, 'Enter the address the apps use to reach this server, like http://192.168.1.10:7373.'));
        address.focus();
        return;
      }
      connect.disabled = true; later.disabled = true;
      const failed = new Map(); // message -> apps
      for (const hk of due.filter((x) => pending.has(x.key))) {
        const pill = pills.get(hk.key);
        pill.className = 'pill info'; pill.textContent = `${hk.label}…`;
        try {
          await installWebhook(hk.key, address.value);
          pending.delete(hk.key);
          pill.className = 'pill ok'; pill.textContent = `✓ ${hk.label}`;
        } catch (e) {
          failed.set(e.message, [...(failed.get(e.message) || []), hk.label]);
          pill.className = 'pill down'; pill.textContent = hk.label;
        }
      }
      if (pending.size < due.length) saveWebhookBase(address.value);
      if (!pending.size) {
        toast(`${names(due.map((hk) => hk.label))} now ${several ? 'tell' : 'tells'} Arr Command Center about changes straight away.`, 'success', 6000);
        box.remove();
        return;
      }
      // One reason for every app that failed: the pills already name them.
      const stop = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);
      const lines = failed.size === 1 ? [stop([...failed.keys()][0])] : [...failed].map(([message, apps]) => stop(`${names(apps)}: ${message}`));
      mount(note, h('span', { style: { color: 'var(--red)' } }, lines.join(' ')), ` Check that ${pending.size > 1 ? 'these apps' : 'the app'} can reach the address above.`);
      connect.textContent = 'Try again';
      connect.disabled = false; later.disabled = false;
    } }, several ? 'Connect all' : `Add to ${due[0].label}`);
    box.hidden = false;
    mount(box, h('div', { class: 'card', role: 'region', 'aria-label': 'Connect Instant updates', style: { marginBottom: '14px' } },
      h('b', {}, several ? 'See changes from your apps straight away' : `See changes from ${due[0].label} straight away`),
      h('p', { class: 'dim', style: { fontSize: '13px', margin: '4px 0 8px' } },
        `Arr Command Center checks ${several ? 'these apps' : 'it'} every 5 minutes for changes made in ${several ? 'them' : 'it'}. Connected, ${several ? 'they tell' : 'it tells'} it the moment something is added, imported or deleted.`),
      several ? h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' } }, ...pills.values()) : null,
      h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px' } }, h('span', {}, 'Address the apps use to reach this server'), address),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' } }, connect, later),
      note));
  }).catch(() => { /* offline, or an older server: no card */ });
  return box;
}

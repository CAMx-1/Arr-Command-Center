// Configure for Prowlarr (sync profiles, per-app sync, Sync now, indexer
// priorities) and Bazarr (language profiles).
import { h, mount, toast, spinner, empty } from './ui.js';
import { registerConfigTypes, openConfigure, openConfigHistory, settingsRows, serviceOf, cfgTable } from './configureUI.js';
import { deepEqual } from './configure.js';
import { jsonResource, openJsonPicker } from './configArr.js';

// ---------------------------------------------------------------- Prowlarr

const SYNC_LEVELS = [['disabled', 'Disabled'], ['addOnly', 'Add and remove only'], ['fullSync', 'Full sync']];
const SYNC_TEXT = Object.fromEntries(SYNC_LEVELS);

// Save each changed item with its own PUT. `forceSave` skips Prowlarr's
// connection test: these settings don't change how it connects.
async function putChanged(px, path, next, current, project) {
  const done = [];
  for (const item of next) {
    const was = current.find((c) => c.id === item.id);
    if (!was || deepEqual(item, was)) continue;
    const body = project ? { ...(await px.get(`${path}/${item.id}`)), ...project(item) } : item;
    await px.put(`${path}/${item.id}?forceSave=true`, body);
    done.push(item.id);
  }
  return done;
}

function appProfiles(ctx, svc) {
  const px = ctx.api.prowlarr(svc.key);
  return {
    service: svc.key, id: 'appprofiles', label: 'Sync profiles',
    intro: 'Which searches each indexer is synced to your apps for. Each indexer picks a profile under Indexer priorities.',
    read: () => px.get('appprofile'),
    write: (next, current) => putChanged(px, 'appprofile', next, current),
    form: (kit, draft) => cfgTable(['Profile', 'RSS', 'Automatic search', 'Interactive search', 'Minimum seeders'], (draft || []).map((p) => [
      h('span', { class: 'cfg-table-name' }, kit.text([{ id: p.id }, 'name'], `Name of ${p.name}`, { bare: true })),
      kit.toggle([{ id: p.id }, 'enableRss'], `${p.name}: RSS`, { bare: true }),
      kit.toggle([{ id: p.id }, 'enableAutomaticSearch'], `${p.name}: automatic search`, { bare: true }),
      kit.toggle([{ id: p.id }, 'enableInteractiveSearch'], `${p.name}: interactive search`, { bare: true }),
      kit.number([{ id: p.id }, 'minimumSeeders'], `${p.name}: minimum seeders`, { bare: true, min: 0 }),
    ]), { cls: 'cfg-cols-5' }),
  };
}

function appSync(ctx, svc) {
  const px = ctx.api.prowlarr(svc.key);
  return {
    service: svc.key, id: 'apps', label: 'App sync',
    intro: 'Full sync keeps each app’s indexers the same as Prowlarr’s. Add and remove only leaves changes made in the app alone.',
    read: () => px.get('applications'),
    write: (next, current) => putChanged(px, 'applications', next, current),
    form: (kit, draft) => cfgTable(['App', 'Sync'], (draft || []).map((a) => [
      h('span', { class: 'cfg-table-name' }, a.name, h('span', { class: 'dim' }, ` · ${a.implementationName || a.implementation || ''}`)),
      kit.select([{ id: a.id }, 'syncLevel'], `${a.name}: sync`, SYNC_LEVELS, { bare: true }),
    ]), { cls: 'cfg-cols-2' }),
  };
}

// Indexer priorities and sync profiles, as just those fields of each indexer.
function indexerPriorities(ctx, svc) {
  const px = ctx.api.prowlarr(svc.key);
  let profiles = [];
  const pick = (ix) => ({ id: ix.id, name: ix.name, protocol: ix.protocol, priority: ix.priority, appProfileId: ix.appProfileId });
  return {
    service: svc.key, id: 'indexers', label: 'Indexer priorities',
    intro: 'Lower numbers are tried first, from 1 to 50 (25 is the default). Apps get the priority when Prowlarr syncs.',
    async read() {
      const [list, p] = await Promise.all([px.get('indexer'), px.get('appprofile').catch(() => [])]);
      profiles = p || [];
      return (list || []).map(pick);
    },
    write: (next, current) => putChanged(px, 'indexer', next, current, (item) => ({ priority: item.priority, appProfileId: item.appProfileId })),
    form: (kit, draft) => cfgTable(['Indexer', 'Priority', 'Sync profile'], (draft || []).map((ix) => [
      h('span', { class: 'cfg-table-name' }, ix.name, h('span', { class: 'dim' }, ` · ${ix.protocol === 'usenet' ? 'Usenet' : 'Torrent'}`)),
      kit.number([{ id: ix.id }, 'priority'], `${ix.name}: priority`, { bare: true, min: 1, max: 50 }),
      profiles.length ? kit.select([{ id: ix.id }, 'appProfileId'], `${ix.name}: sync profile`, profiles.map((p) => [p.id, p.name]), { bare: true, number: true }) : h('span', { class: 'dim' }, '—'),
    ]), { cls: 'cfg-cols-3 cfg-cols-equal' }),
  };
}

function prowlarrFactory(ctx, key, id) {
  const svc = serviceOf(ctx, key);
  if (id === 'appprofiles') return appProfiles(ctx, svc);
  if (id === 'apps') return appSync(ctx, svc);
  if (id === 'indexers') return indexerPriorities(ctx, svc);
  if (id.startsWith('json:')) return jsonResource(ctx, svc, id.slice(5));
  return null;
}
registerConfigTypes(['prowlarr'], prowlarrFactory);

async function syncNow(ctx, svc, btn) {
  const px = ctx.api.prowlarr(svc.key);
  btn.disabled = true;
  try {
    const cmd = await px.post('command', { name: 'ApplicationIndexerSync', forceSync: true });
    toast('Syncing indexers to your apps…', 'info', 2500);
    for (let i = 0; i < 20 && cmd && cmd.id; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const st = await px.get(`command/${cmd.id}`).catch(() => null);
      if (st && (st.status === 'completed' || st.status === 'failed' || st.status === 'aborted')) {
        toast(st.status === 'completed' ? 'Indexers synced to your apps' : `Sync ${st.status}${st.message ? `: ${st.message}` : ''}`, st.status === 'completed' ? 'success' : 'error', 5000);
        break;
      }
    }
  } catch (e) { toast(e.message, 'error'); }
  btn.disabled = false;
}

/** Prowlarr's Settings tab (admins). */
export async function tabProwlarrSettings(root, ctx) {
  const svc = ctx.service;
  const px = ctx.api.prowlarr(svc.key);
  mount(root, spinner());
  let apps = []; let profiles = []; let indexers = [];
  try { [apps, profiles, indexers] = await Promise.all([px.get('applications'), px.get('appprofile'), px.get('indexer')]); }
  catch (e) { mount(root, empty('⚠', 'Couldn’t read Prowlarr’s settings', e.message)); return; }
  const reload = () => tabProwlarrSettings(root, ctx);
  const open = (id) => { const r = prowlarrFactory(ctx, svc.key, id); if (r) openConfigure(ctx, r, { onDone: reload }); };
  const syncBtn = h('button', { class: 'btn sm primary', type: 'button', title: 'Push indexers to every app now', onclick: () => syncNow(ctx, svc, syncBtn) }, 'Sync now');
  const appsText = apps.length ? apps.map((a) => `${a.name}: ${(SYNC_TEXT[a.syncLevel] || a.syncLevel || '').toLowerCase()}`).join(' · ') : 'No apps connected';
  const prioText = [...indexers].sort((a, b) => (a.priority ?? 25) - (b.priority ?? 25)).map((ix) => `${ix.name} ${ix.priority ?? 25}`).join(' · ');
  mount(root,
    h('div', { class: 'section-title cfg-section-head' }, h('span', {}, 'Settings'), h('span', { class: 'cfg-spacer' }),
      h('button', { class: 'btn sm', type: 'button', onclick: () => openConfigHistory(ctx, { service: svc.key }) }, 'History')),
    settingsRows([
      { title: 'App sync', sub: appsText, actions: [['Edit', () => open('apps')]] },
      { title: 'Sync profiles', sub: profiles.map((p) => p.name).join(' · ') || 'None', actions: [['Edit', () => open('appprofiles')]] },
      { title: 'Indexer priorities', sub: prioText || 'No indexers', actions: [['Edit', () => open('indexers')]] },
      { title: 'Anything else', sub: 'Any Prowlarr setting, edited as JSON with the same review and undo', actions: [['Choose…', () => openJsonPicker(ctx, svc)]] },
    ]),
    h('div', { class: 'cfg-row-tail' }, syncBtn, h('span', { class: 'dim' }, 'Sends Prowlarr’s indexers to every app now, instead of waiting for the next sync.')));
}

// ---------------------------------------------------------------- Bazarr

const SUB_TYPES = [['normal', 'Normal or hearing-impaired'], ['hi', 'Hearing-impaired required'], ['forced', 'Forced (foreign parts only)']];
const typeOf = (it) => (String(it.forced) === 'True' ? 'forced' : String(it.hi) === 'True' ? 'hi' : 'normal');
const truthy = (v) => v === true || String(v) === 'True';

// Bazarr's profiles are keyed by profileId; each also gets `id` so lists line
// up by profile. Bazarr ignores the extra key when it's saved.
function languageProfiles(ctx, svc) {
  const bz = ctx.api.bazarr(svc.key);
  let languages = [];
  return {
    service: svc.key, id: 'languageprofiles', label: 'Language profiles',
    intro: 'Which subtitles Bazarr looks for. Series and movies use the profile they’re assigned in Bazarr.',
    async read() {
      const [profiles, langs] = await Promise.all([bz.get('system/languages/profiles'), bz.get('system/languages').catch(() => [])]);
      languages = (Array.isArray(langs) ? langs : []).filter((l) => l.enabled);
      return (Array.isArray(profiles) ? profiles : []).map((p) => ({ id: p.profileId, ...p }));
    },
    write: (next) => ctx.api.proxyForm(svc.key, 'api/system/settings', { 'languages-profiles': JSON.stringify(next.map(({ id, ...p }) => p)) }),
    form(kit, draft) {
      const langName = (code) => (languages.find((l) => l.code2 === code) || {}).name || code;
      const langOptions = languages.map((l) => [l.code2, l.name]);
      const nextId = (list, key) => Math.max(0, ...list.map((x) => Number(x[key]) || 0)) + 1;
      const profileEl = (p) => {
        const items = p.items || [];
        const itemRow = (it) => {
          const type = h('select', { class: 'input', 'aria-label': `${langName(it.language)}: subtitle type` }, ...SUB_TYPES.map(([v, l]) => h('option', { value: v, selected: typeOf(it) === v ? 'selected' : null }, l)));
          type.addEventListener('change', () => {
            kit.set([{ id: p.id }, 'items', { id: it.id }, 'forced'], type.value === 'forced' ? 'True' : 'False');
            kit.set([{ id: p.id }, 'items', { id: it.id }, 'hi'], type.value === 'hi' ? 'True' : 'False');
          });
          const exclude = h('input', { type: 'checkbox', role: 'switch', checked: truthy(it.audio_exclude) ? 'checked' : null, 'aria-label': `${langName(it.language)}: skip when the audio is this language` });
          exclude.addEventListener('change', () => kit.set([{ id: p.id }, 'items', { id: it.id }, 'audio_exclude'], exclude.checked ? 'True' : 'False'));
          return h('div', { class: 'cfg-table-row' },
            kit.select([{ id: p.id }, 'items', { id: it.id }, 'language'], `${p.name}: language`, langOptions.length ? langOptions : [[it.language, it.language]], { bare: true }),
            type,
            h('label', { class: 'cfg-inline' }, h('span', { class: 'pw-toggle' }, exclude), h('span', { class: 'dim' }, 'Not if audio matches')),
            h('button', { class: 'btn sm', type: 'button', 'aria-label': `Remove ${langName(it.language)}`, onclick: () => kit.change((d) => { const pp = d.find((x) => x.id === p.id); pp.items = pp.items.filter((x) => x.id !== it.id); if (String(pp.cutoff) === String(it.id)) pp.cutoff = null; return d; }) }, 'Remove'));
        };
        return h('div', { class: 'cfg-section cfg-card' },
          h('div', { class: 'cfg-card-head' },
            kit.text([{ id: p.id }, 'name'], 'Profile name', { bare: true }),
            h('button', { class: 'btn sm danger', type: 'button', onclick: () => kit.change((d) => d.filter((x) => x.id !== p.id)) }, 'Delete profile')),
          h('div', { class: 'cfg-table cfg-cols-4' }, ...items.map(itemRow)),
          h('div', { class: 'cfg-row-tail' },
            h('button', { class: 'btn sm', type: 'button', disabled: langOptions.length ? null : 'disabled', onclick: () => kit.change((d) => { const pp = d.find((x) => x.id === p.id); pp.items = [...(pp.items || []), { id: nextId(pp.items || [], 'id'), language: (langOptions[0] || [''])[0], audio_exclude: 'False', audio_only_include: 'False', hi: 'False', forced: 'False' }]; return d; }) }, '+ Language'),
            langOptions.length ? null : h('span', { class: 'dim' }, 'Turn languages on in Bazarr first.')),
          kit.select([{ id: p.id }, 'cutoff'], 'Stop at', [[null, 'Never: keep looking for every language'], [65535, 'Any language found'], ...items.map((it) => [it.id, `${langName(it.language)} found`])], { hint: 'Bazarr stops searching once it has this.' }),
          kit.textarea([{ id: p.id }, 'mustContain'], 'Must contain', { list: true, rows: 2, hint: 'One word or phrase a line.' }),
          kit.textarea([{ id: p.id }, 'mustNotContain'], 'Must not contain', { list: true, rows: 2 }),
          kit.toggle([{ id: p.id }, 'originalFormat'], 'Keep the original format'),
          kit.text([{ id: p.id }, 'tag'], 'Tag', { hint: 'Gives this profile to new series and movies with this tag.' }));
      };
      return h('div', {},
        ...(draft || []).map(profileEl),
        h('div', { class: 'cfg-row-tail' }, h('button', { class: 'btn sm', type: 'button', onclick: () => kit.change((d) => [...d, { id: nextId(d, 'profileId'), profileId: nextId(d, 'profileId'), name: 'New profile', cutoff: null, items: [], mustContain: [], mustNotContain: [], originalFormat: false, tag: null }]) }, '+ Profile')));
    },
  };
}
function bazarrFactory(ctx, key, id) {
  const svc = serviceOf(ctx, key);
  if (id === 'languageprofiles') return languageProfiles(ctx, svc);
  return null;
}
registerConfigTypes(['bazarr'], bazarrFactory);

export function openBazarrProfiles(ctx, svc, { onDone } = {}) {
  openConfigure(ctx, bazarrFactory(ctx, svc.key, 'languageprofiles'), { onDone });
}

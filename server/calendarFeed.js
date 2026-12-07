// A private calendar address (ICS) for each account, to subscribe to in Apple
// Calendar, Google Calendar or Outlook: upcoming episodes (at their air time),
// movies, albums and books (all-day, on their release date), from the apps the
// account's role can see. Calendar apps can't sign in, so the address carries
// a random token, as the webhook addresses do: New address replaces it, Turn
// off removes it, and it stops working when the account loses access. The
// feed holds titles, dates and short descriptions (episode names, plot
// summaries), nothing else.
import { randomBytes } from 'node:crypto';

const NS = 'calendarFeeds';
const PAST_DAYS = 14;
const AHEAD_DAYS = 90;
const CACHE_MS = 10 * 60000;
export const FEED_KINDS = ['tv', 'movies', 'music', 'books'];
const TYPE_KIND = { sonarr: 'tv', radarr: 'movies', lidarr: 'music', readarr: 'books', bindery: 'books' };
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

// ---------------------------------------------------------------- ICS text

/** RFC 5545 TEXT escaping. */
export function icsEscape(v) {
  return String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

/** Lines longer than 75 octets are folded: CRLF and a space, never inside a character. */
export function foldLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const out = []; let cur = ''; let size = 0; let limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (size + n > limit) { out.push(cur); cur = ''; size = 0; limit = 74; }
    cur += ch; size += n;
  }
  if (cur) out.push(cur);
  return out.join('\r\n ');
}

const utcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateStamp = (y, m, d) => `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
// Release dates come as midnight UTC (or a time on that UTC day); the day is the UTC date.
function utcDay(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  return { start: dateStamp(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()), end: dateStamp(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()) };
}

/** The whole calendar. events: { uid, summary, description, start, end?, allDay, kind } */
export function buildIcs(events, { name = 'Arr Command Center', now = Date.now() } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Arr Command Center//Calendar feed//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(name)}`, 'X-WR-CALDESC:Upcoming episodes\\, movies\\, albums and books', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const stamp = utcStamp(now);
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${icsEscape(e.uid)}`, `DTSTAMP:${stamp}`);
    if (e.allDay) {
      const day = utcDay(e.start);
      if (!day) { lines.pop(); lines.pop(); lines.pop(); continue; }
      lines.push(`DTSTART;VALUE=DATE:${day.start}`, `DTEND;VALUE=DATE:${day.end}`);
    } else {
      const s = Date.parse(e.start);
      lines.push(`DTSTART:${utcStamp(s)}`, `DTEND:${utcStamp(Date.parse(e.end) || s + 30 * 60000)}`);
    }
    lines.push(`SUMMARY:${icsEscape(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.kind) lines.push(`CATEGORIES:${icsEscape(e.kind)}`);
    lines.push('TRANSP:TRANSPARENT', 'STATUS:CONFIRMED', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------- events

const pad2 = (n) => String(n).padStart(2, '0');
const trim = (s, n = 300) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Calendar events from one app's calendar answer. */
export function eventsFrom(type, svc, data) {
  const list = Array.isArray(data) ? data : (data && (data.records || data.items)) || [];
  const uid = (id, part = '') => `${svc.key}-${id}${part}@arr-command-center`;
  if (type === 'sonarr') {
    // A season released at once (same show, season and time) is one event.
    const groups = new Map();
    for (const ep of list) {
      if (!ep || !ep.airDateUtc) continue;
      const k = `${ep.seriesId}|${ep.seasonNumber}|${ep.airDateUtc}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(ep);
    }
    const out = [];
    for (const eps of groups.values()) {
      eps.sort((a, b) => a.episodeNumber - b.episodeNumber);
      const first = eps[0]; const last = eps[eps.length - 1];
      const show = (first.series && first.series.title) || 'Unknown show';
      const runtime = Number(first.series && first.series.runtime) || Number(first.runtime) || 30;
      const code = eps.length > 2 ? `S${pad2(first.seasonNumber)}E${pad2(first.episodeNumber)}–E${pad2(last.episodeNumber)}` : eps.map((e) => `S${pad2(e.seasonNumber)}E${pad2(e.episodeNumber)}`).join(', ');
      const start = Date.parse(first.airDateUtc);
      out.push({
        uid: uid(`ep${first.id}`, eps.length > 1 ? `-x${eps.length}` : ''), kind: 'TV', allDay: false,
        start: first.airDateUtc, end: new Date(start + runtime * 60000).toISOString(),
        summary: `${show} · ${code}`,
        description: [eps.length > 2 ? `${eps.length} episodes` : eps.map((e) => e.title).filter(Boolean).join(' / '), eps.length === 1 ? trim(first.overview) : '', svc.label].filter(Boolean).join('\n'),
      });
    }
    return out;
  }
  if (type === 'radarr') {
    return list.map((m) => {
      const [when, what] = m.digitalRelease ? [m.digitalRelease, 'Digital release'] : m.physicalRelease ? [m.physicalRelease, 'Physical release'] : m.inCinemas ? [m.inCinemas, 'In cinemas'] : [];
      return when ? { uid: uid(`movie${m.id}`), kind: 'Movies', allDay: true, start: when, summary: `${m.title}${m.year ? ` (${m.year})` : ''}`, description: [what, trim(m.overview), svc.label].filter(Boolean).join('\n') } : null;
    }).filter(Boolean);
  }
  if (type === 'lidarr') {
    return list.filter((a) => a && a.releaseDate).map((a) => {
      const artist = (a.artist && a.artist.artistName) || '';
      return { uid: uid(`album${a.id}`), kind: 'Music', allDay: true, start: a.releaseDate, summary: `${artist ? `${artist} — ` : ''}${a.title}`, description: [a.albumType, svc.label].filter(Boolean).join('\n') };
    });
  }
  return list.filter((b) => b && b.releaseDate).map((b) => {
    const author = (b.author && b.author.authorName) || b.authorName || '';
    return { uid: uid(`book${b.id}`), kind: 'Books', allDay: true, start: b.releaseDate, summary: `${author ? `${author} — ` : ''}${b.title}`, description: [b.seriesTitle, svc.label].filter(Boolean).join('\n') };
  });
}

function calendarPath(type, start, end) {
  const s = encodeURIComponent(new Date(start).toISOString()); const e = encodeURIComponent(new Date(end).toISOString());
  if (type === 'sonarr') return `api/v3/calendar?start=${s}&end=${e}&includeSeries=true`;
  if (type === 'radarr') return `api/v3/calendar?start=${s}&end=${e}`;
  if (type === 'lidarr') return `api/v1/calendar?start=${s}&end=${e}&includeArtist=true`;
  if (type === 'bindery') return `api/v1/book?releaseFrom=${s}&releaseBefore=${e}&sort=releaseDate&limit=500&offset=0`;
  return `api/v1/calendar?start=${s}&end=${e}&includeAuthor=true`;
}

// ---------------------------------------------------------------- feeds

const cleanInclude = (inc) => Object.fromEntries(FEED_KINDS.map((k) => [k, !(inc && inc[k] === false)]));

/**
 *   get(svc, path): reads an app (serviceGet).
 *   roleOf(account, email): the account's role now, or null when it lost access.
 *   allowed(role, key): whether that role sees the service.
 */
export function createCalendarFeeds({ store, cfg, get, roleOf, allowed, now = () => Date.now() }) {
  const read = () => { const v = store.get(NS, {}); return v && typeof v === 'object' ? v : {}; };
  const write = (v) => store.set(NS, v);
  const cache = new Map();
  const lc = (v) => String(v || '').toLowerCase();

  function forAccount(account) {
    const hit = Object.entries(read()).find(([, f]) => f && lc(f.account) === lc(account));
    return hit ? { token: hit[0], ...hit[1] } : null;
  }
  // New address (also the first one): the old one stops working.
  function create(account, { email = '', include } = {}) {
    const all = read();
    for (const [t, f] of Object.entries(all)) if (f && lc(f.account) === lc(account)) { delete all[t]; cache.delete(t); }
    const token = randomBytes(24).toString('base64url');
    all[token] = { account, email: email || '', include: cleanInclude(include), createdAt: now(), lastUsedAt: null };
    write(all);
    return forAccount(account);
  }
  function update(account, include) {
    const f = forAccount(account);
    if (!f) return null;
    const all = read();
    all[f.token] = { ...all[f.token], include: cleanInclude(include) };
    write(all); cache.delete(f.token);
    return forAccount(account);
  }
  function remove(account) {
    const all = read(); let n = 0;
    for (const [t, f] of Object.entries(all)) if (f && lc(f.account) === lc(account)) { delete all[t]; cache.delete(t); n++; }
    if (n) write(all);
    return n;
  }

  /** { status, body?, etag? } for a calendar app's request. */
  async function render(token) {
    if (!TOKEN_RE.test(String(token || ''))) return { status: 404 };
    const feed = read()[token];
    if (!feed) return { status: 404 };
    const role = roleOf(feed.account, feed.email);
    if (!role) return { status: 404 };
    const hit = cache.get(token);
    if (hit && now() - hit.at < CACHE_MS && hit.role === role) return { status: 200, body: hit.body, etag: hit.etag };
    const t = now();
    const start = t - PAST_DAYS * 86400000; const end = t + AHEAD_DAYS * 86400000;
    const include = cleanInclude(feed.include);
    const svcs = Object.entries(cfg.services || {})
      .filter(([key, s]) => s && s.enabled !== false && s.baseUrl && TYPE_KIND[s.type] && include[TYPE_KIND[s.type]] && allowed(role, key))
      .map(([key, s]) => ({ ...s, key }));
    const lists = await Promise.all(svcs.map(async (svc) => {
      try { return eventsFrom(svc.type, svc, await get(svc, calendarPath(svc.type, start, end))); }
      catch { return []; }
    }));
    const events = lists.flat().sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const body = buildIcs(events, { now: t });
    const etag = `"${Buffer.from(String(body.length)).toString('base64url')}-${simpleHash(body.replace(/DTSTAMP:\d+T\d+Z/g, ''))}"`;
    cache.set(token, { at: t, body, etag, role });
    const all = read();
    if (all[token] && (!all[token].lastUsedAt || t - all[token].lastUsedAt > 3600000)) { all[token] = { ...all[token], lastUsedAt: t }; write(all); }
    return { status: 200, body, etag };
  }

  return { forAccount, create, update, remove, render };
}

function simpleHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

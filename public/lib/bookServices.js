// Compatibility adapter for the two book managers ArrCC supports.
// Readarr uses the legacy *arr v1 contracts (`records`, command searches),
// while Bindery uses paginated `items` envelopes and resource actions.

export function listItems(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  if (data && Array.isArray(data.records)) return data.records;
  return [];
}

async function collectPages(fetchPage, { pageSize = 500, maxItems = 10000 } = {}) {
  const all = [];
  let offset = 0;
  for (;;) {
    const page = await fetchPage(offset, pageSize);
    const items = listItems(page);
    all.push(...items.slice(0, Math.max(0, maxItems - all.length)));
    const total = Number(page && (page.total ?? page.totalRecords));
    if (!items.length || all.length >= maxItems || (Number.isFinite(total) && all.length >= total)) break;
    offset += items.length;
  }
  return all;
}

export function normalizeBinderyQueueItem(item = {}) {
  const percentage = Math.max(0, Math.min(100, Number.parseFloat(item.percentage) || 0));
  const size = Number(item.size) || 0;
  return {
    ...item,
    title: item.title || item.book?.title || `#${item.id}`,
    size,
    sizeleft: item.sizeleft == null ? size * (1 - percentage / 100) : Number(item.sizeleft) || 0,
    timeleft: item.timeleft || item.timeLeft || '',
    author: item.book?.authorName ? { authorName: item.book.authorName } : item.author,
  };
}

export function normalizeBinderyHistoryItem(item = {}) {
  return {
    ...item,
    date: item.date || item.createdAt,
    author: item.author || (item.book?.authorName ? { authorName: item.book.authorName } : undefined),
    sourceTitle: item.sourceTitle || item.book?.title || '',
  };
}

// The History tab's filters for Bindery, with Sonarr's names. Bindery names
// its events its own way, so a filter can cover several.
export const BINDERY_HISTORY_FILTERS = [
  { id: 'all', label: 'All', types: [] },
  { id: 'grabbed', label: 'Grabbed', types: ['grabbed'] },
  { id: 'imported', label: 'Imported', types: ['bookImported', 'downloadFolderImported'] },
  { id: 'failed', label: 'Failed', types: ['downloadFailed', 'importFailed', 'importRejected'] },
  { id: 'files', label: 'Files changed', types: ['bookFileDeleted', 'bookRenamed', 'bookFileMoved'] },
];
const BINDERY_EVENTS = {
  grabbed: ['Grabbed', 'info'], bookImported: ['Imported', 'ok'], downloadFolderImported: ['Imported', 'ok'],
  downloadFailed: ['Failed', 'down'], importFailed: ['Import failed', 'down'], importRejected: ['Rejected', 'down'],
  downloadStalled: ['Stalled', 'warn'], downloadRequeued: ['Queued again', 'muted'],
  bookFileDeleted: ['Deleted', 'muted'], bookRenamed: ['Renamed', 'muted'], bookFileMoved: ['Moved', 'muted'],
  bookRebound: ['Matched again', 'muted'], bookLanguageCorrected: ['Language corrected', 'muted'],
};
export function binderyEventInfo(type) {
  const e = BINDERY_EVENTS[type];
  return e ? { label: e[0], cls: e[1] } : { label: type || 'Event', cls: 'muted' };
}
// The one line worth reading from an event's data (a JSON string in Bindery).
export function binderyEventDetail(r) {
  let d = r && r.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  if (!d || typeof d !== 'object') return '';
  if (r.eventType === 'bookImported' && typeof d.formats === 'string' && d.formats) return d.path ? `${d.formats} · ${d.path}` : d.formats;
  return String(d.message || d.error || d.reason || d.path || '');
}

// Bindery's history filters by one event type at a time (?eventType=), so a
// filter covering several asks for each and merges them, newest first. The
// first `count` events in all, and how many match.
const HISTORY_MAX = 500; // Bindery's largest page
export async function binderyHistoryPage(client, types = [], count = 40) {
  const limit = Math.min(Math.max(1, count), HISTORY_MAX);
  const one = (t) => client.get(`history?limit=${limit}&offset=0${t ? `&eventType=${encodeURIComponent(t)}` : ''}`);
  const pages = await Promise.all((types.length ? types : ['']).map(one));
  const at = (r) => Date.parse(r.date) || 0;
  const items = pages.flatMap(listItems).map(normalizeBinderyHistoryItem).sort((a, b) => at(b) - at(a) || (b.id || 0) - (a.id || 0)).slice(0, limit);
  const total = pages.reduce((sum, page) => sum + (Number(page && (page.total ?? page.totalRecords)) || listItems(page).length), 0);
  return { items, total, max: HISTORY_MAX };
}

export function createBookServiceClient(api, service) {
  const type = service && service.type;
  const key = service && service.key;
  if (type === 'bindery') {
    const client = api.bindery(key);
    return {
      type,
      library: () => collectPages((offset, limit) => client.get(`author?limit=${limit}&offset=${offset}`)),
      wanted: async (limit = 50) => listItems(await client.get(`wanted/missing?limit=${limit}&offset=0`)),
      // The newest wanted books first, with how many there are in all.
      wantedPage: async (limit = 50) => {
        const data = await client.get(`wanted/missing?limit=${limit}&offset=0&sort=date-new`);
        const items = listItems(data);
        return { items, total: Number(data && data.total) || items.length };
      },
      wantedIds: async () => (await collectPages((offset, limit) => client.get(`wanted/missing?limit=${limit}&offset=${offset}`))).map((b) => b.id).filter((id) => id != null),
      // Bindery searches the books a few at a time. Returns how many it took
      // on, and its reason when it took none (automatic grabbing switched off).
      searchMany: async (ids) => {
        const res = await client.post('wanted/bulk', { ids, action: 'search' });
        const results = Object.values((res && res.results) || {});
        const refused = results.find((r) => r && r.code === 'auto_grab_disabled');
        return { queued: results.filter((r) => r && r.ok && r.queued).length, refused: refused ? refused.error || 'Automatic grabbing is switched off in Bindery.' : '' };
      },
      queue: async () => listItems(await client.get('queue')).map(normalizeBinderyQueueItem),
      calendar: async (start, end) => collectPages((offset, limit) => client.get(`book?releaseFrom=${encodeURIComponent(start)}&releaseBefore=${encodeURIComponent(end)}&sort=releaseDate&limit=${limit}&offset=${offset}`)),
      history: async (limit = 30) => listItems(await client.get(`history?limit=${limit}&offset=0`)).map(normalizeBinderyHistoryItem),
      historyPage: (types, count) => binderyHistoryPage(client, types, count),
      search: (bookId) => client.post(`book/${encodeURIComponent(bookId)}/search`),
      removeQueue: (id) => client.del(`queue/${encodeURIComponent(id)}?deleteFiles=false&removeFromClient=true`),
    };
  }
  if (type === 'readarr' || type === 'lidarr') {
    const client = api.arrV1(key);
    const isReadarr = type === 'readarr';
    return {
      type,
      library: async () => listItems(await client.get(isReadarr ? 'author' : 'artist')),
      wanted: async (limit = 50) => listItems(await client.get(`wanted/missing?page=1&pageSize=${limit}&sortDirection=descending`)),
      queue: async () => listItems(await client.get('queue?page=1&pageSize=50')),
      calendar: async (start, end) => listItems(await client.get(`calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`)),
      history: async (limit = 30) => listItems(await client.get(`history?page=1&pageSize=${limit}&sortKey=date&sortDirection=descending`)),
      search: (id) => client.post('command', isReadarr ? { name: 'BookSearch', bookIds: [id] } : { name: 'AlbumSearch', albumIds: [id] }),
      removeQueue: (id) => client.del(`queue/${encodeURIComponent(id)}?removeFromClient=true&blocklist=true`),
    };
  }
  throw new Error(`Unsupported book service type: ${type || 'unknown'}`);
}

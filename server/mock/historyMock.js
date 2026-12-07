// Demo History for Sonarr and Radarr: grabs, failures, ignored downloads,
// deleted and renamed files beside the demo imports, with the data fields
// the apps send, paged and filtered by eventType (one or several numbers) as
// the History tab reads them, and Mark as failed.
//
// Imports keep coming from the mock's own list (importsSince), which other
// demo features (Insights, the digest) read, so their counts don't change.

// Event numbers (Sonarr's EpisodeHistoryEventType, Radarr's MovieHistoryEventType).
export const HISTORY_EVENTS = {
  series: { 1: 'grabbed', 2: 'seriesFolderImported', 3: 'downloadFolderImported', 4: 'downloadFailed', 5: 'episodeFileDeleted', 6: 'episodeFileRenamed', 7: 'downloadIgnored' },
  movie: { 1: 'grabbed', 3: 'downloadFolderImported', 4: 'downloadFailed', 6: 'movieFileDeleted', 7: 'movieFolderImported', 8: 'movieFileRenamed', 9: 'downloadIgnored' },
};

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const quality = (name, resolution, source) => ({ quality: { id: 0, name, source, resolution }, revision: { version: 1, real: 0, isRepack: false } });
const EN = [{ id: 1, name: 'English' }];

function seriesEvents() {
  const shows = [
    { id: 1, title: 'Severance', tvdbId: 371980, eps: [[2, 8, 'Sweet Vitriol'], [2, 7, 'Chikhai Bardo'], [2, 6, 'Attila'], [2, 5, 'Trojan’s Horse'], [2, 4, 'Woe’s Hollow'], [2, 3, 'Who Is Alive?'], [2, 2, 'Goodbye, Mrs. Selvig'], [2, 1, 'Hello, Ms. Cobel']] },
    { id: 2, title: 'The Bear', tvdbId: 405543, eps: [[3, 1, 'Tomorrow'], [3, 2, 'Next'], [3, 3, 'Doors'], [3, 4, 'Violet'], [3, 5, 'Children'], [3, 6, 'Napkins'], [3, 7, 'Legacy'], [3, 8, 'Ice Chips'], [3, 9, 'Apologies'], [3, 10, 'Forever']] },
    { id: 3, title: 'Foundation', tvdbId: 366972, eps: [[2, 1, 'In Seldon’s Shadow'], [2, 2, 'A Glimpse of Darkness'], [2, 3, 'Where Malignant Stars Burn'], [2, 4, 'The Sighted and the Seen'], [2, 5, 'The Sighted and the Seen'], [2, 6, 'Why the Moon Travels in Darkness'], [2, 7, 'A Necessary Death'], [2, 8, 'The Last Empress']] },
    { id: 5, title: 'Dexter', tvdbId: 79349, eps: [[1, 1, 'Dexter'], [1, 2, 'Crocodile'], [1, 3, 'Popping Cherry'], [1, 4, 'Let’s Give the Boy a Hand'], [1, 5, 'Love American Style'], [1, 6, 'Return to Sender'], [1, 7, 'Circle of Friends'], [1, 8, 'Shrink Wrap']] },
  ];
  const out = []; let id = 5000; let h = 3;
  for (const s of shows) {
    for (const [season, episode, title] of s.eps) {
      const ref = { seriesId: s.id, episodeId: s.id * 1000 + season * 100 + episode, series: { id: s.id, title: s.title, tvdbId: s.tvdbId }, episode: { id: s.id * 1000 + season * 100 + episode, seriesId: s.id, seasonNumber: season, episodeNumber: episode, title } };
      const tag = `${s.title.replace(/\W+/g, '.')}.S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
      const usenet = (s.id + episode) % 3 !== 0;
      const release = `${tag}.1080p.${usenet ? 'WEB-DL.DDP5.1.H.264-NTb' : 'WEB.h264-ETHEL'}`;
      const q = quality('WEBDL-1080p', 1080, 'web');
      const downloadId = `${usenet ? 'SABnzbd_nzo_' : ''}${(s.id * 7919 + episode * 104729).toString(16)}`;
      out.push({ id: id++, eventType: 'grabbed', date: hoursAgo(h += 5), sourceTitle: release, downloadId, ...ref, quality: q, languages: EN, customFormats: [{ id: 1, name: 'WEB Tier 01' }], customFormatScore: 1700, qualityCutoffNotMet: false,
        data: { indexer: usenet ? 'NZBgeek' : 'TorrentLeech', releaseGroup: usenet ? 'NTb' : 'ETHEL', size: String(1.4e9 + episode * 1e8), age: String(episode), ageHours: String(episode * 24 + 3), publishedDate: hoursAgo(h + episode * 24), downloadClient: usenet ? 'SABnzbd' : 'qBittorrent', downloadClientName: usenet ? 'SABnzbd' : 'qBittorrent', protocol: usenet ? '1' : '2', releaseSource: episode % 2 ? 'Rss' : 'InteractiveSearch', nzbInfoUrl: usenet ? `https://nzbgeek.info/geekseek.php?guid=${downloadId}` : '', customFormatScore: '1700', tvdbId: String(s.tvdbId) } });
    }
  }
  // Problems and file changes.
  out.push({ id: id++, eventType: 'downloadFailed', date: hoursAgo(26), sourceTitle: 'Dexter.S01E04.720p.HDTV.x264-FAIL', downloadId: 'SABnzbd_nzo_dexfail', seriesId: 5, episodeId: 5104, series: { id: 5, title: 'Dexter' }, episode: { id: 5104, seriesId: 5, seasonNumber: 1, episodeNumber: 4, title: 'Let’s Give the Boy a Hand' }, quality: quality('HDTV-720p', 720, 'television'), languages: EN,
    data: { message: 'Download failed: not on your server(s), missing articles', downloadClient: 'SABnzbd', downloadClientName: 'SABnzbd', indexer: 'NZBgeek', releaseGroup: 'FAIL', size: '900000000' } });
  out.push({ id: id++, eventType: 'downloadIgnored', date: hoursAgo(31), sourceTitle: 'The.Bear.S03E06.1080p.WEB.h264-SAMPLE', downloadId: 'bear0306ignored', seriesId: 2, episodeId: 2306, series: { id: 2, title: 'The Bear' }, episode: { id: 2306, seriesId: 2, seasonNumber: 3, episodeNumber: 6, title: 'Napkins' }, quality: quality('WEBDL-1080p', 1080, 'web'), languages: EN,
    data: { message: 'Manually ignored', downloadClient: 'qBittorrent', downloadClientName: 'qBittorrent' } });
  out.push({ id: id++, eventType: 'episodeFileDeleted', date: hoursAgo(70), sourceTitle: 'Severance.S02E05.720p.WEB-DL-GRP', seriesId: 1, episodeId: 1205, series: { id: 1, title: 'Severance' }, episode: { id: 1205, seriesId: 1, seasonNumber: 2, episodeNumber: 5, title: 'Trojan’s Horse' }, quality: quality('WEBDL-720p', 720, 'web'), languages: EN,
    data: { reason: 'Upgrade', size: '700000000', releaseGroup: 'GRP' } });
  out.push({ id: id++, eventType: 'episodeFileRenamed', date: hoursAgo(90), sourceTitle: 'Foundation - S02E02 - A Glimpse of Darkness.mkv', seriesId: 3, episodeId: 3202, series: { id: 3, title: 'Foundation' }, episode: { id: 3202, seriesId: 3, seasonNumber: 2, episodeNumber: 2, title: 'A Glimpse of Darkness' }, quality: quality('WEBDL-2160p', 2160, 'web'), languages: EN,
    data: { sourcePath: '/data/tv/Foundation/Season 2/foundation.s02e02.2160p.mkv', sourceRelativePath: 'Season 2/foundation.s02e02.2160p.mkv', path: '/data/tv/Foundation/Season 2/Foundation - S02E02 - A Glimpse of Darkness.mkv', relativePath: 'Season 2/Foundation - S02E02 - A Glimpse of Darkness.mkv' } });
  return out;
}

function movieEvents() {
  const movies = [
    { id: 1, title: 'Dune: Part Two', year: 2024, tmdbId: 693134 },
    { id: 3, title: 'Furiosa: A Mad Max Saga', year: 2024, tmdbId: 786892 },
    { id: 4, title: 'Oppenheimer', year: 2023, tmdbId: 872585 },
    { id: 5, title: 'Interstellar', year: 2014, tmdbId: 157336 },
    { id: 6, title: 'The Wild Robot', year: 2024, tmdbId: 1184918 },
  ];
  const out = []; let id = 6000; let h = 4;
  for (const m of movies) {
    for (const [tag, group, usenet] of [['2160p.UHD.BluRay.x265-TERMiNAL', 'TERMiNAL', true], ['1080p.WEB-DL.DDP5.1.H.264-FLUX', 'FLUX', false]]) {
      const release = `${m.title.replace(/:/g, '').replace(/\W+/g, '.')}.${m.year}.${tag}`;
      const downloadId = `${usenet ? 'SABnzbd_nzo_' : ''}${(m.id * 15485863 + group.length).toString(16)}`;
      out.push({ id: id++, eventType: 'grabbed', date: hoursAgo(h += 9), sourceTitle: release, downloadId, movieId: m.id, movie: { id: m.id, title: m.title, year: m.year, tmdbId: m.tmdbId },
        quality: usenet ? quality('Bluray-2160p', 2160, 'bluray') : quality('WEBDL-1080p', 1080, 'webdl'), languages: EN, customFormats: [{ id: 2, name: usenet ? 'UHD Bluray Tier 01' : 'WEB Tier 01' }], customFormatScore: usenet ? 2300 : 1700,
        data: { indexer: usenet ? 'NZBgeek' : 'BeyondHD', releaseGroup: group, size: String(usenet ? 58e9 : 9.2e9), age: '2', ageHours: '51', publishedDate: hoursAgo(h + 51), downloadClient: usenet ? 'SABnzbd' : 'qBittorrent', downloadClientName: usenet ? 'SABnzbd' : 'qBittorrent', protocol: usenet ? '1' : '2', releaseSource: usenet ? 'Search' : 'Rss', nzbInfoUrl: usenet ? `https://nzbgeek.info/geekseek.php?guid=${downloadId}` : '', tmdbId: String(m.tmdbId) } });
    }
  }
  out.push({ id: id++, eventType: 'downloadFailed', date: hoursAgo(40), sourceTitle: 'Furiosa.A.Mad.Max.Saga.2024.1080p.WEBRip.x264-FAKE', downloadId: 'SABnzbd_nzo_furiosafail', movieId: 3, movie: { id: 3, title: 'Furiosa: A Mad Max Saga', year: 2024 }, quality: quality('WEBRip-1080p', 1080, 'webrip'), languages: EN,
    data: { message: 'Found potentially dangerous file with extension: .lnk', downloadClient: 'SABnzbd', downloadClientName: 'SABnzbd', indexer: 'NZBgeek' } });
  out.push({ id: id++, eventType: 'movieFileDeleted', date: hoursAgo(120), sourceTitle: 'Oppenheimer.2023.1080p.WEB-DL-GRP', movieId: 4, movie: { id: 4, title: 'Oppenheimer', year: 2023 }, quality: quality('WEBDL-1080p', 1080, 'webdl'), languages: EN, data: { reason: 'Upgrade', size: '8100000000' } });
  out.push({ id: id++, eventType: 'movieFileRenamed', date: hoursAgo(150), sourceTitle: 'Interstellar (2014).mkv', movieId: 5, movie: { id: 5, title: 'Interstellar', year: 2014 }, quality: quality('Bluray-2160p', 2160, 'bluray'), languages: EN,
    data: { sourcePath: '/data/movies/Interstellar (2014)/interstellar.2014.2160p.mkv', path: '/data/movies/Interstellar (2014)/Interstellar (2014) {imdb-tt0816692} [Bluray-2160p].mkv' } });
  return out;
}

/**
 * Mounts GET /api/v3/history and POST /api/v3/history/failed/:id.
 *   imports(cb): calls cb(rows) with the mock's import events.
 *   onFailed(record): what Mark as failed also does (e.g. blocklist it).
 */
export function mountArrHistory(app, { kind, imports, onFailed = () => {} }) {
  const extra = kind === 'series' ? seriesEvents() : movieEvents();
  const strip = (req) => (r) => {
    const o = { ...r };
    if (req.query.includeSeries !== 'true') delete o.series;
    if (req.query.includeEpisode !== 'true') delete o.episode;
    if (req.query.includeMovie !== 'true') delete o.movie;
    return o;
  };
  app.get('/api/v3/history', (req, res) => imports((importRows) => {
    const types = [].concat(req.query.eventType ?? []).filter((x) => x !== '').map(Number).filter(Number.isFinite);
    const names = types.map((t) => HISTORY_EVENTS[kind][t]).filter(Boolean);
    let rows = [...importRows, ...extra];
    if (types.length) rows = rows.filter((r) => names.includes(r.eventType));
    rows = rows.sort((a, b) => String(b.date).localeCompare(String(a.date))).map(strip(req));
    const size = Math.max(1, Number(req.query.pageSize) || 10); const page = Math.max(1, Number(req.query.page) || 1);
    res.json({ page, pageSize: size, sortKey: 'date', sortDirection: 'descending', totalRecords: rows.length, records: rows.slice((page - 1) * size, page * size) });
  }));
  app.post('/api/v3/history/failed/:id', (req, res) => {
    const rec = extra.find((r) => r.id === Number(req.params.id));
    if (!rec) return res.status(404).json({ message: 'History item not found' });
    if (rec.eventType !== 'grabbed') return res.status(400).json({ message: 'Only grabbed items can be marked as failed' });
    const { id: _id, ...rest } = rec;
    extra.push({ ...rest, id: Math.max(...extra.map((r) => r.id)) + 1, eventType: 'downloadFailed', date: new Date().toISOString(), data: { message: 'Manually marked as failed', downloadClient: rec.data.downloadClient, downloadClientName: rec.data.downloadClientName, indexer: rec.data.indexer, releaseGroup: rec.data.releaseGroup } });
    onFailed(rec);
    res.json({});
  });
}

// Demo scheduled tasks, updates and log files for Sonarr, Radarr, Lidarr and
// Prowlarr: system/task, update, log/file and log/file/<name>, shaped like
// the apps' own answers. Sonarr and Prowlarr have an update waiting; Radarr
// and Lidarr are up to date.

const MIN = 60000;
const iso = (t) => new Date(t).toISOString();
const stamp = (t) => new Date(t).toISOString().replace('T', ' ').replace(/(\.\d)\d\dZ$/, '$1');

const TASKS = {
  Sonarr: [['Application Update Check', 'ApplicationUpdateCheck', 360], ['Backup', 'Backup', 10080], ['Check Health', 'CheckHealth', 360], ['Clean Up Recycle Bin', 'CleanUpRecycleBin', 1440], ['Housekeeping', 'Housekeeping', 1440], ['Import List Sync', 'ImportListSync', 360], ['Messaging Cleanup', 'MessagingCleanup', 5], ['Refresh Monitored Downloads', 'RefreshMonitoredDownloads', 1], ['Refresh Series', 'RefreshSeries', 720], ['Rss Sync', 'RssSync', 15]],
  Radarr: [['Application Update Check', 'ApplicationUpdateCheck', 360], ['Backup', 'Backup', 10080], ['Check Health', 'CheckHealth', 360], ['Clean Up Recycle Bin', 'CleanUpRecycleBin', 1440], ['Housekeeping', 'Housekeeping', 1440], ['Import List Sync', 'ImportListSync', 360], ['Messaging Cleanup', 'MessagingCleanup', 5], ['Refresh Collections', 'RefreshCollections', 1440], ['Refresh Monitored Downloads', 'RefreshMonitoredDownloads', 1], ['Refresh Movie', 'RefreshMovie', 1440], ['Rss Sync', 'RssSync', 15]],
  Lidarr: [['Application Update Check', 'ApplicationUpdateCheck', 360], ['Backup', 'Backup', 10080], ['Check Health', 'CheckHealth', 360], ['Clean Up Recycle Bin', 'CleanUpRecycleBin', 1440], ['Housekeeping', 'Housekeeping', 1440], ['Import List Sync', 'ImportListSync', 360], ['Messaging Cleanup', 'MessagingCleanup', 5], ['Refresh Artist', 'RefreshArtist', 720], ['Refresh Monitored Downloads', 'RefreshMonitoredDownloads', 1], ['Rss Sync', 'RssSync', 15]],
  Prowlarr: [['Application Indexer Sync', 'ApplicationIndexerSync', 360], ['Application Update Check', 'ApplicationUpdateCheck', 360], ['Backup', 'Backup', 10080], ['Check Health', 'CheckHealth', 360], ['Housekeeping', 'Housekeeping', 1440], ['Indexer Definition Update', 'IndexerDefinitionUpdate', 720], ['Messaging Cleanup', 'MessagingCleanup', 5]],
};

function tasks(app, started) {
  const now = Date.now();
  return (TASKS[app] || []).map(([name, taskName, interval], i) => {
    const last = started[taskName] || now - ((i * 37) % Math.max(1, interval)) * MIN - 2 * MIN;
    const secs = taskName === 'RefreshSeries' || taskName === 'RefreshMovie' || taskName === 'RefreshArtist' ? 184.5 : taskName === 'Backup' ? 12.2 : taskName === 'RssSync' ? 6.8 : 0.4;
    const span = `00:${String(Math.floor(secs / 60)).padStart(2, '0')}:${(secs % 60).toFixed(7).padStart(10, '0')}`;
    return { id: i + 1, name, taskName, interval, lastExecution: iso(last), lastStartTime: iso(last - secs * 1000), nextExecution: iso(last + interval * MIN), lastDuration: span };
  });
}

function updates(app, version) {
  const day = 86400000; const now = Date.now();
  const bump = (v, n) => { const p = v.split('.').map(Number); p[p.length - 2] += n; return p.join('.'); };
  const installed = { version, branch: app === 'Prowlarr' ? 'master' : 'main', releaseDate: iso(now - 40 * day), installed: true, installedOn: iso(now - 33 * day), installable: false, latest: false, changes: { new: [], fixed: [] } };
  if (app === 'Radarr' || app === 'Lidarr') return [{ ...installed, latest: true }];
  return [
    { version: bump(version, 2), branch: installed.branch, releaseDate: iso(now - 3 * day), installed: false, installable: true, latest: true, changes: {
      new: app === 'Sonarr' ? ['Show the custom format score in Interactive Search', 'Parse more anime release groups'] : ['New indexers: SceneTime, TorrentDay definitions updated'],
      fixed: app === 'Sonarr' ? ['Season packs with a missing episode no longer import twice', 'Calendar feed times for shows that air after midnight'] : ['Sync to Sonarr when an app is renamed'],
    } },
    { version: bump(version, 1), branch: installed.branch, releaseDate: iso(now - 18 * day), installed: false, installable: true, latest: false, changes: { new: [], fixed: ['Faster startup with large libraries'] } },
    installed,
  ];
}

function logFiles(app, logName) {
  const out = [];
  const until = Date.now();
  for (let k = 0; k < 3; k++) {
    const end = until - k * 7200000; const start = end - 7200000;
    const lines = [];
    const add = (t, level, logger, message, extra = []) => lines.push([t, [`${stamp(t)}|${level}|${logger}|${message}`, ...extra].join('\n')]);
    for (let t = start, i = 0; t < end; t += MIN, i++) {
      if (i % 15 === 0) add(t + 400, 'Info', 'RssSyncService', `RSS Sync Completed. Reports found: ${42 + ((i * 7) % 19)}, Reports grabbed: ${i % 45 === 0 ? 1 : 0}`);
      const lost = { Sonarr: ['DownloadedEpisodesImportService', 'tv/The.Bear.S03E05.1080p.WEB.h264-ETHEL'], Lidarr: ['DownloadedTracksImportService', 'music/Daft.Punk-Random.Access.Memories-2013-WEB-FLAC'] }[app] || ['DownloadedMoviesImportService', 'movies/Civil.War.2024.1080p.WEB-DL-FLUX'];
      if (app !== 'Prowlarr' && k === 0 && i % 20 === 5) add(t + 900, 'Error', lost[0], `Import failed, path does not exist or is not accessible by ${app}: /downloads/complete/${lost[1]}. Ensure the path exists and the user running ${app} has the correct permissions to access this file/folder`);
    }
    if (k === 1) {
      for (const n of [1, 2]) {
        const feed = { Radarr: ['movie', '2000'], Lidarr: ['music', '3000'] }[app] || ['tvsearch', '5000'];
        add(start + n * 1800000, 'Error', 'Newznab', `An error occurred while processing feed. https://api.nzbgeek.info/api?t=${feed[0]}&cat=${feed[1]}&extended=1&apikey=(removed)&offset=0&limit=100`,
          ['', '[v4.0.10] System.Net.Http.HttpRequestException: Response status code does not indicate success: 503 (Service Unavailable).', '   at NzbDrone.Common.Http.HttpClient.ExecuteAsync(HttpRequest request)']);
      }
    }
    if (k === 2) add(start + 1200000, 'Warn', app === 'Prowlarr' ? 'IndexerFactory' : 'DownloadDecisionMaker', app === 'Prowlarr' ? 'Indexer TorrentLeech has been disabled for 1 hour due to failures' : `Couldn’t parse quality from release title: ${app === 'Lidarr' ? 'Radiohead-Kid.A-2000-WEB' : 'Severance.S02E09.WEBRip'}`);
    lines.sort((x, y) => x[0] - y[0]);
    out.push({ filename: k === 0 ? `${logName}.txt` : `${logName}.${k - 1}.txt`, lastWriteTime: iso(end), text: `${lines.map((l) => l[1]).join('\n')}\n` });
  }
  return out;
}

/** Mounts the endpoints under `base` ('/api/v3' or '/api/v1'). */
export function mountArrMaintenance(app, { base, name, version }) {
  const started = {};
  const logName = name.toLowerCase();
  app.get(`${base}/system/task`, (req, res) => res.json(tasks(name, started)));
  app.get(`${base}/update`, (req, res) => res.json(updates(name, version)));
  app.get(`${base}/log/file`, (req, res) => res.json(logFiles(name, logName).map((f, i, all) => ({ id: all.length - i, filename: f.filename, lastWriteTime: f.lastWriteTime, contentsUrl: `${base}/log/file/${f.filename}`, downloadUrl: `/logfile/${f.filename}` }))));
  app.get(`${base}/log/file/:filename`, (req, res) => {
    const f = logFiles(name, logName).find((x) => x.filename === req.params.filename);
    if (!f) return res.status(404).json({ message: 'NotFound' });
    res.type('text/plain').send(f.text);
  });
  // A task run from the list shows as just run.
  return { ran: (taskName) => { started[taskName] = Date.now(); } };
}

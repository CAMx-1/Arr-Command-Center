# 🎬 Arr Command Center

A single, locally-hosted web dashboard to view and manage your whole media stack —
**Sonarr**, **Radarr**, **Lidarr**, **Bindery** (with legacy **Readarr** fallback), **Overseerr/Seerr**, **SABnzbd**,
**qBittorrent**, **Transmission**, **Deluge**, **NZBGet**, **Flood**, **Tautulli**, **Bazarr**, **Prowlarr**, **Plex**, **Jellyfin**, **Emby**,
**Audiobookshelf**, **Autobrr**, **Maintainerr**, **Tdarr**, **Portainer** (read-only), **Glances**, **Pi-hole**,
**AdGuard Home**, **Syncthing**, **Navidrome**, **Pulsarr**, **Whisparr**, **TrueNAS**, **Unraid**, **Unpackerr**,
**Speedtest Tracker**, and any Newznab **indexer** — from one place.

Built as a self-hosted replacement for the now-discontinued **LunaSea** iOS app. Because
it's a responsive web app, it works from your phone's browser (and you can "Add to Home
Screen" for an app-like experience), your laptop, or anywhere on your network.

The key feature: a small **backend proxy** that injects your **Cloudflare Access service
token** headers (`CF-Access-Client-Id` / `CF-Access-Client-Secret`) and each service's API
key on every request. That means your services can stay locked down behind Cloudflare
Access, and secrets never touch the browser.

## Watch the promo



https://github.com/user-attachments/assets/7a740e3c-3042-4dfe-b002-9ec1d6c8a551



*34-second tour: unified dashboard, Seerr requests, SABnzbd downloads, Tautulli streams,
and the iOS app with local-only mode. Click the image to play.*

## Setup & walkthrough video

[![Setup and walkthrough video](docs/tutorial-poster.jpg)](docs/tutorial.md)

*5½ minutes, from `git clone` to a working dashboard: add a service, tour every menu and
setting, then the iPhone app in server and local-only mode. Chapters and notes are in
[docs/tutorial.md](docs/tutorial.md), or [download the video](docs/tutorial.mp4).*

---

## Screenshots

### Overview dashboard

![Arr Command Center home dashboard](docs/home-page.png)

*Live status hexes for every service (37 in the demo, including Unpackerr and Speedtest
Tracker) with at-a-glance stats, a filterable activity
feed, and a Seerr requests panel. The whole Overview is customizable — reorder, resize,
show/hide widgets, and keep multiple dashboards (see Settings).*

### iPhone app

![Arr Command Center on iPhone: overview, request progress, ratings and live streams](docs/mobile.png)

*The same dashboard as a native iOS app (or an installable web app) with a hex bottom
bar for your favorite services — approve requests, track downloads, check ratings and
stop streams from your phone.*

### Sonarr library (Hexagon view)

![Sonarr library in hexagon view](docs/sonarr-library.png)

*Poster hexes show monitored status and episode progress, with per-title Info, Seasons,
Search, and Auto actions. Tabs across the top add Calendar, Wanted, Queue, History, and a
full System panel — and you can save filtered "views" for one-click recall.*

### Radarr library (List view)

![Radarr library in list view](docs/radarr-library.png)

*A compact list view with download/monitor status, file size, and quick actions. Toggle
between Hexagon, List, and Table per page — your choice is remembered and reflected in the
URL so you can bookmark or share it.*

### Sortable table view

![Sonarr library in sortable table view](docs/sonarr-table.png)

*The Table view turns any library into a dense, sortable grid — click a column to sort,
tick rows for bulk actions, and combine it with the title filter, status dropdown, and
saved views.*

### Filter your library

![Filtering the library by title and status](docs/library-filter.png)

*Filter Sonarr/Radarr/Lidarr/Readarr libraries instantly by title, plus a status dropdown
(Monitored, Missing, Downloaded, Continuing, …). The filter, sort, and view mode all live
in the URL for deep-linking.*

### Overseerr / Seerr requests

![Overseerr pending requests with approve and decline](docs/overseerr.png)

*Approve or decline pending requests with one click, browse All requests, Issues, and
Recently added, or jump to Discover to create a new request — posters pulled straight
from TMDB.*

### Live request progress

![All requests with live download progress bars](docs/requests.png)

*Every request shows where it really is — awaiting approval, downloading with percent and
time left, upgrading, available, or an import that needs attention — matched against the
Sonarr/Radarr queues.*

### Ratings and where to watch

![Detail popup with Rotten Tomatoes, IMDb and streaming providers](docs/detail-ratings.png)

*Open any title for a rich detail view: TMDB, Rotten Tomatoes and IMDb ratings, runtime,
genres, and where it's streaming, renting or for sale in your region.*

### Calendar

![Calendar of upcoming episodes and movie releases](docs/calendar.png)

*One calendar across every Sonarr, Radarr, Lidarr and book app (Chaptarr, Readarr, Bindery), with
per-instance filter chips and a next-7-days list. **Subscribe…** gives you a private calendar
address for Apple Calendar, Google Calendar or Outlook.*

### Cleanup

![Cleanup page listing unwatched titles by size](docs/cleanup.png)

*Find space to reclaim: titles nobody has watched (from Tautulli history) in a chosen
window, largest first, skipping recent additions — remove them straight from the list.*

### Tautulli — active streams

![Tautulli active streams](docs/tautulli.png)

*See who's watching what: active stream count, direct-play/transcode, bandwidth, and
now-playing details with a Stop control, plus History, Statistics, and Graphs tabs.*

### Settings

![Settings with tabs and an open Weekly digest row](docs/settings.png)

*Settings are grouped into tabs (You, Notifications, Services, Automation, Admin, System).
Each row shows its current value and opens in place; search finds any setting, and badges
flag what needs attention. Only the tabs your role can use are shown.*

### Service uptime

![Service cards with 24-hour uptime bars](docs/uptime.png)

*Each service card shows a 24-hour uptime bar and percentage. If a service stays down for
two minutes you get a "down" alert, and a "recovered" alert when it comes back.*

### Notification channels

![Push notification categories and ntfy/Discord channels](docs/notifications.png)

*Choose what to be alerted about (including problems and the weekly digest), then fan
alerts out to ntfy, Gotify, Discord, Telegram, email, Pushover, Slack, Matrix, Apprise or any
webhook, each with its own categories. ntfy alerts for new requests include Approve/Decline buttons, so you can
act from the lock screen.*

### Push notifications (iOS / Safari)

<img src="docs/push-notifications.jpg" alt="Web push notification on iPhone" width="320" />

*Native Web Push on iPhone (add to Home Screen), plus desktop browsers — a background poller sends alerts for completed downloads, failures, and requests needing approval, with per-category toggles.*

---

## Why a backend proxy?

Your services sit behind Cloudflare Access. To reach their APIs, each request needs:

1. `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers (the Cloudflare Access
   **service token**), and
2. the service's own API key (`X-Api-Key` for the *arr apps / Overseerr, `?apikey=` for
   SABnzbd).

A browser **can't** safely hold those secrets or set the Cloudflare headers on cross-origin
requests. So this app runs a tiny Node server next to your stack that:

```
Browser ──▶ /api/proxy/<service>/<path> ──▶ Node proxy ──▶ https://service.example.com
                                             (adds CF-Access-* headers + API key)
```

Only the dashboard is exposed to you; the secrets live on the server in `config.json`
(or environment variables).

---

## Quick start (demo mode — no real services needed)

```bash
npm install
npm run demo
```

Then open <http://localhost:7373>. This spins up a full set of **bundled mock services**
(Sonarr, Radarr, Lidarr, Bindery, legacy Readarr, Overseerr, SABnzbd, qBittorrent,
Transmission, Deluge, NZBGet, Flood, Jellyfin, Emby, Audiobookshelf, Tautulli, Bazarr,
Autobrr, Maintainerr, Tdarr, a Plex Media Server, and a Newznab indexer) with fake data so you can click around immediately. The mock services
even *require* the injected API key and record the Cloudflare Access headers, proving the
proxy works end-to-end.

## Real setup

```bash
npm install
cp config.example.json config.json
# edit config.json with your URLs, API keys, and Cloudflare Access token
npm start
```

Open <http://localhost:7373>.

**Or let it find your apps:** start with `"services": {}` in `config.json`. The first visit
opens the setup wizard. It looks for Sonarr, Radarr, Seerr, Plex and the rest on this server,
the Docker host, the usual Docker container names (`sonarr`, `radarr`, …) and any hosts you
type in. Tick the switch to also try every address on the server's own /24 network. For each
app it finds, it asks only for the API key (or login), checks it, and saves the service. It
only contacts private addresses and only opens each app's public login page; it never sends
or guesses keys while looking. Run it again any time from **Settings → Services → Find
services** (admins). If `config.json` is read-only, as in the Docker setup, it saves the
services in `data/services.json` instead (see [Docker](#docker)). If the data folder can't be
written either, it checks each key and gives you the lines to paste into `config.json`.

---

## Configuration

Copy `config.example.json` → `config.json` and fill it in:

```jsonc
{
  "port": 7373,
  "host": "0.0.0.0",
  "auth": {
    "enabled": false,          // set true to require basic-auth on the whole dashboard
    "username": "admin",
    "password": "change-me"
  },
  "services": {
    "sonarr": {
      "label": "Sonarr",
      "type": "sonarr",         // sonarr | radarr | lidarr | bindery | readarr |
                                //   overseerr | sabnzbd | qbittorrent | transmission |
                                //   deluge | nzbget | flood | jellyfin | emby |
                                //   audiobookshelf | tautulli | bazarr | prowlarr |
                                //   autobrr | maintainerr | tdarr | indexer | plex
      "enabled": true,
      "baseUrl": "https://sonarr.example.com",
      "apiKey": "YOUR_SONARR_API_KEY",
      "cloudflareAccess": {
        "clientId": "xxxxxxxx.access",
        "clientSecret": "yyyyyyyy"
      }
    }
    // ... radarr, lidarr, bindery, readarr, overseerr, sabnzbd, qbittorrent,
    //     transmission, deluge, nzbget, tautulli, bazarr, prowlarr, indexer, plex
  }
}
```

Where to find each **API key**:

| Service     | Location |
|-------------|----------|
| Sonarr      | Settings → General → API Key |
| Radarr      | Settings → General → API Key |
| Lidarr      | Settings → General → API Key |
| Bindery     | Settings → General → Security → API Key |
| Readarr (legacy) | Settings → General → API Key |
| Prowlarr    | Settings → General → API Key |
| Overseerr   | Settings → General → API Key |
| SABnzbd     | Config → General → API Key |
| Tautulli    | Settings → Web Interface → API Key |
| Bazarr      | Settings → General → API Key |
| Indexer     | Newznab: your account's API key |
| qBittorrent | API key (5.2+) or WebUI username/password |
| Transmission | Optional RPC Basic-auth username/password |
| Deluge      | Deluge Web password |
| NZBGet      | `ControlUsername` / `ControlPassword` |
| Plex        | Signed in with your Plex account — no manual key needed |
| Jellyfin    | Dashboard → API Keys |
| Emby        | Dashboard → Advanced → Security → API Keys |
| Flood       | Your Flood login username/password (ACC keeps the session server-side) |
| Audiobookshelf | Settings → API Keys (v2.26+), or your user's API token. Live sessions need an admin key |
| Autobrr     | Settings → API keys |
| Maintainerr | No API key — Maintainerr has no API auth, so keep it on your LAN/VPN |
| Tdarr       | Only if server auth is enabled: Tools → API Keys |

### Users and roles (account sign-in)

People can sign in with **Plex** (`auth.plex.enabled`), their **Jellyfin** or **Emby**
account (`auth.jellyfin.enabled`, `auth.emby.enabled`), or **OIDC** single sign-on such as
Authentik, Authelia, Pocket ID or Keycloak (`auth.oidc.enabled`). Any of them can be on at
the same time; the sign-in page shows a button for each. In the iPhone app, Plex's sign-in
page opens in Safari's in-app browser, where typing, pasting and saved passwords work, and
closes by itself when Plex is done. With account sign-in on, each person
who signs in has a role:

| Role | Can |
|------|-----|
| admin | Everything: settings, services, users, logs and deleting |
| user | Browse, request, search, grab and manage downloads. No settings, no deleting |
| guest | Read-only |

Everyone in `auth.plex.allowedUsers` is an admin, so existing setups keep full
access. Add people and change roles in **Settings → Users & roles** (admins
only); those entries are stored in `data/store.json`. You can also set roles in
`config.json` with `auth.plex.roles` (for example `{ "kid@example.com": "guest" }`).
With `allowAnyPlexUser`, people who aren't listed get `auth.plex.defaultRole`
(default `guest`). Roles are enforced by the server on every request, and
removing someone or changing their role takes effect on their next request.

**Services each role can see** — in the same section, turn off **All services** for users or
guests and tick the services they may use. Admins always see everything. A hidden service is
left out of the sidebar, Home, search, status, uptime and the activity feed for that role, and
the server refuses every request to it (the proxy, live updates and the service's own pages).
Push notifications about a hidden service only go to people who can see it. While All services
is on, services you add later are included.

**Two-factor sign-in** (admins) — **Settings → You → Sign-in & security**. After Plex (or Jellyfin,
Emby or OIDC), the sign-in page asks for a second step: a 6-digit code from an authenticator app (1Password, iOS
Passwords, Google Authenticator, Authy, …) or a **passkey** (Touch ID, Face ID, Windows Hello, a
security key, or a password manager that keeps passkeys). Setting up the app shows a QR code to
scan, a link that opens the app, and the key to type in. The first method you add gives you 10
one-time recovery codes, shown once, and signs out your other browsers. A code is accepted 30
seconds either side of now and only once; five wrong codes pause code entry for a few minutes.
The code field opens the number pad; **Use a recovery code** under it switches to the normal
keyboard, as recovery codes have letters.
Passkeys need the server on https (or `localhost`) and only work on the address they were made
on. Removing a passkey, turning two-factor off or making new recovery codes asks you to confirm
it's you first. If you lose your phone and your recovery codes, stop the server, remove your
entry (your account name in lower case: a Plex username, or `jellyfin:name`, `emby:name` or `oidc:name`) under `"twoFactor"` in `data/store.json`, and start it
again.

**Where you're signed in** — the same section lists each browser signed in to your account
(device, last active, IP), with **Sign out** for each and **Sign out everywhere else**. Admins
also see everyone else's sessions and can end them. Signing out ends the session on the server,
so a copied cookie stops working too. Two-factor and the session list need account sign-in (Plex, Jellyfin, Emby or OIDC);
with Basic auth, change the password to sign everyone out.

**Confirm it's you** — with two-factor on, deleting files (removing a title with its files,
deleting a file, removing a download with its data), changing roles or the services a role sees,
and making or restoring a backup of Arr Command Center ask for a code, a recovery code or a
passkey, unless you confirmed in the last 10 minutes. Signing in with two-factor counts. The
server checks it on each of those requests, and the page retries the request after you confirm.

**Sign-in alerts** — when your account signs in on a browser it hasn't used before, you get a
push notification on your devices (category "Sign-ins from a new device"); an admin's alert also
goes to the notification channels. An account's first browser doesn't alert, and browsers that
were already signed in are remembered without one. **Known browsers** in the same section lists
them, and **Forget the other browsers** makes the next sign-in anywhere else alert. Turning
alerts off asks you to confirm it's you. The Login log marks sign-ins from a new browser.

**Sign in with Jellyfin or Emby** — people sign in with their own Jellyfin or Emby username and
password, which the server checks with the Jellyfin/Emby service in `config.json` (the first of
that type, or the one named in `auth.jellyfin.service` / `auth.emby.service`). The session that
check starts on Jellyfin/Emby is ended at once, so no extra device is left signed in there.
Jellyfin and Emby administrators are admins here, unless `adminsAreAdmins` is `false` or they're
listed with another role. Everyone else needs an entry in **Settings → Users & roles** (choose
**Jellyfin** or **Emby** and type the name; it's stored as `jellyfin:name`), or `allowAnyUser`
with a `defaultRole`. Eight wrong passwords pause sign-in for that username and browser for a few
minutes.

```json
"auth": {
  "jellyfin": { "enabled": true, "service": "jellyfin", "allowAnyUser": false, "defaultRole": "guest" }
}
```

**Sign in with OIDC** — the authorization code flow with PKCE. Create an OAuth2/OIDC client in your
provider with the redirect address `https://<your host>/api/auth/oidc/callback` (or set
`redirectUri`), then:

```json
"auth": {
  "oidc": {
    "enabled": true, "name": "Authentik",
    "issuer": "https://auth.example.com/application/o/arrcc/",
    "clientId": "…", "clientSecret": "…",
    "adminGroups": ["arrcc-admins"], "userGroups": ["family"], "guestGroups": [],
    "allowAnyUser": false, "defaultRole": "guest"
  }
}
```

`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `OIDC_REDIRECT_URI` can be set as
environment variables instead. A role comes from, in order: an entry in Users & roles for the
account (`oidc:<username>`) or for its email when the provider says the email is verified, the
`admins` list (usernames or emails), the groups (`groupsClaim`, default `groups`; asked for with
the `groups` scope), then `allowAnyUser`. Group changes apply at the next sign-in. The ID token's
signature is checked against the provider's published keys, and only RSA, ECDSA and Ed25519
signatures are accepted. An email only counts when the provider marks it verified; `trustEmail: true`
trusts every email from a provider that doesn't say. In the iPhone app the sign-in opens in Safari, where saved passwords and
passkeys work (Pocket ID needs that), and comes back to the app by itself. If Cloudflare Access
protects the server, Safari asks for the Access sign-in the first time, because it doesn't share
the app's cookies.

Accounts from Jellyfin, Emby and OIDC work like Plex ones: two-factor and passkeys, the list of
signed-in browsers, sign-in alerts, settings that follow you and the Login log. They're named
`jellyfin:…`, `emby:…` and `oidc:…` so they can't be mistaken for a Plex username.

**Requests are filed under the person who makes them** — with account sign-in, a request (or an
issue) made in Arr Command Center goes to Seerr as that person's Seerr account, so Seerr's approval
rules, request limits and "requested by" apply to them, as if they'd used Seerr itself. Earlier
versions filed every request under Seerr's owner account: approved straight away and outside
everyone's limits (requests already made stay that way). People are matched by Plex account,
Jellyfin/Emby user or verified email. Someone Seerr doesn't know yet is added with Seerr's own
import (as its **Import Plex Users** does) when Seerr lets new users sign in; otherwise the request
is refused with a reason. Admins Seerr doesn't know keep using the owner account. With Basic auth
or no sign-in there's only one person, so requests stay with the owner.

### Migrating Readarr to Bindery

Readarr was archived in June 2025. Arr Command Center keeps Readarr available as an
explicit legacy fallback, but new book-manager setups should use Bindery.

1. In Bindery, open **Settings → Import** and upload the old `readarr.db` (or run
   `bindery migrate readarr /path/to/readarr.db`). Bindery imports authors, indexers,
   download clients, and blocklist; existing files are attached later with its Library Scan.
2. Add Bindery to Arr Command Center as a separate `bindery` service using the API key
   from **Bindery → Settings → General → Security**.
3. Keep the Readarr service enabled until you have verified the migrated catalogue and
   downloads. The two pages remain separate: ArrCC never redirects searches or destructive
   queue actions from one database to the other automatically.

See Bindery's [official migration guide](https://github.com/vavallee/bindery/blob/main/docs/Migrating-From-Readarr-Wiki.md)
for two-instance ebook/audiobook migrations and library-scan details.

### Chaptarr and other Readarr-compatible apps

Chaptarr speaks Readarr's v1 API, so add it as a `readarr` service. The "Legacy Readarr"
notice only shows when the app reports itself as Readarr, and `"icon": "chaptarr"` gives it
its own icon:

```json
"chaptarr": { "label": "Chaptarr", "type": "readarr", "baseUrl": "http://192.168.1.10:8789", "apiKey": "…", "icon": "chaptarr" }
```

Readarr-type services get the same page as Sonarr and Radarr, with the differences of books:

- **Library** — authors with their pictures as hexagons, a list or a sortable table, filtered by
  name and status (monitored, with files, continuing, ended). Each shows its files, size on disk
  and how many books are monitored. On Chaptarr, All / Audiobooks / Ebooks shows only the
  authors with that format, with that format's counts. **☑ Select** works like Sonarr's and
  Radarr's: pick authors (or every one the filter shows) and monitor, unmonitor, search,
  refresh, tag or remove them at once, or edit their monitoring, quality and metadata profile
  and root folder (Chaptarr: per format, side by side). A search of many authors only asks
  about those with missing books.
- **Author page** — the author's picture, biography, genres and links, and every book grouped by
  series in reading order, with its cover. Each book shows whether it is on disk, missing or not
  monitored, its format and size, and its narrator. Monitor or unmonitor a book or a whole
  series, search automatically or pick a release yourself (interactive search), and open a
  book's details and files. The list starts with the books that are monitored or on disk; long
  lists start with each series folded. Chaptarr authors with both audiobooks and ebooks get a
  switch between the two, as in Chaptarr.
- **Editions** — a book's **Edition** action lists every edition of it, grouped by narrator for
  audiobooks, with length, publisher, year, language, ASIN or ISBN and files, and a filter for
  long lists. For an audiobook the edition is the recording: its narrator and length are what
  the app matches releases and writes tags with. **Use** switches after a confirmation, and
  **Automatically switch edition** hands the choice back to the app. Book details show the
  edition in use.
- **Add book** — search for one book and add it without the rest of the author's books. A new
  author comes along with only this book monitored. A copy already in the library that isn't
  monitored offers Monitor instead.
- **Audiobooks and ebooks (Chaptarr)** — Add author can add an author's audiobooks, ebooks or
  both, each with its own root folder and profiles. **Add ebooks** / **Add audiobooks** on the
  author page (also in Edit, and **Add format…** in ☑ Select for several authors) sets up the
  format an author is missing. Chaptarr then lists that format's books, monitored as "monitor
  new books" says (None unless you choose otherwise). Wanted switches between audiobooks and
  ebooks too.
- **Add, edit and remove authors** — search for an author and add them with a root folder,
  quality and metadata profile (Chaptarr: per format), which books to monitor and whether to
  search right away; the root folder's own defaults are filled in. Edit monitoring, quality
  profile, "monitor new books" and tags (Chaptarr: for each format). Removing can also delete
  the author's files; Chaptarr first lists which folders and files would go and whether they
  land in its Recycle Bin.
- **Wanted, Calendar, History** — with book covers. Wanted has Missing and Cutoff unmet,
  per-book automatic and interactive search, Search all, and **☑ Select** to search for some
  books or stop monitoring the ones not worth looking for; each book shows its metadata source,
  so the copies of a book listed twice are told apart. History filters by Grabbed,
  Imported, Failed and Files changed, loads more on request, and shows why an import failed.
- **Queue** — like Chaptarr's own queue, it also lists downloads the app didn't grab (unknown
  author). Problems come first, in a summary that filters the list: a folder the app can't
  reach, not grabbed by the app, matched another book, no book files, waiting for a manual
  import, failed. Each download offers what the app offers: **Fix import** (manual import with
  the files grouped by book; move files to another author or book, the app re-checks them, then
  Import), Retry import, Grab now for a delayed release, Remove (optionally blocklisting) and
  Blocklist & search. Removing many at once only ignores them unless you also remove them from
  the download client, and a download inside the library folder warns before anything is
  deleted. On Chaptarr, **Ignored** lists the downloads removed from the queue but left in the
  download client; Stop ignoring puts the ones still there back in the queue. A download being
  converted to M4B shows the conversion's progress, with Cancel conversion.
- **Author tools** — Rename… and Write tags… preview every change before anything is written;
  books whose chapter titles would all become the book title start unticked. Books listed twice
  (from more than one metadata source) with more than one copy monitored get a banner, and
  Stop monitoring the extra copy keeps the book from downloading twice.
- **Unmapped files** — the Library says how many files the app couldn't link to a book. Review
  lists them by folder with Import… (manual import), Delete… and, on Chaptarr, Retry matching.
- **System** — maintenance commands (RSS sync, check downloads, refresh all authors, rescan
  folders, search missing, check health, back up), health checks with Show downloads for folder
  problems, disk space, scheduled tasks with Run now, version details, the blocklist, Books
  listed twice for the whole library, and the Setup doctor for admins.
- **Folders** (admins) — root folders with their format, defaults, free space and authors; add
  one with a folder browser, edit or remove it. **Download folders** runs every folder a
  download client saves to through Chaptarr's own mapping test and says whether Chaptarr can
  reach it. When it can't, it suggests a remote path mapping, tried with the same test first.
  Remote path mappings can be added, edited, tested and removed. Legacy Readarr has no mapping
  test, so it gets the lists without the check.
- **Logs** (admins) — the app's log files (the newest 3 unless you pick more), with warnings
  and errors grouped by message. Paths, numbers and titles are taken out, so the same problem
  with different books is one line with a count, when it was first and last seen, and the
  latest examples. Common problems say what they mean and link to Folders or Unmapped files.
- A search that covers more than 10 books asks first, since indexers limit daily searches.
- **Overview** — Chaptarr's health checks, stuck imports, failed downloads and one line for the
  downloads it can't tie to a book join the Action Inbox, and its grabs and imports join the
  activity feed, as Sonarr's and Radarr's do.

Pictures come from the app's metadata sources (remoteUrl), so they also load in the iOS app.

### Environment variable overrides

Any secret can be supplied via environment variables instead of `config.json` (handy for
Docker/secrets). See `.env.example`. Pattern:

```
SONARR_BASE_URL, SONARR_API_KEY, SONARR_CF_CLIENT_ID, SONARR_CF_CLIENT_SECRET
RADARR_...   LIDARR_...   BINDERY_...  READARR_...   OVERSEERR_...   SABNZBD_...
TAUTULLI_... BAZARR_...   PROWLARR_...  QBITTORRENT_... TRANSMISSION_...
DELUGE_...    NZBGET_...   FLOOD_...    JELLYFIN_... EMBY_...
AUDIOBOOKSHELF_... AUTOBRR_... MAINTAINERR_... TDARR_... INDEXER_...
```

`TELEGRAM_API_BASE` points the chat-request bot at a self-hosted Telegram Bot API server
(default `https://api.telegram.org`).

`TMDB_API_KEY` gives Discover a TMDB key (API key or read access token) when none is saved in
Settings → Services → Discover.

`OIDC_ENABLED`, `OIDC_NAME`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and
`OIDC_REDIRECT_URI` set up Sign in with OIDC instead of `auth.oidc` in `config.json`.

Env values **override** the matching value in `config.json`.

---

## Cloudflare Access setup

To let this app authenticate through Cloudflare Access, create a **service token** and
allow it on the relevant Access applications.

1. **Create a service token**
   Cloudflare Zero Trust dashboard → **Access → Service Auth → Service Tokens → Create**.
   Copy the **Client ID** (ends in `.access`) and **Client Secret** (shown once).

2. **Allow the token on each app**
   For each Access application protecting a service (Sonarr, Radarr, Overseerr, … ):
   **Access → Applications → (your app) → Policies →** add/edit a policy with
   **Action: Service Auth** and an **Include** rule of
   **Service Token → (your token)**.

   > Use a **Service Auth** policy (not Allow) so the token bypasses the interactive login.

3. **Put the token in your config**
   Use the same Client ID / Secret in each service's `cloudflareAccess` block (or the
   `*_CF_CLIENT_ID` / `*_CF_CLIENT_SECRET` env vars). You can reuse one token across all
   services if that token is allowed on each app.

The proxy sends these as `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers on
every upstream request — exactly what Cloudflare Access expects for service tokens.

If Cloudflare Access protects Arr Command Center itself, add **Bypass** rules for the paths that
are called without a browser sign-in: `/api/hooks/` (Instant updates from your apps),
`/api/calendar/feed/` (calendar apps) and, if you use it, `/api/bot/discord/interactions`. Each of
those checks its own secret.

---

## Docker

Run it right next to your arr stack.

**docker compose (recommended):**

```bash
cp config.example.json config.json   # edit with your values
docker compose up -d --build
```

`docker-compose.yml` bind-mounts your `config.json` read-only. Services you add, change or
remove in Settings (or with the setup wizard) are then saved in `data/services.json`, which is
applied over `config.json` when the server starts. Settings marks those services **Saved in data
folder**, and the server log lists the `config.json` services it changes. To go back to the
`config.json` version of a service, delete its entry from `data/services.json` (or the whole
file) and restart. Prefer env vars? Drop the volume and use `env_file: .env` instead (see the
commented lines); environment variables still win over both files.

### System Monitor disks in Docker

Containers cannot see host disks unless each disk is explicitly bind-mounted. On Docker
Desktop for macOS, mount each volume separately—do **not** mount `/Volumes` as one parent,
because Docker then reports the startup disk's capacity for every child volume.

For Compose, uncomment/add one bind per disk plus `SYSTEM_DISKS`:

```yaml
services:
  arr-command-center:
    volumes:
      - ./config.json:/app/config.json:ro
      - ./data:/app/data
      - /Volumes/New-14:/Volumes/New-14:ro
      - /Volumes/12-1:/Volumes/12-1:ro
    environment:
      - PORT=7373
      - HOST=0.0.0.0
      - SYSTEM_DISKS=/Volumes/New-14,/Volumes/12-1
```

Then recreate the container with `docker compose up -d --build --force-recreate`.
The mounts are read-only; the dashboard only calls filesystem-stat APIs and does not read
media contents. `SYSTEM_DISKS` may be omitted to auto-discover eligible directory mounts,
but setting it is recommended so only the intended disks appear.

For plain Docker, use the equivalent individual mounts:

```bash
docker run -d --name arr-command-center \
  -p 7373:7373 \
  -v "$PWD/config.json:/app/config.json:ro" \
  -v "$PWD/data:/app/data" \
  -v "/Volumes/New-14:/Volumes/New-14:ro" \
  -e SYSTEM_DISKS=/Volumes/New-14 \
  arr-command-center
```

**Prebuilt image (no build needed):** every release is published to GitHub Container
Registry for `linux/amd64` and `linux/arm64`:

```bash
mkdir -p data
docker run -d --name arr-command-center \
  -p 7373:7373 \
  -v "$PWD/config.json:/app/config.json:ro" \
  -v "$PWD/data:/app/data" \
  --log-opt max-size=10m --log-opt max-file=3 \
  ghcr.io/camx-1/arr-command-center:latest
```

Tags: `latest` (newest release), `1.2.1` / `1.2` / `1` (pin a release line), `edge`
(current `main`), and `sha-<commit>`. Update with `docker pull` + recreate the container.

**Plain docker:**

```bash
docker build -t arr-command-center .
mkdir -p data
docker run -d --name arr-command-center \
  -p 7373:7373 \
  -v "$PWD/config.json:/app/config.json:ro" \
  -v "$PWD/data:/app/data" \
  --log-opt max-size=10m --log-opt max-file=3 \
  arr-command-center
```

Always mount `data/`: it holds everything the app saves (services saved from Settings, users
and two-factor, custom links, push subscriptions, notification channels, automation state, disk
history, login log, Plex token, and the copies made before restoring a backup) and the Plex
sign-in secret. Without it, that data is lost and everyone is signed out on each rebuild.
Behind HTTPS (e.g. Cloudflare Tunnel), also pass `-e SECURE_COOKIES=true`.

If your arr services are also in Docker, put this container on the **same Docker network**
and you can use internal hostnames as `baseUrl` (e.g. `http://sonarr:8989`). Note that
internal traffic typically bypasses Cloudflare Access — in that case just omit the
`cloudflareAccess` block for those services.

---

## Features

**Newer integrations** (server mode only; not available in the iOS local-only mode yet)
- **Portainer** — environments and containers grouped by stack, with health. Admins can
  start, stop and restart a container (with a confirmation); the proxy refuses every other
  write (create, delete, exec, stacks, settings). Container inspect/logs are admin-only
  because they can contain secrets. Auth: a Portainer access token.
- **TrueNAS** (25.04+) — pools with health, space and scrubs; disks with temperatures;
  apps with update status; alerts. Read-only, over TrueNAS's JSON-RPC WebSocket API (its
  REST API is removed in TrueNAS 26). Needs an `https://` URL because TrueNAS revokes API
  keys sent over plain http; for a self-signed certificate start the server with
  `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`.
- **Unraid** (7.2+ API) — array state, capacity, parity check, every disk with status,
  errors and temperature (standby when spun down), Docker containers and VMs. Read-only:
  only GraphQL queries are forwarded. Auth: an API key (the Viewer role is enough).
- **Glances** (API v4) — CPU, memory, load, disks, temperatures from the `sensors` plugin,
  and containers. Optional Basic auth if Glances runs with `--password`.
- **Pi-hole v6** — queries, blocked %, top domains and clients; admins can pause blocking.
  ACC signs in with the web or app password and reuses one session (Pi-hole limits them).
- **AdGuard Home** — the same stats and a protection pause, using your login.
- **Syncthing** — folder sync state, what's left to sync, devices, and a rescan button.
- **Navidrome** — songs, album artists (credited-only people aren't counted), now playing,
  recently added, and a library scan. Uses salted Subsonic tokens, never the raw password.
- **Pulsarr** — approval queue (admins approve or reject) and recent watchlist requests.
- **Whisparr v2** — uses the Sonarr screens, since it speaks the Sonarr v3 API.
- **Unpackerr** (v1+, the version with the web UI on port 5656) — the extract queue and
  history, with a plain reason for each stuck item (wrong password, missing archive part,
  damaged archive, disk full, permissions, extracted but not imported) and what to do.
  Users can retry a failed extract; forgetting an item needs delete rights. Auth: an API key
  from Settings → Web server (queue and history read, plus queue write to retry).
- **Speedtest Tracker** (v1 API) — latest down/up/ping, averages and a chart of past tests,
  with a line for what your download clients are pulling right now. Users can start a test.
  Auth: an API token from Admin → API tokens ("Read results", plus "Run speedtest").

**Back up Arr Command Center** (Settings → System, admins) — one file with your services and
their API keys, users and roles and the services each role sees, two-factor and passkeys,
notification channels, push devices and categories, the weekly digest, the chat bot, incoming
webhook addresses, automation, Discover's TMDB key, links, everyone's saved settings, and the
history behind the disk forecast, the activity log, the login log and Settings changed. The file is encrypted with a passphrase you
choose (at least 10 characters). Nobody can open it without the passphrase, and a lost passphrase
can't be recovered. Not in the file: `config.json`'s sign-in settings, port and disks, and who's
signed in. **Restore** opens a backup and shows, part by part, what's in it and what's here now;
tick the parts to put back. Services in the backup are added or replaced, and services that
aren't in it stay. History is joined with what's here. Each other part replaces what's here.
Before anything changes, what will be replaced is saved as another backup with the same
passphrase in `data/backups/` (the last five are kept and can be downloaded from the same
section). It won't restore a user list in which you're no longer an admin, and it warns when it
would turn your two-factor on or off. Restored services go to `config.json`, or to
`data/services.json` when `config.json` is read-only. This is separate from **Backups** (the
apps' own backups) and from the iPhone app's local-mode backup.

**Settings that follow you** (Settings → You → Settings on every device) — your theme, colour
and density, pinned, ordered and hidden services, Home workspaces, and list or hexagon views
are saved to your account on the server, so every browser you sign in on looks the same. A
browser that hasn't synced before takes the account's settings, and a message says which ones.
After that, a change on one browser reaches the others when they next open or you come back to
the tab, and different settings changed on two browsers at the same time are both kept. Turn it off on a device to let
that device keep its own settings. Saved per Plex user, or as one shared profile with Basic
auth; with no sign-in it's off. Only those settings are saved, never service addresses or keys.

**Year in review** (Home in December and January; Settings → You; Tautulli → Year in review) —
a year of watching from Tautulli: hours watched, plays, top five shows and films, the busiest
night, the longest binge and streak, what you rewatched and what you watched on, and how it
compares with last year (up to the same day while the year is still going). It comes with a
picture to save or share, with the top show's and top film's posters: a hexagon (a 1232 × 1410
PNG with see-through corners), a box (1080 × 1350, easier to read on a phone) or, with the
**Picture / Story** switch, a story (1080 × 1920, the size of a phone story). Hex is the default
on desktop and Box on phones; the **Hex / Box** switch changes it on that device only. Tap the
picture to see it full screen: pinch, double-tap, scroll or press + and − to zoom, drag to move
around, and swipe down or press Escape to close. On phones the hours, top shows and films are
also written out under the picture. **Month by month** shows a tower of hexagons for each month,
with the busiest month lit up; tap a month for its hours and its three most watched titles.

**Play the year** shows the year as a slideshow, one card at a time: tap the right side to go on
and the left to go back, hold to pause and swipe down to close (or use the arrow keys and space).
With reduced motion turned on, it waits for you instead of moving on by itself. The last card
has the picture, with Save and Share.

Everyone sees their own year, matched to Tautulli by Plex username, email or friendly name;
admins can pick anyone, or everyone together. Plays shorter than a minute don't count, times are
in your browser's time zone, and plays after midnight count for the evening before, until 5 am.
Earlier years are there too, and before December the year so far. On Home, **Play** starts the
slideshow, **Open** shows the year and **Hide** removes the card for that year.

In December there's a push notification, "Your 2026 in review is ready", once a year after
10 am (server time), for anyone who watched at least an hour; tapping it plays the year. With
Sign in with Plex, each person's own devices get it; with a shared sign-in, every device gets it
if anyone watched an hour. Turn it off with the push category "Year in review is ready
(December)". It isn't sent to notification channels, because it's addressed to one person.

**Disk-full forecast** (Home; System tab) — the server notes each disk's free space once a day
(through Sonarr, Radarr, Whisparr, Lidarr and Readarr) and works out when it will fill from the
last 30 days; for the first week it uses the library growth from Insights instead. Home shows a
card when a disk is expected to fill within 30 days, and the System tab shows the forecast under
each disk, with a chart. You get a notification (category "Problems") when a disk is expected to
fill within 30 days, and again within 7 days or when it's nearly full. **Hide for a week** hides
the card.

**Free up space** (the disk card on Home, or the System tab) — ranks the movies and shows on a
disk by the space they'd free and how much they're watched (Tautulli's history): never watched in
the 90 days or more since they were added, last watched over a year ago, or just large (20 GB or
more). Titles added in the last 30 days or watched in the last 90 aren't suggested. Titles
Maintainerr excludes or that are tagged `keep` in Sonarr/Radarr are listed as kept, and titles
Maintainerr is about to delete are marked. Set how much space you want and it ticks enough titles
to get there. Admins can delete the ticked titles through Sonarr/Radarr, with an import exclusion
and the Seerr request cleared. The files go to the app's Recycle Bin if it has one; you're asked
twice, and must tick a box first when an app has no Recycle Bin. CSV export.

**Missing from Plex** (Plex → Missing from Plex) — movies and episodes Sonarr and Radarr have
imported that Plex doesn't show, and folders no Plex library includes. Titles are matched by
folder (or folder name, when Plex sees the disks under other paths), then by TMDB/TVDB id. **Scan
this folder** asks Plex to scan just that folder, and **Scan them all** does every one. Users and
admins.

**Plex server and sharing** (Plex → Server, Plex → Friends & sharing) — the server's version and
each library with its item count and last scan, with **Scan** and **Refresh details** (users and
admins) and **Empty trash** (admins; asks twice). Friends & sharing (admins) lists who you share
with and which libraries: change their libraries, invite someone by Plex username or email (with
or without downloads), or stop sharing (asks twice). Sharing goes through plex.tv and needs the
Plex token of the server's owner.

**Setup doctor** (Settings → Services, and each app's System tab; admins) — reads your apps'
settings and points out the mistakes that usually stop imports or hard links, each with a plain
fix and a link: root folders the app can't reach, no download client, Completed Download
Handling off, hard links off with a torrent client, a download category that's empty, shared by
two apps or watched by none, download folders the app can't see (and the remote path mapping
that would fix it), torrents downloading to another disk than the library, Prowlarr not syncing
to an app, and the apps' own health warnings explained. It only reads. **Ignore** hides a finding
in this browser.

**Compatibility check** (Settings → Services, admins) — asks each app its version and what it
supports (it only reads), then lists which Arr Command Center tools will work with your setup and
what the rest need: for example Radarr 4.2 or newer for Collections, SABnzbd 4.3 or newer for
Instant updates, the Playback Reporting plugin for Jellyfin transcodes, or Plex's newer agents
for Wrong matches.

**More notification channels** — besides ntfy, Gotify, Discord, Telegram and webhooks: **email**
(any SMTP server, with TLS or STARTTLS; for Gmail or iCloud use an app password), **Pushover**,
**Slack** (an incoming webhook), **Matrix** (a room and an access token) and **Apprise** (an
Apprise API server, with a config key or Apprise URLs). **Test** shows the service's own error,
with your secrets removed.

**Send search results to an app** (Newznab indexer search, Prowlarr → Search) — besides **+ Send
to SAB** (indexer search) or **Grab** (Prowlarr, with its own download client), each result has
a button for each app that takes its category: TV → Sonarr/Whisparr, movies → Radarr, music →
Lidarr, books and audiobooks → Readarr/Bindery. Usenet and torrent results both work, including
magnet links. The app checks the release against its quality profile and, if it wants it, grabs
it with its own download client, so it's tracked and imported like the app's own grabs; Prowlarr
results show the indexer as "<name> (Prowlarr)" there. If it doesn't want it, you see the app's
reason. Users and admins. The buttons send through the server (see Security notes).

**Tidy up** (Sonarr, Radarr → System; the Tidy up button on Lidarr and Readarr) — finds ended
shows, artists and authors that are complete but still monitored, films still missing two years
after release, unmonitored entries with no files, and entries whose
quality profile or root folder is gone. Each group has a bulk fix for the ones you tick: unmonitor,
set a quality profile, remove the entries (their files are kept), or open Fix paths.

**Complete your collections** (Radarr → System → Collections) — collections (trilogies,
franchises) you've started but not finished, closest to complete first, from Radarr's own
collection list (Radarr v4.2+, no TMDB key needed). Add one film or all the missing ones, with a
quality profile, root folder and search-on-add choice that's remembered. Films you've excluded
in Radarr aren't suggested, and unreleased ones only when you ask.

**Missing subtitles** (Bazarr → Wanted) — how many episodes and films are missing each language,
episodes grouped by show, and a search for the shows and films you tick, in every language or
just one. That search sends one request per episode and language, one at a time (Bazarr searches
its providers before it answers); click the button again to stop. **Search all wanted** starts
Bazarr's own search instead.

**Titles that always transcode** (Tautulli → Transcodes) — titles played at least twice in the
last 7, 30 or 90 days where 60% or more of the plays transcoded, with the reason from Tautulli's
stream data (subtitles burned into the picture, a video codec the player can't play, a bitrate
over the player's limit, audio conversion, or only the container changing) and what to do about
it. **Tag for replacement** adds a `transcodes` tag to the title in Sonarr or Radarr. Jellyfin
and Emby have the same tab, from the Playback Reporting plugin's play log (which records the
video and audio conversion, so its reasons are less detailed).

**Seeding clean-up** (qBittorrent → Seeding clean-up) — finished torrents that have reached a
ratio and/or a seeding time (either or both; 0 ignores a limit), optionally only in some
categories or on some trackers. Torrents tagged `keep` are never touched. You see the list
first, then Remove (asks twice; admins). Deleting the files as well is off by default: Sonarr and
Radarr normally hard-link or copy downloads, but check yours don't move them before you turn it
on. The rules are saved per qBittorrent instance in this browser.

**Wrong Plex matches** (Plex → Wrong matches) — Plex movies and shows whose TMDB/TVDB id differs
from the Sonarr/Radarr entry in the same folder. Folders are matched by full path, or by folder
name when Plex and the apps see the disks under different mount points. **Fix match** (admins)
lists Plex's own match candidates, marks the one that agrees with Sonarr/Radarr, applies it and
refreshes the title's details. Needs a Plex service (`"type": "plex"`) with the server's address.
Jellyfin and Emby have the same check (→ Wrong matches), where **Identify** (admins) uses their
own search.

**Instant updates** (Settings → Services → Instant updates, admins) — Sonarr, Radarr, Lidarr,
Readarr, Whisparr, Prowlarr, Seerr and Tautulli can call a secret webhook address when something
happens, so open pages update and notifications go out at once instead of on the next check (up
to a minute), and the libraries kept in memory (below) take the change straight away. Until a
library app has called its address, admins see a card on the Overview with **Connect all**, which
does **Add to …** for each of them (**Not now** hides it for those apps on that device).
**Add to …** creates the webhook in an *arr app (its Settings → Connect) with every
event it supports switched on. Seerr and Tautulli get short instructions, including the JSON body
Tautulli needs. **New address** replaces the secret. Each app's row shows the last event received.
SABnzbd (4.3 or newer) and qBittorrent can call it too, so downloads update the moment they're
added or finish: SABnzbd through its built-in Apprise notifications (the steps give you the
address to paste), qBittorrent through Run external program. **Add to qBittorrent** fills that in
for "torrent finished" and, on qBittorrent 4.6 or newer, "torrent added", but never replaces a
program you already run there. The command needs `curl` (or `wget`) where qBittorrent runs, and
passes no torrent details. The apps must be able to reach this server: if Cloudflare Access or
another login is in front of it, let `/api/hooks/` through, or give the apps the server's local
address.

**Big libraries** — Sonarr and Radarr libraries keep only the rows, table rows or hexagons near
the screen in the page, so there's no "Load more" and long libraries scroll smoothly. With a
10,000-movie demo library, the table view opens in 0.3 s instead of 5 s and scrolling stays at
about 60 frames a second in every view.

**Sync from TRaSH Guides** (Sonarr, Radarr → System → Custom formats, admins) — pick one of
TRaSH's quality profiles; the preview lists each custom format as new, rules differ or up to
date, with the score change on the quality profile you choose (or formats only). Untick
anything you don't want, then Apply. Formats are matched by name. The guide data comes from
the public TRaSH-Guides GitHub repository and is cached for a day.

**Compare with…** (System tab, when you have two instances of the same app) — differences in
custom formats, quality profiles (settings, qualities, cutoff and scores), file naming, media
management, delay and release profiles between, say, Radarr and Radarr 4K.

**Check files** (System tab) — uses the media info Sonarr/Radarr already store to flag files
with no media info, no audio or video, a runtime far shorter than expected, a size far below
the quality's minimum, a 2160p label on an HD picture, or an old codec like XviD. Search again,
or Replace (deletes the file through the app, to its Recycle Bin if set, and searches; asks
first). CSV export.

It also checks **audio and subtitle languages** against the language you watch in (English unless
you pick another, or turn it off), from the language tags inside each file: no audio in your
language in a title whose original language is yours is a problem (an Italian-only copy of an
English film); your language not being the first audio track is a check (iTA-ENG releases start in
Italian in many players); a foreign-language title with neither audio nor subtitles in your language
is a note. A Japanese anime with English subtitles, or an English dub after the Japanese track, is
fine. Files without language tags aren't flagged (they're counted). "Not a problem" stops flagging a
file's languages, and when another copy of the title is on disk (a folder the app doesn't manage, or
another file for the episode in the show's folder) it's shown with a link to Find duplicates.

**Insights** (System tab) — storage by quality, resolution and video codec, the largest titles,
a rough HEVC saving estimate (assumes re-encoded H.264 ends up half the size) and growth over
time from a size snapshot the server saves once a day per instance.

**Never watched** (Seerr tab) — requests that have been available for 30–365 days but the
person who asked hasn't played, using Tautulli history matched by Plex rating key. Shows who
asked and who else watched. Unmonitor (users) or Delete with files (admins, asks first; also
clears the request in Seerr).

**Release and delay profiles** (System tab) — view everyone; admins add, edit and delete.
The default delay profile can't be deleted.

**Sonarr 5** (beta; tested with 5.0.0.2941 and an upgraded copy of a 4.0.20 library) — everything
works as with Sonarr 4, with these differences:
- Release profiles are read and saved through Sonarr's v5 API, so a profile can use several
  indexers. Sonarr 5's own options (excluded tags, rejecting unaired releases, season packs
  before every episode airs) are listed and kept when you save. Sonarr 5's older v3 API, which
  the rest of the app uses, stores "All indexers" as indexer 0, which matches no indexer, so a
  profile saved that way stops applying. Arr Command Center 1.12.0 and older saved it that way.
  Such profiles are marked "applies to no indexer"; saving one here repairs it.
- Sonarr 5 keeps size limits on each quality profile instead of the quality definitions, so
  **Check files** uses the item's quality profile.
- Interactive search always asks for a season (Specials for a series that only has those),
  because Sonarr 5 refuses a search for a whole series.
- Sonarr 5 only accepts tag names made of letters, numbers and dashes (no spaces), and says so
  when you try another.
- **Compare with…** only compares settings both instances have, so a Sonarr 4 and a Sonarr 5
  instance don't differ on options only Sonarr 5 has.

**Indexer health** (Prowlarr → Health) — searches, failure rate, grabs, grab failures and
response time per indexer for a chosen period, flags paused, failing, slow and never-grabbing
indexers with suggestions. Admins can Test or Disable an indexer.

**Backups** (Settings → Automation, admins) — Back up all runs each Sonarr/Radarr/Lidarr/Readarr/
Whisparr/Prowlarr's own Backup and lists the zips it keeps. **Open in …** takes you to that app's
System → Backup page to download one: the apps only hand backup files to their own web login, not
to the API key, so the zips never pass through Arr Command Center. If the server reaches an app at
an internal address (for example `http://sonarr:8989` in Docker), set the service's optional
**Browser URL** so the link opens the address you use in a browser.

**Hunting** (Settings → Automation, admins) — searches a batch of each instance's Wanted items
(Missing, Cutoff unmet, or both) every few hours, so a large backlog gets searched over time
without flooding the indexers. Each run carries on where the last one stopped and starts over at
the end, so every item gets its turn (it used to search the same first page every time). Items the
app searched in the last day and ones that aren't out yet are skipped. **Both** shares the batch
between the two lists, and a list that can't be read is reported instead of counting as "0
searched". The **Queue Cleaner** in the same section strikes stalled or failed downloads and
removes them after a set number of strikes (with a dry run first).

**Calendar address** (Settings → You → Calendar feed, or **Subscribe…** on the Calendar page) — a
private address to subscribe to in Apple Calendar, Google Calendar or Outlook: episodes at their
air time, and movies, albums and books on their release date, from the last two weeks to three
months ahead, from the apps you can see. Choose TV episodes, Movies, Albums and Books. Each
account has its own address (one shared address with Basic auth); **New address** replaces it and
**Turn off** removes it, and it stops working when the account loses access. Calendar apps can't
sign in, so if Cloudflare Access or another login is in front of the server, let
`/api/calendar/feed/` through. The address only holds what's coming up: titles, dates and short
descriptions (episode names and plot summaries).

**Activity log** (Settings, admins) — every change, delete, request, restart and refused
attempt: who, which role, which service, what, and the result. Filters and CSV. Only a short
description is stored, never request bodies or keys. Keeps the last 1,000.

**Weekly digest** (Settings, admins; off by default) — a list of what Sonarr and Radarr
imported in the last 7/14/30 days, sent on a chosen day and hour to your notification channels
and push (category "Weekly digest"). Discord and ntfy get a poster. Empty weeks are skipped;
Send now sends one straight away.

**Chat requests** (Settings, admins) — `/search`, `/request` and `/status` from Telegram or
Discord, going through Seerr. Nobody can use it until you allow their chat: an unknown chat is
told its id and appears under "Waiting to be allowed". Allowed chats get a role (guest can
search only; user and admin can request) and optionally a Seerr user to request as.
- Telegram: create a bot with @BotFather and paste its token. The server asks Telegram for new
  messages, so it doesn't need to be reachable from the internet. Only one program can read a
  bot's messages, so use a bot dedicated to this.
- Discord: Discord sends slash commands to this server, so it must be reachable over https
  (reverse proxy or Cloudflare Tunnel). Set the app's Interactions Endpoint URL to
  `https://<your host>/api/bot/discord/interactions`, enter the application ID and public key,
  and press Register slash commands (needs the bot token). Every call is checked against
  Discord's signature. If you use Cloudflare Access, exclude that one path from it.

**Fix paths** (Sonarr, Radarr, Lidarr → System tab, or from a "missing root folder" health
warning) — after moving drives or hosts, checks every item's folder through the app's own
filesystem view (so Docker and network paths are what *it* sees), searches the disks and root
folders it reports for the missing ones, and proposes a new path for each. It matches exact
names, the same words with different punctuation, and release-named folders that start with the
title and year, and settles ties by the drive neighbouring items moved to and by which folder has
video files. Weak matches and ties are left unticked. You can pick another folder, browse (works
with the keyboard), or map a whole moved folder ("old → new", with suggestions). Applying
re-points only the ticked items, **without moving files**, adds the new root folders, can remove
dead ones, and rescans just those items. The last five fixes can each be undone, and the plan can
be exported as CSV. Admins only.

**Add existing folders** (Sonarr, Radarr → System tab) — the folders in your root folders that
the app doesn't manage yet (its own unmapped-folder list), matched to a show or movie by name and
year with the app's own lookup, then added **at their own path**, as Sonarr's and Radarr's Library
Import do. Nothing is moved, renamed or searched for, and monitoring defaults to off (Sonarr: nothing,
episodes on disk, or all; Radarr: no or yes). Quality profile, series type, season folders and minimum
availability default to what the titles already in that root folder use. Each folder shows how sure the
match is (same name and year, same name, or "check"); among several titles with the name, one already
in the app or a far better-known one is taken, otherwise you choose from the list or search another
name. Only sure matches are ticked, one folder per title. Folders whose title is already in the app
are listed apart (they're other copies; see Find duplicates), and downloads of single episodes or
seasons, failed downloads, movie packs, empty folders and folders you hide aren't offered (with the
reason). After adding, it waits for the app to read the folders: Radarr can't name a file with no
year in the folder or file name ("Juno/Juno.mkv"), so those are linked with Radarr's Manual Import
where they are (quality from the name, or from the file type as Radarr does), and files the app still
can't read (episodes without numbers, a sequel in the same folder) are listed for Manual Import. Adding
asks twice; linking files needs delete rights, as other Manual Imports do. CSV export.

**Duplicate finder** (Sonarr, Radarr → System tab) — groups entries by shared TMDB/TVDB/IMDb id
("same title") or, when ids are missing, by title and year ("possible"; never preselected). Two
films with the same name and year but different ids aren't flagged. Each group suggests a copy to
keep and says why (folder on disk, files/episodes, quality, size, monitored); extras in sure
groups are preselected. Deleting never removes the files of a folder a kept copy also uses.
"Not a duplicate" hides a group until a new copy joins it. It also lists folders in a root folder
that the app doesn't manage but that are named like a title you have (with their video-file count,
and whether Plex shows them as duplicates), and the same title in another instance (marked "probably
on purpose" for 4K/anime/kids instances). Export to CSV.

In Sonarr the finder is grouped by show. Each show opens to where its copies are (entries in
Sonarr, folders Sonarr doesn't manage) and its seasons with duplicate episodes; each season opens
to every episode that's on disk more than once, with each file's quality, size and path, which
file Sonarr uses, the best copy, and whether Plex sees it. Files are found by listing each show's
folder once, plus Plex's duplicate episodes when Plex is connected; extras, samples and Plex's
optimized versions don't count, as in Sonarr's own scan. A file Sonarr doesn't track has its
quality read from its name (marked *). When a season has better copies Sonarr could use, **Use
the better copies…** imports them for that season through Sonarr's Manual Import (see below). Sonarr
can only delete files it tracks, so other copies are deleted on disk or in Plex. The CSV includes
every copy of every duplicate episode. Plex → Duplicates now lists TV episodes too, by show,
season and episode.

**Keep this copy instead** — when an unmanaged copy is better, Radarr (whole movie) or Sonarr
(chosen episodes) imports it through its own Manual Import, after checking each file the way its
own Manual Import does (its reasons, like "Not an upgrade", are shown, and only clean upgrades are
preselected). A file from another folder is moved into the item's folder and renamed, and Radarr
or Sonarr removes the old file, to its **Recycle Bin** if one is set (you're warned, and must
confirm, if not). A better copy already in the show's own folder is imported where it is; the
episode's old file is then deleted through Sonarr (same Recycle Bin rules) unless another episode
still uses it, and the new file is renamed if Rename Episodes is on. Arr Command Center never
needs write access to your drives.

**Untracked files** (Sonarr, Radarr → System tab) — two tabs. **In show folders** (Radarr: **In
movie folders**) lists videos inside a show's or movie's own folder that the app doesn't track. It
lists each folder (a show whose video count already matches Sonarr's file count is skipped), and
flags a "Rescan Series Folder after Refresh" (Radarr: Movie Folder) setting other than Always, with
a fix for admins. **Rescan** has the app rescan those folders, so it records the files it can read
where they are; nothing is moved, renamed or downloaded. Each file still left gets the app's own
reason: can be added, another copy, better than the file in use, not recognised (no episode number,
or a name that doesn't match), or won't import. Copies are left to Find duplicates, which the tab
links to. Files that can be added are imported in place with Sonarr's Manual Import, or linked to
the movie in Radarr (Radarr can't name a file with no year). Blu-ray and DVD folder structures are
counted, not imported. Adding asks twice and needs delete rights, as other Manual Imports do. CSV
export.

**Leftover downloads** lists downloads left in a root folder next to the shows or movies: release
folders, episode and season downloads, failed downloads and loose videos, from the app's own list of
folders it doesn't manage. Each one goes through the app's Manual Import, the same check it runs on
a finished download, and is sorted as missing from the library, better than the copy in use,
redundant (the app already has the same or a better file), not in the library, episode not
recognised, or won't import (with the app's reason). Missing ones are preselected. Importing moves
each file into its show's or movie's folder and renames it, as with a download; a better copy
replaces the old file, which goes to the Recycle Bin (you must confirm if none is set). **Redundant
downloads are only listed and exported, with a button to copy their paths: nothing here deletes
files.** Download folders with no videos left (usually the .nfo and .nzb after an import, or a
second copy SABnzbd saved as ".1") are listed too. The app reads each file's media info, so a couple
of thousand downloads take a while; the check shows the time left, and you can stop and carry on.
Importing needs delete rights. CSV export.

**Repeat downloads** (Sonarr, Radarr → System tab) — what was downloaded more than once in the last
30, 90 or 180 days, from the app's own history, and why: after a failed download, after one you
ignored, an upgrade, before the first one was imported, or again after it was imported. Repeats of
the very same release are marked, and downloads that were never imported are listed. Above that are
the settings behind repeats: downloads saved inside a library folder and other download problems
from the app's health check, Completed Download Handling off, Remove Completed or Remove Failed off
for a Usenet client, and, when SABnzbd is added in Settings → Services, its duplicate detection
(identical downloads not stopped, or smart duplicate detection blocking upgrades). Admins get a
two-click fix where one setting solves it: Completed Download Handling, Remove Completed, Remove
Failed, and SABnzbd's two duplicate settings (Fail job, and smart detection off). Only that setting
changes; a download client's other fields stay as they are. The download folder has to be moved by
hand, and the finding says how. Reading the download settings needs an admin. CSV export.

**Problem notifications** — besides downloads and requests, the poller reports unhealthy Portainer
containers, unreachable Docker environments, degraded TrueNAS pools, Unraid disk problems or a
stopped array, Syncthing folder errors, ad blocking left off in Pi-hole/AdGuard, failed Unpackerr
extractions, a failed or below-benchmark speedtest, and Pulsarr requests awaiting approval (category "Problems", on by default). Each problem notifies once.

**Live updates** — Sonarr/Radarr/Lidarr/Readarr/Whisparr queues, SABnzbd, qBittorrent,
Transmission, Deluge, Flood, NZBGet, Tautulli and Jellyfin/Emby now-playing, and Seerr's request
list, update over Server-Sent Events (`/api/live/<service>`), and Home uses one combined stream
(`/api/live?services=…`) for its tiles and activity feed. The server polls once for every
viewer and only signals visible changes; with Instant updates set up, a webhook from the app
signals the change straight away. The iOS local-only mode keeps polling.

**Libraries in memory** — the server keeps every series, movie, artist and author from Sonarr,
Radarr, Whisparr, Lidarr and Readarr (Chaptarr) in memory, read once when it starts. Pages get a
library at once instead of waiting for the app to build it, and the Overview's counts come from
the same copy. The Sonarr and Radarr screens get a shorter list with what they show of each
title (`/api/library/<service>/grid`, about a tenth of the size); details, file info, seasons,
search and edit read that title in full from the app first. Each device keeps its own copy and
only asks whether it changed; when it hasn't,
the answer is a few hundred bytes instead of the list (`ETag` / `304 Not Modified`). The copy
stays current from Instant updates (an import, rename, add or delete reads just that item again)
and from changes made in Arr Command Center. Edits made in an app's own pages send no webhook,
so while Arr Command Center is in use each library is read again every 30 minutes, or every 5
minutes for an app without Instant updates. After an hour with nobody using it, the next visit
starts a fresh read. The copy takes about as much memory as the lists (about 4 KB per Radarr
movie), and reading them raises the server's memory use further: about 60 MB in all for 1,500
movies and 260 series.

**Fast start** — a cold start downloads the Overview's code, about 30% of the app; the other
screens load in the background, only for the apps you have, or when you open them. Background
refreshes (status, notifications, the Overview, libraries) pause while the page is hidden and
catch up once when you come back.

**Quality profiles and custom formats** — admins can edit a profile's name, upgrades,
allowed qualities, cutoff and format scores, and a custom format's name, rename flag and
each condition's value, negate and required (System tab). Reordering qualities and adding
or removing conditions still happen in Sonarr/Radarr.

**Discover** (the compass in the sidebar; server mode) — what's trending this week, popular,
coming soon and top rated, for everything or just movies or series, and browsing by genre,
studio, TV network or keyword (search for any studio or keyword). Each list shows 24 titles as a
honeycomb like the Overview's, and **More** shows the next 24; **Hex**, **List** and **Table**
switch the view for every list (the table sorts by any column and starts in the list's own
order), and the choice is kept. Year, original language and rating filters apply to every list,
and the address keeps them, so a filtered list can be bookmarked. Every title is marked **In
library**, **Partly there** or **Requested**, from every Sonarr and Radarr the person can see
and from Seerr's requests; the mark's tooltip says where (for example "In Radarr (4K)" or
"Waiting for approval in Seerr").
A title's page adds cast (each person opens their own page of films and series, marked the same
way), the collection it belongs to and "More like this". A collection page shows how many of its
films you have and **Request the rest** requests every missing one in Seerr, or adds them to
Radarr with the quality profile and root folder you pick when there's no Seerr. Single titles
are requested through Seerr's own dialogs (seasons, folder, profile), or added to Sonarr or
Radarr. Titles come from TMDB directly when there's a TMDB key (Settings → Services →
Discover, or `TMDB_API_KEY`; the API key or the read access token both work, and the key stays
on the server), or from Seerr when it's connected. Settings can force one or the other.
Guests can browse; requesting needs the user role.

**Configure your apps' settings** (admins; server mode) — change app settings without opening
each app:
- **Sonarr and Radarr** (System tab → Settings): naming, media management, quality sizes, and
  **anything else** the API offers (General, UI, download clients, indexers, connections, import
  lists, remote path mappings, profiles, tags…) edited as JSON. **Copy a quality profile** to
  another instance creates the custom formats it scores that the other instance doesn't have
  (matched by name), and can replace a profile of the same name. The **Release tester**
  (Maintenance, for everyone) shows how Sonarr or Radarr reads a release name (title,
  episodes, quality, group, languages, which library title it matches), the custom formats it
  matches, and how each quality profile scores it and whether it would be accepted.
- **Prowlarr** (Settings tab): sync profiles, each app's sync level, **Sync now**, and each
  indexer's priority and sync profile.
- **Bazarr** (System → Language profiles → Edit): languages, subtitle types, cutoff and
  must (not) contain words of each profile; add or delete profiles.
- **Download clients** (Settings tab): qBittorrent categories, alternative speed limits and
  their schedule, seeding limits and every other preference as JSON; SABnzbd categories
  (folder, processing, priority); Transmission's alternative speed schedule and seeding limits.
- **Jellyfin and Emby** (Settings tab): each user's permissions and libraries, each library's
  options, scheduled task times, and the server configuration as JSON. **Plex** (Server tab):
  each library's settings and the maintenance window (the hours and the tasks Plex runs).

Every change is reviewed first as the exact list of fields it changes, before → after; nothing
else is sent. Applying reads the setting again and refuses if anything changed since you opened
it, then shows what changed. Changes are kept on the server (Settings → Admin → Settings changed,
or History next to each setting), and **Undo** puts the old values back if those fields still
hold what the change set. Passwords, API keys and tokens show as ‹hidden› in forms, JSON and
reviews, keep their value unless you type a new one, and are never stored in the history (a
change to one can't be undone from there). The app's own API key, which the proxy keeps from
browsers, is never sent back. The history keeps the last 500 changes.

**Roles in the UI** — users and guests don't see buttons they can't use (deletes for users;
any change for guests). The server still enforces every rule.

**Unified dashboard**
- **Overview** — live status of every service, versions, quick stats, and a filterable
  "what's happening now" activity feed.
- **Overview workspaces** — build multiple layouts, attach only the service instances each
  workspace needs, bind service-aware widgets to a specific instance, and drag to reorder,
  resize, or hide widgets (Services, Activity, Seerr, Upcoming, Streams, Status, and Inbox).
- **Organizr-style Quick Links** — add your own custom links to the Overview and manage
  them in Settings.

**Library management (Sonarr / Radarr / Lidarr / Bindery / Chaptarr and legacy Readarr)**
- **Three view modes** — Hexagon, List, and a sortable **Table**, toggled per page and
  remembered.
- **Filter & saved views** — instant title search + status dropdown; save filter/sort/view
  combinations for one-click recall.
- **Deep-linkable URLs** — the active view mode, filter, status, and sort all live in the
  URL hash so any state is bookmarkable and shareable.
- **Add / edit / delete** titles, interactive + automatic search, and a season/episode
  browser with monitor toggles. Chaptarr and Readarr have an author page with every book by
  series, a choice of edition (for audiobooks, the narrator), Add book for a single book, and
  Folders and Logs tabs for admins (see [Chaptarr and other Readarr-compatible apps](#chaptarr-and-other-readarr-compatible-apps)).
- **Wanted** tab — Missing + Cutoff unmet, with per-item search and **Search all**. Bindery's
  API has no cutoff list, so its Wanted shows the missing books (newest first, with how many
  there are); its Search all asks first for more than ten books and hands them to Bindery's
  bulk search, which works through them a few at a time.
- **History** tab (Sonarr, Radarr, Lidarr, Bindery) — All, Grabbed, Imported, Failed or Files changed, kept in
  the address; **Show more** pages back. Open an event for its details: release, quality,
  languages, custom formats and score, indexer, release group, download client, size, age, how it
  was found, the reason a download failed or was ignored, and the paths. **Mark as failed**
  (admins) blocklists a grabbed release and has the app search for another; files already in
  the library stay. Bindery's history shows each event's book, author and detail; it has no
  event details or Mark as failed here.
- **Logs** tab (Sonarr, Radarr, Lidarr, Prowlarr; admins) — the apps' log files with each warning and
  error grouped and counted, as for the book apps, with hints (a folder the app can't see opens
  Setup doctor).
- **System** tab — health checks, disk space, **scheduled tasks** (how often each runs, when
  it last ran and how long it took, when it runs next, and **Run now** for admins), **updates**
  (admins: whether a newer version is out and what changed in each; Docker installs update by
  pulling the image), quality profiles, tags (view/create/delete),
  blocklist (view/remove), and commands. Lidarr's System tab has the maintenance commands,
  health, disk space, version and updates, scheduled tasks and the blocklist. Sonarr and Radarr also get a Settings section
  (naming, media management, quality sizes, copying profiles, any setting as JSON) and the
  Release tester; see Configure under Features.
- **Bulk operations** — multi-select across the library for bulk monitor, search, delete,
  and **bulk tag** add/remove.

**Requests, streaming & downloads**
- **Overseerr / Seerr** — pending & all requests with one-click **approve/decline**,
  issues, recently added, and a **discover** search to create new requests.
- **Plex** — watchlist, shared users, now-playing sessions, wrong matches, missing from Plex,
  library scans and sharing, with a server-side image proxy so posters render (Plex token never
  touches the browser).
- **Jellyfin & Emby** — shared library browser, recently added media, users, live sessions
  with direct-play/transcode state, wrong matches and transcodes; artwork streams through the
  authenticated proxy.
- **Tautulli** — active streams (direct-play/transcode, bandwidth), history, statistics,
  graphs, the titles that keep transcoding, and each person's year in review.
- **SABnzbd** — live queue with **pause/resume**, per-item remove (it asks first, as it also
  deletes the partly downloaded files), **speed-limit** control, and download history. The
  list updates in place as downloads move, so its buttons stay where you aim.
- **qBittorrent** — live torrent list with state, ratio, speeds, and controls, plus a seeding clean-up.
- **Transmission & Deluge** — shared live torrent UI with downloading/completed views,
  global and per-item pause/resume, safe removal, ratio/speed/ETA details, and speed limits.
- **Flood** — the shared torrent UI (downloading/completed, pause/resume all or per item,
  removal with optional data delete, global speed limits). ACC signs in with your Flood
  login and keeps the session cookie server-side.
- **NZBGet** — shared Usenet queue/history UI with pause/resume, group/history removal,
  disk/remaining statistics, and absolute speed limits.
- **Bazarr** — missing subtitles by language and show with batch search, and history.
- **Prowlarr** — indexer overview, indexer health, and search with results sent to an app;
  a System tab (version, updates, scheduled tasks) and, for admins, Logs.
- **Autobrr** — recent releases with push outcome (pushed/rejected/error) and reason,
  announce/push stats, enable/disable filters, and IRC network + channel health.
- **Maintainerr** — "Leaving soon" list of everything scheduled for deletion with days left
  and space freed, a **Keep** action (adds an exclusion), collection activate/deactivate,
  and "Run rules now".
- **Tdarr** — files, transcodes, space saved and error counts, per-node status, live worker
  progress (fps, ETA, size estimate), and the transcode queue/error tables (read-only).
- **Audiobookshelf** — who's listening now (admin key), continue-listening progress,
  recently added per library with covers, and library stats.
- **Newznab indexer** — search a public/private Usenet indexer directly, and send results to
  SABnzbd, Sonarr, Radarr, Lidarr or Readarr.

**Appearance & UX**
- **Light & dark themes** with selectable accent colors and a default library view.
- **Density toggle** — comfortable or compact rows, tables, and feeds.
- **Command palette** — press `/` to jump to any service, page, or action.
- **Scroll-position restore** across Back/Forward navigation.
- **Responsive UI** — desktop, tablet, and mobile; keyboard `r` to refresh.

**Platform**
- **PWA** — installable, with **Web Push** notifications (including iOS 16.4+ via Add to
  Home Screen) for completed downloads (Sonarr, Radarr and Chaptarr; an audiobook's many files
  count once), failures, and requests needing approval.
- **Cloudflare Access** service-token injection on every upstream request (secrets stay
  server-side).
- **Optional auth** — built-in basic auth, or sign-in with your **Plex** account.

---

## Security notes

- `config.json` and `.env` are git-ignored — they hold your secrets. Keep them off version
  control.
- `data/` holds secrets too: two-factor keys, notification channel tokens and push keys
  (`store.json`), the API keys of services saved from Settings (`services.json`, readable only by
  its owner), and the encrypted copies made before a restore (`backups/`). It's git-ignored and
  left out of Docker images. Back it up, but keep it private.
- The dashboard proxies **anything** under `/api/proxy/<service>/…` to your services using
  the stored credentials. Anyone who can reach the dashboard can control your stack, so:
  - bind it to your LAN/VPN, and/or
  - enable the built-in **basic auth** (`auth.enabled`), and/or
  - put the dashboard itself behind Cloudflare Access / Tailscale.
- Secrets are never sent to the browser — the frontend only ever sees `/api/config`, which
  reports *whether* a service is configured, not the values. Responses that echo a key (an
  indexer's download links, for example) have it replaced with `[redacted]`; sending an indexer
  result to an app goes through the server, which puts the key back only for links on the
  indexer's own host.
- Webhook addresses (Instant updates) work without signing in, because the apps can't sign in;
  the secret in each address is what protects it. Treat them like passwords and use **New
  address** if one leaks. Wrong addresses get "not found", and repeated wrong guesses from one
  address are locked out for a while. The qBittorrent command and the SABnzbd Apprise address
  contain the same kind of secret. The qBittorrent command passes no torrent details, so a
  torrent's name can't add to the command.
- With Sign in with Plex, every sign-in is a session stored on the server. Signing out, Sign out
  everywhere else, removing a user or turning on two-factor ends sessions at once.
- With two-factor on, deleting files, changing roles and making or restoring a backup need a
  confirmation from the last 10 minutes, checked by the server (see **Confirm it's you**).
  Passkeys are checked by the server itself; no outside service is involved.
- Sign-in alerts give each browser a random cookie, and the server keeps only a hash of it.
- A backup of Arr Command Center holds every API key, encrypted with your passphrase
  (PBKDF2-SHA256 with 600,000 rounds, then AES-256-GCM). Use a passphrase you don't use anywhere
  else. Making and restoring backups are admin-only.
- Settings that follow you saves only look-and-layout settings from a fixed list, never service
  addresses or keys.
- Posters in the year in review come from Tautulli through the server, behind sign-in. The server
  signs each poster link it hands out, only for titles in a year it's showing you; any other
  link gets "not found". Only images are passed on, with a Content-Security-Policy that blocks
  scripts.
- Email channels check the mail server's certificate, and only send a password over an encrypted
  connection (or to a mail server on the same machine).
- The setup doctor and the compatibility check only read from your apps; they never change a
  setting.
- The setup wizard is admin-only, only contacts private network addresses and only opens the
  apps' public pages. The network-wide scan runs only when you tick it.

---

## Project layout

```
arr-command-center/
├── server/
│   ├── index.js              # Express app: static UI + proxy + status API
│   ├── config.js             # config.json + env loader (mock config in demo mode)
│   ├── proxy.js              # injects CF-Access headers + API keys per service type
│   ├── plex.js, plexAuth.js  # Plex sessions/watchlist/users + login + image proxy
│   ├── store.js              # JSON data store (custom links, login log, Plex token)
│   ├── poller.js, push.js    # background poller + Web Push notifications
│   ├── operations.js, automation.js
│   ├── libraryStore.js       # every *arr library kept in memory, versioned (ETag)
│   └── mock/mockServices.js  # bundled fake services for `npm run demo`
├── public/
│   ├── index.html, styles.css, app.js, sw.js, manifest.webmanifest
│   ├── lib/                  # api client, UI toolkit, theme, density, command palette,
│   │                         #   saved views, url/scroll state (no build step)
│   └── views/                # home, sonarr, radarr, musicbooks (lidarr/bindery),
│                             #   readarr (Chaptarr/Readarr), overseerr, sabnzbd,
│                             #   qbittorrent, tautulli, bazarr, prowlarr, indexer,
│                             #   plex, settings, …
├── docs/                     # README screenshots (see test/generate-screenshots.mjs)
├── config.example.json
├── .env.example
├── Dockerfile
└── docker-compose.yml
```

No build step, no frontend framework — just modern browser ES modules served statically. The
Overview loads with the app; every other screen in `views/` loads with `import()` when it's first
opened, or in the background once the first screen is up (`VIEW_MODULES` in `app.js`).

## Scripts

| Command         | Description |
|-----------------|-------------|
| `npm start`     | Run with your real `config.json`. |
| `npm run demo`  | Run with bundled mock services (fake data). |
| `npm run dev`   | Run with `--watch` for auto-reload during development. |
| `npm test`      | Run the Node unit tests (`server/test` + `test`). |

## License

MIT

## Privacy Policy
The Arr Command Center iOS app does not collect any user data of any kind

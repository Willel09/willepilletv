# Lumen — a premium IPTV player for Windows, Mac, Samsung TV and the web

Lumen is an IPTV **player**. It ships with no channels: you add your own M3U playlist, Xtream Codes login and (optionally) an XMLTV guide. The look takes inspiration from Apple's "Liquid Glass", the Apple TV app and Netflix. It does not use any of their logos or trademarks.

| Device | How it runs | Updates |
| --- | --- | --- |
| **Windows** | Electron app (`Lumen-Setup-x.y.z.exe`) | Downloads new versions in the background, then offers **Restart to update** |
| **Samsung TV** (Tizen 6.0+, 2021 models and newer, e.g. QN90A) | `Lumen.wgt`, installed from Lumen for Windows (*Settings → Samsung TV*) | Loads the newest version from GitHub Pages every time it starts. No reinstall needed |
| **Mac** (macOS 26+) | Native SwiftUI app in [`macos/`](macos/README.md), built with Xcode. Widgets, Shortcuts, menu bar | Build from source |
| **Web / phone** | <https://willel09.github.io/willepilletv/> | Always the latest |

**Stack:** Electron · React 19 · TypeScript · Vite · Tailwind CSS 4 · Framer Motion · hls.js · mpegts.js · electron-store · electron-updater · Supabase (sync)

---

## Install — no terminal needed

### Windows

1. Open **[the latest release](https://github.com/Willel09/willepilletv/releases/latest)** and download **`Lumen-Setup-x.y.z.exe`**.
2. Open the file and follow the installer.

> The installer isn't code-signed, so the first time Windows may say "Windows protected your PC". Click **More info → Run anyway**.

After that Lumen updates itself: when a new version is out, *Settings → Updates* (and a prompt) offer **Restart to update**.

### Samsung TV (2021 models and newer)

Everything happens in Lumen for Windows: **Settings → Samsung TV → Install on TV**. The assistant walks you through it.

1. **Developer Mode.** On the TV: **Apps** → press **1 2 3 4 5** → *Developer mode: On* → type the PC's IP address that the assistant shows → restart the TV fully (hold the power button).
2. **Find the TV.** The assistant searches your network and shows ✓ when Developer Mode is answering. You can also type the TV's IP.
3. **Install.** Click **Open TV Installer**. Lumen downloads and opens [SmartTV Installer](https://github.com/Krishnakant010/smarttv-installer), a free open-source tool. Choose **Samsung**, enter the TV IP, pick **Custom GitHub Repository** → `Willel09/willepilletv` (both have copy buttons in the assistant), then press **Install**. The first time, a Samsung account sign-in opens in the browser to create the TV's developer certificate.
4. **Link.** On the TV choose **Already use Lumen on another device? Link it**. On the PC: *Settings → Sync & Devices → Link a device* (or **Enter a code** if the PC isn't syncing yet), then type the 12-character code the TV shows. Your sources and lists appear on the TV with no typing on the remote.

The TV loads new versions by itself every time Lumen starts (requires GitHub Pages to be on, see below). You only reinstall if the TV package itself changes (rare).

#### Samsung QN90A and other 2021 models (Tizen 6.0)

These TVs run an older browser engine (Chromium 76), so the TV build is made specifically for it:

- the app ships as one classic script (no ES modules, which TV apps loading from `file://` can't use);
- the CSS is lowered: no `:is/:where`, logical properties, `@layer` or `min()/clamp()`, plus flex-gap, aspect-ratio and focus-ring fallbacks. The build **fails** if anything unsupported is left (`npm run build:tv`);
- **sync works without WebCrypto:** if the TV doesn't give apps `crypto.subtle`, Lumen uses the audited pure-JS `@noble` libraries, which produce exactly the same encryption. Linking takes a few extra seconds the first time;
- animations switch to JS mode where the TV lacks newer Web Animations features;
- `.gz` guides are unpacked in JS.

**Tip for the QN90A remote (Solar Cell remote):** Play/Pause, CH ▲▼ and Back work directly. The coloured and number keys are under the **123** button.

**Made for the sofa:** on TV the app is laid out at 1280 px and shown 1.5× larger (bigger text, cards and buttons), with a thick white focus frame. The remote moves predictably: Up/Down go to what is straight above/below, Left/Right stay in the row (nothing happens at the end of a row), the focused row scrolls to the middle of the screen, and Back returns focus to where you were. Lists like the categories remember where you were in them; the channel info panel is entered on **Watch**.

**TV remote:**

| Button | Action |
| --- | --- |
| Arrows / OK | Move / select |
| Back | Go back; exits the app on Home |
| Play/Pause, ◀◀ ▶▶ | Playback, seek 10 s |
| In the player: ◀ ▶ | Seek 10 s (films) |
| In the player: ▲ ▼ | Next / previous channel (live) |
| In the player: OK | Show the controls (then the arrows move between buttons; Back hides them again) |
| CH + / CH − | Next / previous channel |
| 0–9 | Jump to a channel number |
| Red / Green (in the player) | Favorite the channel / toggle subtitles |

### Phone / any browser

Open <https://willel09.github.io/willepilletv/>. On a phone, use the browser's *Add to Home screen*. In fullscreen the video turns to landscape on Android; on iPhone it uses the native player, which follows the phone's rotation.

---

## How releases happen (automatic)

Whenever the `version` in `package.json` changes on the default branch, the **Release** workflow (`.github/workflows/release.yml`, about 10–15 minutes) builds and publishes everything:

- the Windows installer + `latest.yml` to a GitHub Release, so installed apps update themselves;
- `Lumen.wgt` attached to the same release, for SmartTV Installer;
- the web app to GitHub Pages, where TVs and phones pick up the new version on next start.

You can also start it by hand: GitHub → **Actions → Release → Run workflow**. Pushes that don't change the version are skipped.

**One-time setting:** GitHub → *Settings → Pages → Build and deployment → Source: **GitHub Actions***. Without it the Windows installer is still published, but TV/web updates aren't.

---

## For developers

You need **Node.js 22 LTS** from <https://nodejs.org>.

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies (one time) |
| `npm run dev` | Windows app with hot reload |
| `npm run dev:web` | TV/web version in the browser with hot reload |
| `npm test` | Unit tests (parsers, sync merge, TV CSS compatibility) |
| `npm run typecheck` | Type-check all code |
| `npm run dist` | Build the Windows installer locally → `dist\Lumen-Setup-x.y.z.exe` |
| `npm run build:tv` | Build `dist\Lumen.wgt` + the web app in `dist\web` |

---

## Sync between devices

*Settings → Sync & Devices* keeps these in sync between your PC, TV and the web app:

- watchlist, your own lists, favorites, watch history and resume positions;
- sources (Xtream logins and playlists), so only one device needs typing. **M3U files added from the PC's disk are shared too:** Lumen for Windows uploads the file (compressed and encrypted, up to ~70 MB) so the TV and phone can load it. Edits to the file reach other devices on their next refresh;
- theme, accent, artwork glow, extra guide URL, hidden categories, stream format and autoplay.

**Privacy:** everything is encrypted on your device (AES-256-GCM, with a key derived from your sync code) before it is sent. The server stores only ciphertext under a SHA-256 hash of the code, so it never sees the code, your logins or your lists. Anyone who has your **sync code** can read your synced data, so keep it private. Turning sync off on a device keeps its local data.

**Backend:** a free Supabase project, `lumen-sync` (Stockholm). The database only exposes four functions (`sync_get`, `sync_put`, `sync_put_if`, `sync_delete`); the table itself can't be read or listed. The synced document is written with `sync_put_if` (compare-and-swap): when two devices sync at the same moment, the second one merges again instead of overwriting the first. Something you change while a sync is running is kept and synced right after. Free Supabase projects pause after about a week without any traffic. If sync shows *Sync failed* after a long break, open the project in the [Supabase dashboard](https://supabase.com/dashboard) and click **Restore**.

**Your order of favorites is kept**, and ones added on another device appear first.

**Deletions sync too.** Removing something from the watchlist on the TV removes it on the PC, rather than it coming back on the next sync.

---

## Web app (phone, tablet, any browser)

<https://willel09.github.io/willepilletv/> runs the same app. Link it like the TV (Settings → Sync → Link with another device) to see and manage your watchlist, favorites and Continue Watching from your phone.

> **Limitation:** browsers block plain `http://` IPTV servers on secure (`https://`) pages, and most providers don't allow browser access (CORS). So on the web you can usually *manage* your lists, but playback works only if your provider supports it. The Windows and TV apps aren't affected.

---

## Features

- **Sources:** M3U/M3U8 by URL or local file (Windows; shared with your TV through Sync), Xtream Codes (Live, Movies, Series), and XMLTV guides (`.xml` / `.xml.gz`, found automatically from Xtream or the M3U `url-tvg` header).
- **Home:** an auto-rotating hero, then curated rows: Continue Watching, **Recommended for You** (TMDB key) and **For You** (from the categories you watch and save), My Watchlist, **Newest Movies**, **Newest Series**, **Because you watched …**, **Live Now** (channels on air, favorites first), **Top Rated**, Favorites and Recently Watched Channels. Categories live under Movies / Series / Live TV.
- **Your own lists:** on a film or series page, **Save to list** puts it in a list of your own ("Weekend movies", "Kids"...), or starts a new one. Each list shows as its own row on Home and as a category under Movies and Series; delete one in Settings → Data. Lists belong to the profile, sync between devices (if two devices add to the same list within a few seconds, only one add is kept) and are separate from the Watchlist.
- **Watchlist:** add movies and series from the hero (＋) or the detail page; remove them with the **✕ Remove** button on each card. Clicking a card opens its detail page. It also appears as a category under Movies and Series, and syncs between devices.
- **Live TV:** a filterable category sidebar, a virtualised channel list with now/next, an info panel with the upcoming schedule, and a full **TV guide grid**.
- **One title, many copies:** when a provider lists the same film or series several times ("SC-[4K-Q] - Kubo", "Kubo (2016) [1080p]", once per category or language), Lumen shows it once. The detail page lists every copy under **Versions** so you choose which to play (for series: whose seasons and episodes). Copies are matched by the TMDB id when the provider sends it (that also joins translated titles like "Ali G: Who Iz I?" and "Ali G : J'suis qui ?"), otherwise by the title without provider tags, quality words, brackets and year; same-title films from different years stay separate.
- **Remove BS** (*Settings → Library*): one switch hides Arabic and Indian channels, movies and series everywhere (matched by script, language/network names like Hindi, Tamil, MBC, and country tags like `AR |`, `IN |`). Synced between devices.
- **Search inside Movies and Series:** a search field above the poster grid filters the current category.
- **Movies & Series:** a virtualised poster grid (newest, A–Z, top rated), and detail pages with backdrop, cast, season/episode picker and "More Like This".
- **Player:** a glass control bar; a draggable **mini player** (Esc or ‹ shrinks it to a corner so you can keep browsing; click to expand); audio/subtitle tracks; speed; sleep timer; PiP; fullscreen; channel zapping and number entry; resume; Up Next autoplay; automatic engine fallback; error messages written for people; Open in VLC (Windows).
- **Cast to TV** (Windows app): the cast button in the player (or **Cast to TV** on the error card) finds Chromecast / Google TV and Samsung (DLNA) TVs on your network and plays the stream there. Channel zapping follows to the TV; **Stop casting** brings playback back to the PC. Handy when the PC can't play a format (MKV, AC3) that the TV can.
- **Real ratings** (*Settings → Ratings*): paste a free [OMDb](https://www.omdbapi.com/apikey.aspx) key (1,000 lookups a day; only an email needed) and movie and series pages show **IMDb**, **Rotten Tomatoes** and **Metacritic** scores instead of the provider's rating. Each title is looked up once when you open it and remembered for 30 days. The key syncs to your other devices, so type it on the PC. Cards in rows keep the provider's rating: looking up hundreds of thousands of titles would take far more than the free 1,000 a day.
- **Search:** results are ranked (the exact title first, then titles that start with your words, then the rest), provider tags like `EN |` and punctuation don't count (`spiderman` finds *Spider-Man*), and when little matches, close spellings are offered (`intersteller` finds *Interstellar*). The same matching filters the poster grids under Movies and Series.
- **Continue Watching:** take a title out with the **✕ Remove** button on its card (Windows, web), the **red button** on a Samsung remote (or **Delete** on a keyboard) while the card is focused, or **Remove from Continue Watching** on the title's page (everywhere). The removal syncs.
- **Actors and directors** (*Settings → Ratings → TMDB key*, free at [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api)): the cast and director names on a title page open a page with the person's age, how many films and series they have been in, their average rating, their best-rated title, a short biography, and **which of their films are in your library**. The key syncs to your other devices. Looked-up people are kept on the device for two weeks.
- **Recommendations:** with the TMDB key, **Recommended for You** on Home is built from TMDB's recommendations for what you last watched and saved (titles several of them recommend come first), and a title page shows **Recommended** instead of "More Like This": both only list titles your library actually has (matched by TMDB id, or by name and year). Without the key Lumen keeps picking by category.
- **Screensaver** (*Settings → Appearance*, with a Preview button): after 2, 5 (default) or 15 minutes without input. Three styles: **Cinematic** (one title at a time, crossfading, in the colours of its artwork, text rising in, a series' own wide picture when it has one), **Posters** (a wall of posters drifting up and down with the clock) and **Clock** (a dim clock that moves every minute). It also runs on Samsung TVs (only opacity and movement are animated there, no blurs). The clock changes corner with every slide, a screen left on for 25 minutes dims, and after 90 minutes any style turns into the dim clock, to spare OLED panels. Any key, click or real mouse movement ends it, and that key press is not passed on. It never starts while something is playing.
- **Ideas from the Mac app** (Windows app and web; none of it on the TV, except where noted):
  - **Now Playing and media keys:** the Windows media overlay shows the title and artwork, and the keyboard's play/pause, next/previous and ±10 s keys control the player.
  - **Keep on top:** the pin button in the player (or **T**) keeps Lumen above other windows. Windows app only.
  - **Tray icon:** click to show or hide Lumen; right-click for Continue Watching, Surprise me, Search and Quit. Windows app only.
  - **Skip Intro, learned per series:** jump forward 25 s to 5 min early in an episode, and the next episodes of that series offer a **Skip Intro** button over the same stretch.
  - **Next episode card** in the last 30 seconds of an episode (when *Autoplay next episode* is on).
  - **Reminders for live programmes:** the bell on a programme in the TV Guide sends a notification when it starts (the first time, Lumen asks for permission to notify).
  - **Coming Soon:** a Home row with the next episodes (within two months) of series you follow (watchlist or favorites). Needs the TMDB key.
  - **Your Stats** (Settings): watch time for the last 7 days, 30 days and year, days in a row, your most active weekday and your five most watched titles. Counted on this device, per profile.
  - **Max resolution** (Settings → Playback): for steadier streaming of 8K and 4K. Adaptive (HLS) streams stay at or under the limit, and a channel named 8K or 4K plays the provider's best lower version of it (FHD, HD...) when your list has one. A stream with only one quality can't be lowered, and the app says so. The player's **Quality** button picks a level of an adaptive stream by hand, or another version of the channel.
  - **Preferred quality** (Settings → Playback): Auto, 4K, 1080p or 720p. Titles with several copies start on the best one not above it.
  - **Share as card:** the share button on a title page copies a picture card (poster, title, year, rating) to the clipboard, or saves it as a PNG.
  - **Not for me** in Random: that title never comes up again (reset in Settings → Cache & learned data).
  - **Cache & learned data** (Settings): the size of the saved TMDB answers, with a clear button.
- **Casting (Windows app):** the cast button in the player sends the stream to a Chromecast or a Samsung/DLNA TV. Live channels are kept alive: the PC reopens the provider's stream if it drops or goes quiet (one connection at a time, since providers often allow one), a Samsung TV that stops on its own is told to play again (a few times), and if the TV goes away the app says so instead of showing a dead cast screen.
- **TV player (Samsung):** on a Samsung TV, films, episodes and channels play in the TV's own player (AVPlay) by default: hardware decoding, its own buffering and 4K/HEVC/MKV support (but not DTS sound: 2021 TVs don't play it), in memory the TV sets aside for it. A 2021 TV's MSE, which the built-in engines use, plays at most FHD, so a 4K/8K channel plays only in the TV's own player, and channels named 8K are swapped for the provider's lower version (TVs are capped at 4K). The browser's `<video>` buffered whole 4K files in the app's own memory and the TV closed the app after a couple of minutes. If the TV's player can't open a stream, Lumen falls back to the built-in player by itself. *Settings → Playback → TV player* switches between them. The TV package loads Samsung's `webapis.js`; an app installed before 1.7 tries to load it by itself, and if the player doesn't show up in that case (the Quality button and 4K label are missing, and 4K still stutters), installing the new `Lumen.wgt` once settles it.
- **Search that never freezes the remote:** typing waits 200 ms, then searches in slices that give the screen a turn in between, and a newer query drops the older one. With 500,000 titles on a slow CPU, search used to freeze the TV for seconds.
- **After a crash:** a TV that runs out of memory kills the app without an error. Every run now keeps a note of what it is doing, and the next start lists an unfinished one under Settings → Updates → Recent problems (what played, in which player, how far in, how much memory).
- **TV start:** the TV package remembers the newest build it has seen and runs it at once, instead of waiting for the network and running the old bundled build when it is slow.
- **Text fields on the TV:** the on-screen keyboard only opens when you press OK on a field, not when the remote just moves over it (or a screen focuses its first field). Back closes it and locks the field again.
- **When something goes wrong:** a screen that fails is put back on Home after a moment (or offers *Restart Lumen*), and Settings → Updates lists the last problems with the time they happened, which is what to look at after a crash.
- **Random:** pick Movie, Series or Channel (and *Rated 7+* if you like), press **Spin**, and a reel of posters rolls and slows to a stop on tonight's pick, with **Play**, **Details** and **Spin again**. Titles you've already watched are skipped when there are others.
- **Downloads** (Windows app only): **Download** on a film's page, on an episode (the arrow on its card), or **Download season**. When a film has several copies, a list shows each one's size and marks the smallest, so you can keep the most room. Downloads run one at a time, can be paused and continue where they stopped, are capped by a limit you set on the *Downloads* tab (5, 10, 20, 50 GB or none; a download that would pass it stops with a message) and can be deleted automatically once you've watched them to the end. They are plain video files in `%APPDATA%\Lumen\downloads` that play only inside Lumen (including seeking, audio tracks and *Continue Watching*), also with no internet. Lumen does not re-encode files: that would take hours of CPU per film and needs a bundled encoder, so the saving comes from choosing the smallest copy. Most providers allow one stream at a time, so a running download can make a second stream refuse.
- **Trailers:** with the TMDB key, a **Trailer** button on a title's page opens the official YouTube trailer in your browser (not shown on Samsung TVs). Looked-up trailers are remembered for two weeks.
- **New Episodes:** series on your watchlist, in favorites or that you've watched get a **New** badge on Home when the provider has updated them since you last opened the series or watched an episode. Opening the series clears it. A series you already had when you first got this version doesn't count as new until it changes again. Kept per device. (Providers report when a series changed, not which episode, so it can't say how many.)
- **Genre rows** (TMDB key): Home shows rows like *Thriller*, *Comedy*, *Horror*, *Crime series* made of TMDB's most popular titles in each genre that your library has (only genres with at least six matches appear). Looked up once a week.
- **Small things:** *Hide watched* in Movies, the last searches as chips under the search box, and **L** (Yellow on a Samsung remote) for the previous channel.
- **Profiles:** each profile has its own watchlist, favorites and Continue Watching (sources and settings are shared). Pick one on the *Who's watching?* screen at start, or with the avatar top right. 12 hand-drawn avatars (kitty, robot, alien, ghost, panda…). Profiles sync between devices like everything else.
- **Themes:** Graphite (default), Midnight (OLED black), Crimson, Nordic, Ember, Forest, Rosé, Aurora, Daylight and Sand. You can also set a custom accent colour and choose **Artwork glow: Vivid / Subtle / Off** for how much posters tint the background.
- **Updates:** see *Settings → Updates* for the current version and **Check for updates**.
- **Keyboard / remote navigation** everywhere, Windows 11 Mica/Acrylic, and Reduced Motion support.

### Keyboard (Windows)

| Key | Action |
| --- | --- |
| Arrow keys / Enter | Move focus / select |
| Esc or Backspace | Back |
| Ctrl+1…8 | Switch tabs |
| `/` or Ctrl+F | Search |
| Space / K | Play / pause |
| ← / → | Seek 10 s |
| ↑ / ↓, PgUp / PgDn | Channel up / down (live) |
| 0–9 | Jump to channel number |
| Esc | Shrink to the mini player (leaves fullscreen first) |
| F · M · P · C · N | Fullscreen · Mute · PiP · Subtitles · Next episode |
| L (Yellow on a Samsung remote) | Previous channel |

---

## Genres

*Movies* and *Series* list **Genre · Action**, **Genre · Comedy** … above the provider's own categories: a category counts for every genre its name mentions (any country tag, quality tag or language: "SE | ACTION 4K", "EN - Action & Adventure HD", "Komedi", "Skräck", "Dokumentär"), and a film that sits in several of them is listed once. On a title's page, the provider's genre text is cleaned the same way ("Action, Sci-Fi / Aventura" becomes "Action · Sci-Fi · Adventure").

## Performance goals and what was measured

Goals for TV and Windows, and where they stand. Measured with the production build in Chromium on a development machine (the Windows app itself, with its worker and IPC, ran under a virtual display), a synthetic provider with 500,000 titles. "TV-like" = the CPU slowed down 4–6×, no blurs, as on a Samsung TV. There is no graphics card in that setup and no real TV: treat these as relative numbers, not guarantees. The scripts are not part of the repository. **To measure on your own device: Settings → Performance** shows what that device measured at its last start and during use (start until Home shows rows, library and guide in, category change, search) next to the goals; "Copy report" puts it on the clipboard (PC).

| Goal | Result |
|---|---|
| Library of 500,000+ titles | works on all platforms: stored in pieces, ~180 MB heap with all of it in memory. The Windows app keeps it on disk as ready-made pieces (`library/` in the app's data folder, made from the old `library.json` at the first start, ~1 s once): the worker sends a piece as it is instead of parsing 100 MB at every start, and no longer holds ~400 MB of objects. The Movies tab is ready ~1.2–1.4 s after launch (it was ~1.7 s) |
| TV guide of 1,000,000+ programmes | works: stored in pieces of 20,000 programmes (one value of 1M was 150 MB, over IndexedDB's limit, so it was never cached); channels that share a guide are stored once. **Windows app (500k titles + 1M programmes): the guide is in use ~2.8 s after start (7+ s before), 2.5M programmes ~6.3 s (before: never loaded).** Pieces cross the preload bridge as text: objects returned over it are copied item by item, which alone took ~2.5 s |
| Start with cache under 1 s | Home appears from the rows saved last session: **~150–280 ms** in the browser build (**~0.95 s with the CPU slowed 6×**), **~330 ms in the Windows app** with 500k titles and a 1M-programme guide. Not met: the very first start with a library but no saved rows (rows are saved from 1.7.2 on, and their format stays the same across updates, so it is only the first start after updating from 1.7.1 or older, a new profile, or cleared browser data). That one builds Home's first rows while the library is read: ~1.1–1.5 s at 500k titles in the browser build (depends on whether the browser has the data in its disk cache), ~1.5 s in the Windows app (~2.1 s on the very first start after updating to 1.7.5, which also turns the old `library.json` into pieces once) |
| Category change with cache under 100 ms | ~90 ms in the benchmark (of which ~35 ms is two display frames); the script part is ~40 ms, the rest is the browser drawing |
| Local search under 100 ms | at 500k titles, from an index built in the background: whole words and word starts ~10–30 ms, parts of words and one-letter typos ~40 ms, a query that matches nothing ~40 ms, two typos ~120 ms (these used to scan every title: 1.3 s for a typo, 3.7 s for no match; they now go through the index's list of distinct words). Typing never blocks (slices of ~8 ms) |
| Scrolling at 60 FPS | with a 100k library and 1M programmes: Home, Movies, Live and the TV Guide stay at 60 FPS in TV mode, also with the CPU slowed 4×. On the PC without a graphics card: Movies, Live and TV Guide 60 FPS with the blurred panels, Home 58 FPS (script work during scrolling is ~1%; it was 55 until the ~200 blurred rating pills on posters and the blurred Live tiles became plain translucent ones; with every blur switched off Home reaches 59-60, the rest being the software drawing of the blurred navigation bar over the scrolling page). The Live list was at 25 FPS until an endless pulsing dot in the blurred side panel was removed: any endless animation inside a blurred panel repaints the whole blur every frame. Not measured: a real graphics card |
| 0 provider calls when moving around the app | measured: switching screens and categories makes none (only poster images), opening the same title again makes none (details are remembered for an hour), and a start with a fresh library makes none besides the update check |
| Sync does not block | library refresh at 500k titles runs in the background: ~4–6 s on the PC with no frame over 70 ms; ~35 s with the CPU slowed 4×, 99% of frames under 50 ms and two pauses over 150 ms (the longest ~0.35 s: the browser's own memory clean-up of a 180 MB heap, and the parser's first cold piece). Parsing, merging, matching the guide and the search index all work in ~10 ms slices (there were 134 pauses over 150 ms before). The Windows app builds the library in a worker |

## Project structure

```
apple-iptv/
├─ package.json                  scripts + dependencies
├─ electron.vite.config.ts       Windows app build (main, preload, renderer)
├─ vite.web.config.mts           TV + web build of the same renderer
├─ electron-builder.yml          Windows installer + auto-update (GitHub Releases)
├─ scripts/build-web.mjs         web build → update loader (boot.js) → dist/Lumen.wgt
├─ tools/css-compat.mts          makes Tailwind 4 CSS work on older TV browsers (Chromium 85+)
├─ .github/workflows/release.yml builds + publishes everything when you push a version tag
└─ src/
   ├─ shared/
   │  ├─ types.ts                types shared by every platform
   │  └─ core/                   M3U, Xtream, XMLTV/EPG and library loading (used by Windows, TV and web)
   ├─ main/                      Electron main process: window, Mica, IPC, VLC, auto-update, CORS/UA rewriting
   ├─ preload/index.ts           window.api bridge for the Windows app
   └─ renderer/src/
      ├─ platform/web.ts         window.api for TV/web (localStorage, IndexedDB cache, Tizen keys, update check)
      ├─ store.ts                app state, watchlist/favorites/history, sync orchestration
      ├─ lib/sync.ts             end-to-end encrypted sync + merge + device pairing
      ├─ lib/themes.ts           theme presets
      ├─ lib/tv.ts               Samsung remote key mapping
      ├─ components/  screens/  player/
      └─ index.css               the Liquid Glass design system and theme tokens
```

## Troubleshooting

- **A title or channel won't play.** The error card explains why: when every way to play it fails, Lumen looks at the stream itself and tells you whether the provider refused it (with your account's connection count, e.g. *1 of 1 in use: stop playback on the TV*), whether the subscription has expired, or which codec the built-in player can't decode (HEVC, AC3/E-AC3, DTS…, which **Open in VLC** or **Cast to TV** can play). Try **Try HLS / Try MPEG-TS** (Xtream), or **Open in VLC** on Windows. **Dolby / DTS sound on Windows:** films whose sound is Dolby Digital (AC3), Dolby Digital Plus (E-AC3), DTS or TrueHD are detected when they start and played through a built-in converter (a bundled [ffmpeg](https://ffmpeg.org), run as a separate program under its own GPL licence): the picture is copied as it is, the sound becomes stereo AAC (so no surround, but sound), and it starts a second or two later. Seeking inside what has already loaded is instant; jumping further restarts the converter at that point, so it takes a moment and lands a few seconds before the exact spot (at the nearest keyframe). Downloaded films work the same. If a film has no sound and wasn't detected (some MP4 files keep their sound info at the end), open the **Audio** menu and press **No sound? Convert Dolby/DTS sound**. Surround sound is not kept, and it adds about 70 MB to the installer. **HEVC (H.265) on Windows:** the app asks Windows to decode it with your graphics chip. It works when the chip supports HEVC (most Intel since 2016, Nvidia GTX 950 and newer, AMD RX 400 and newer) and the free [HEVC Video Extensions](https://apps.microsoft.com/detail/9nmzlz57r3t7) from the Microsoft Store are installed; otherwise use **Open in VLC**. Samsung TVs play HEVC themselves. If there's no sound on Windows, the stream probably uses AC3/DTS audio. Samsung TVs can usually decode those.
- **The provider blocks the app.** Change the user agent in Settings → Playback (Windows).
- **SmartTV Installer crashes with "Cannot find module 'tar'".** The official v1.1.0 Windows build is broken. Lumen downloads `SmartTV-Installer-for-Lumen.exe` from our releases instead: the same app rebuilt with the missing module.
- **Casting to a Samsung TV fails.** If the TV refuses the provider's link, Lumen streams it through the PC with the content type and DLNA headers Samsung expects. Windows asks once whether Lumen may use the network: choose **Allow** (private networks).
- **The TV install fails.** In the assistant, Developer Mode must show ✓. Check that the TV has your PC's IP, that it was fully restarted, and that both are on the same network.
- **No TV guide.** Check that the channels have `tvg-id` values matching the guide, or matching names.
- **Huge providers** are supported, also on Samsung TVs. Tested with 110,791 channels + 398,072 movies + 96,259 series and an 8,000-channel guide, with the browser limited to a TV-like 384 MB of memory. What makes that work on a TV:
  - provider lists and the TV guide are parsed **while they download**, so a 100 MB JSON list or XMLTV file never sits in memory whole;
  - the library is cached in **pieces** (a single IndexedDB value over ~128 MB is refused, which used to leave the TV stuck on *Loading your library…*);
  - TMDB artwork is requested at the size it's shown instead of the original (a 2000×3000 poster costs ~24 MB once decoded);
  - home rows only exist near the screen, and a row starts with ~10 cards and grows as you move right;
  - **no Liquid Glass on TV:** panels are flat and opaque, with no backdrop blurs, blur filters, masks, big soft shadows or artwork glow behind the app. Cards are plain buttons (no animation library per card);
  - a held arrow key moves focus at most once per frame, so focus stops when you let go (measured at a TV-like CPU speed: a focus step takes half as long as in 1.3.6, with half the page elements);
  - the TV keeps a 12-hour guide (refreshed automatically) and shorter video buffers;
  - titles are stored lean: Xtream stream addresses are built when you press Play, TMDB artwork is stored as its file name, and TVs leave series plots/backdrops to the detail page (~100 MB less for 600k titles);
  - on TVs and phones, **Remove BS** and hidden categories apply while loading, so hidden titles never take memory (changing them reloads the library);
  - duplicate merging, home rows and the guide are computed in small steps with breaks for the screen, so the remote never freezes for long (longest pause ~0.5 s at a TV-like CPU speed, down from 4–10 s);
  - no animations on TV: no movement, fades, tilt or rotating hero, and scrolling jumps instead of gliding.
- **Windows: "Lumen is not responding" / stuck on *Who's watching?***: fixed in 1.3.10. Reading, saving and building a huge library (and the TV guide) now happens in a background thread, so the app's window and its main process never wait on it; duplicates are merged there while loading, and the library reaches the window in pieces. Downloads still go through Chromium's network stack in the main process (1.3.10 briefly used Node's fetch, which some providers failed with), and if the background thread ever stops, you get an error instead of an endless *Loading…*. Measured with 110k channels + 398k movies + 96k series: the main process never stalls (it stalled up to 1.6 s here, longer on slower PCs), the window at most ~0.7 s at start and 0.2 s during a refresh.
- **A provider is down during a refresh:** the library keeps that source's titles from last time and shows the error; nothing disappears. A refresh that takes too long can be stopped with the **×** in the loading pill (or **Cancel** in Settings); the library stays as it was.
- **Changed M3U links (new token or password in the URLs):** favorites, watchlist and history stay linked; channels are identified by their category and name, not their URL.
- **Fresh start:** on Windows delete `%APPDATA%\Lumen`. On TV, uninstall and reinstall Lumen.

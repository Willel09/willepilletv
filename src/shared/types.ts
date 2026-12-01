// Types shared by the Electron main process, preload bridge and React renderer.
import type { ProbeResult } from './core/probe'

export type SourceKind = 'm3u' | 'xtream'

export interface Source {
  id: string
  name: string
  kind: SourceKind
  /** M3U: http(s) URL or local file path */
  url?: string
  /** Xtream Codes */
  server?: string
  username?: string
  password?: string
  /** Optional XMLTV guide for this source */
  epgUrl?: string
}

export interface Channel {
  kind: 'live'
  id: string
  sourceId: string
  name: string
  group: string
  /** M3U only. Xtream channels build it from `sid` when played (renderer: urlOf), which saves ~70 bytes × every item */
  url?: string
  logo?: string
  epgId?: string
  num?: number
  /** Xtream live stream: the extension can be switched between .ts and .m3u8 */
  xt?: boolean
  /** Xtream stream id */
  sid?: number
}

export interface Movie {
  kind: 'movie'
  id: string
  sourceId: string
  name: string
  group: string
  /** M3U only; Xtream movies are built from vodId + ext when played */
  url?: string
  /** Xtream container extension (mkv, mp4…) */
  ext?: string
  /** artwork URL; "~file.jpg" is short for TMDB artwork (see artUrl) */
  poster?: string
  rating?: number
  year?: string
  plot?: string
  added?: number
  /** Xtream VOD id, used to fetch details */
  vodId?: number
  /** TMDB id when the provider sends it: the same film in every language and quality */
  tmdb?: number
  /** Set when duplicates were merged into this entry: every copy, best first */
  versions?: MovieVersion[]
  /** Every category the merged copies came from */
  groups?: string[]
}

export interface MovieVersion {
  id: string
  sourceId: string
  url?: string
  vodId?: number
  ext?: string
  /** series copies: which one's seasons and episodes to load */
  seriesId?: number
  /** e.g. "SE-4K", "EN · 1080P" or the category */
  label: string
}

export interface Episode {
  id: string
  title: string
  season: number
  episode: number
  url: string
  plot?: string
  still?: string
  duration?: string
}

export interface Show {
  kind: 'series'
  id: string
  sourceId: string
  name: string
  group: string
  poster?: string
  backdrop?: string
  rating?: number
  year?: string
  plot?: string
  added?: number
  /** Xtream series id, used to fetch seasons/episodes */
  seriesId?: number
  /** M3U playlists carry their episodes inline */
  episodes?: Episode[]
  tmdb?: number
  /** merged duplicates, like Movie.versions */
  versions?: MovieVersion[]
  groups?: string[]
}

export type Item = Channel | Movie | Show

export interface Account {
  status?: string
  expires?: number
  maxConnections?: number
  activeConnections?: number
}

export interface Library {
  channels: Channel[]
  movies: Movie[]
  series: Show[]
  /** XMLTV URLs set explicitly on sources */
  epgUrls: string[]
  /** XMLTV URLs discovered from providers (M3U url-tvg header / Xtream xmltv.php) */
  providerEpgUrls: string[]
  accounts: Record<string, Account>
  errors: string[]
  updatedAt: number
  /** Set when hidden titles were already dropped and duplicates merged while loading (TVs, phones):
      the filter settings it was built with, so the UI can skip redoing that work */
  prepared?: string
  /** Set when duplicates were merged while loading but nothing was filtered (Windows): the PREPARED version */
  merged?: string
  /** Windows: the lists are left empty and fetched with IptvApi.libraryPart; these are their lengths */
  parts?: Record<'channels' | 'movies' | 'series' | 'gen', number>
}

export interface Programme {
  start: number
  stop: number
  title: string
  desc?: string
}

/** Guide data keyed by Channel.id */
/** `head` is the saved library without its lists (what it was prepared for, its counts) */
export type LibraryPiece = (list: 'channels' | 'movies' | 'series', items: unknown[], last: boolean, head: Partial<Library>) => void

export interface Epg {
  programmes: Record<string, Programme[]>
  updatedAt: number
  errors: string[]
  /** Windows: `programmes` is left empty and fetched with IptvApi.epgPart; the number of pieces and which hand-over they belong to */
  parts?: { groups: number; gen: number }
}

export interface MediaInfo {
  plot?: string
  backdrop?: string
  poster?: string
  cast?: string
  director?: string
  genre?: string
  duration?: string
  rating?: number
  year?: string
  episodes?: Episode[]
  /** IMDb id (tt…) and original title, when the provider sends them: used to look up real ratings */
  imdbId?: string
  originalName?: string
}

export interface Settings {
  /** theme preset id, see renderer lib/themes.ts */
  theme: string
  /** how strongly the background picks up the focused artwork */
  ambient: 'strong' | 'subtle' | 'off'
  material: 'mica' | 'acrylic' | 'none'
  accent: string
  liveFormat: 'ts' | 'm3u8'
  epgUrl: string
  autoProviderEpg: boolean
  userAgent: string
  vlcPath: string
  /** free OMDb key: IMDb, Rotten Tomatoes and Metacritic ratings on title pages */
  omdbKey: string
  /** free TMDB key: actor and director pages, recommendations */
  tmdbKey: string
  hiddenGroups: string
  /** Hide Arabic and Indian channels, movies and series */
  removeBs: boolean
  autoplayNext: boolean
  /** which copy of a title with several to start on (the best one not above it); auto = the best */
  quality: 'auto' | '4k' | '1080p' | '720p'
  /** steadier streaming on big pictures: adaptive streams stay at or under this, and a channel named 8K/4K plays its lower-named version if there is one */
  maxResolution: 'none' | '1080p' | '720p' | '480p'
  /** Samsung TVs: auto = the TV's own player (hardware, 4K) with the built-in one as the fallback */
  tvPlayer: 'auto' | 'builtin'
  refreshHours: number
  /** minutes without input before the screensaver starts; 0 = never */
  screensaverMins: number
  /** cinematic = one title at a time, wall = drifting posters, clock = a dim clock */
  screensaverStyle: 'cinematic' | 'wall' | 'clock'
  /** Windows: room downloaded films and episodes may take, in GB; 0 = no limit */
  downloadLimitGb: number
  /** Windows: remove a download once you've watched it to the end */
  deleteWatched: boolean
}

export interface HistoryEntry {
  id: string
  kind: 'live' | 'movie' | 'episode'
  name: string
  subtitle?: string
  poster?: string
  url: string
  position: number
  duration: number
  updatedAt: number
  /** For episodes: the Show id */
  parentId?: string
}

/** Per-item change times + deletion tombstones, keyed "<collection>:<id>". Drives sync merges. */
export interface SyncMeta {
  at: Record<string, number>
  tomb: Record<string, number>
}

export interface SyncConfig {
  /** secret sync code shared by your devices; never sent to the server in plain form */
  code: string
  lastSync: number
}

export interface StoreShape {
  settings: Settings
  sources: Source[]
  favorites: Item[]
  watchlist: (Movie | Show)[]
  history: HistoryEntry[]
  meta: SyncMeta
  sync: SyncConfig
  /** Every profile, the first ("main") included. Empty = just the default main profile. */
  profiles: Profile[]
  /** Lists of the profiles other than main (main keeps favorites/watchlist/history above, for older app versions) */
  profileData: Record<string, ProfileLists>
  /** Sync change-tracking for profiles: "profiles:<id>" and "<id>/<collection>:<item>" */
  profileMeta: SyncMeta
  /** Profile in use on this device (not synced) */
  activeProfile: string
  /** The user's own named lists of films and series, of every profile (synced in their own blob, see lib/sync.ts) */
  customLists: CustomList[]
  /** Sync change-tracking for customLists: "lists:<id>" */
  customMeta: SyncMeta
}

export interface CustomList {
  id: string
  /** profile it belongs to ('main' = the first profile) */
  profile: string
  name: string
  items: (Movie | Show)[]
}

export interface Profile {
  id: string
  name: string
  /** avatar preset id, see renderer/components/Avatar.tsx */
  avatar: string
}

export interface ProfileLists {
  favorites: Item[]
  watchlist: (Movie | Show)[]
  history: HistoryEntry[]
}

export const MAIN_PROFILE: Profile = { id: 'main', name: 'Me', avatar: 'kitty' }

export const DEFAULT_UA = 'VLC/3.0.21 LibVLC/3.0.21'

export const DEFAULT_SETTINGS: Settings = {
  theme: 'graphite',
  ambient: 'subtle',
  material: 'mica',
  accent: '',
  liveFormat: 'ts',
  epgUrl: '',
  autoProviderEpg: true,
  userAgent: DEFAULT_UA,
  vlcPath: '',
  omdbKey: '',
  tmdbKey: '',
  hiddenGroups: '',
  removeBs: false,
  autoplayNext: true,
  quality: 'auto',
  maxResolution: 'none',
  tvPlayer: 'auto',
  refreshHours: 12,
  screensaverMins: 5,
  screensaverStyle: 'cinematic',
  downloadLimitGb: 20,
  deleteWatched: false
}

export type WindowState = { maximized: boolean; fullscreen: boolean }

export interface SamsungTv {
  ip: string
  name: string
  /** Developer Mode answers on port 26101 */
  devMode: boolean
}

export type UpdateState =
  | { status: 'idle' | 'checking' | 'none' | 'unsupported' }
  | { status: 'available' | 'downloading'; version: string; percent?: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string }

export const STORE_DEFAULTS: StoreShape = {
  settings: DEFAULT_SETTINGS,
  sources: [],
  favorites: [],
  watchlist: [],
  history: [],
  meta: { at: {}, tomb: {} },
  sync: { code: '', lastSync: 0 },
  profiles: [],
  profileData: {},
  profileMeta: { at: {}, tomb: {} },
  activeProfile: 'main',
  customLists: [],
  customMeta: { at: {}, tomb: {} }
}

/** The bridge exposed on window.api by the preload script */
export interface IptvApi {
  platform: string
  /** desktop = Electron app, tv = Samsung Tizen, web = browser */
  device: 'desktop' | 'tv' | 'web'
  version: string
  getStore(): Promise<StoreShape>
  setStore<K extends keyof StoreShape>(key: K, value: StoreShape[K]): Promise<void>
  /** `onPiece` hears the pieces of the saved library as they are read (movies and series first, `last` on a list's final piece), so Home can start before the whole library is there */
  getLibrary(onPiece?: LibraryPiece): Promise<Library | null>
  refreshLibrary(): Promise<Library>
  /** Windows: items [from, from + n) of a list of the library last returned by getLibrary/refreshLibrary */
  /** Stops a library refresh that's running; the library stays as it was */
  cancelRefresh?(): void
  /** JSON text of the items (a string crosses the preload bridge as it is; an array of objects is copied item by item) */
  libraryPart?(list: 'channels' | 'movies' | 'series', from: number, gen: number): Promise<string>
  /** Windows: piece i of the guide last returned by getEpg/refreshEpg, as JSON text of [channel ids, programmes] groups */
  epgPart?(i: number, gen: number): Promise<string>
  getEpg(): Promise<Epg | null>
  refreshEpg(): Promise<Epg>
  mediaInfo(sourceId: string, kind: 'movie' | 'series', id: number): Promise<MediaInfo>
  pickPlaylistFile(): Promise<string | null>
  /** Desktop: cast to Chromecast / Google TV and DLNA (Samsung) TVs on the network */
  cast?: {
    discover(): Promise<CastDevice[]>
    start(deviceId: string, media: CastMedia): Promise<{ ok: boolean; error?: string }>
    stop(): Promise<void>
    /** The cast ended by itself (the TV went away, or the stream kept failing): why, in a sentence */
    onEnded(cb: (why: string) => void): () => void
  }
  /** Look at a stream that won't play: HTTP answer, codecs, Xtream connection count (see core/probe.ts) */
  probe?(url: string): Promise<ProbeResult>
  /** Desktop: read a local playlist file so sync can share it with the TV. `sig` changes when the file does. */
  readPlaylistFile?(path: string): Promise<{ text: string; sig: string }>
  openInVlc(url: string, title: string): Promise<{ ok: boolean; error?: string }>
  /** Windows app: the tray icon's "Continue Watching" entry, and what its menu asks the app to do */
  tray?: { setResume(title: string | null): void }
  onAction?(cb: (action: 'resume' | 'random' | 'search') => void): () => void
  /** Windows app: an image's bytes as a data URL (for the share card: remote artwork can't be drawn to a canvas directly) */
  fetchImage?(url: string): Promise<string | null>
  win: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    setFullscreen(on: boolean): void
    /** Windows app: keep the window above other windows */
    setAlwaysOnTop?(on: boolean): void
    setMaterial(m: Settings['material']): void
    setTheme(mode: 'dark' | 'light'): void
  }
  onWindowState(cb: (s: WindowState) => void): () => void
  onProgress(cb: (msg: string) => void): () => void
  update: {
    check(): void
    install(): void
    onState(cb: (s: UpdateState) => void): () => void
  }
  /** Windows app only: films and episodes saved on this PC to watch offline */
  downloads?: {
    list(): Promise<DownloadsState>
    add(reqs: DownloadRequest[]): Promise<{ added: number; error?: string }>
    pause(id: string): Promise<void>
    resume(id: string): Promise<void>
    remove(id: string): Promise<void>
    /** file sizes in bytes (null = the server doesn't say), to pick the smallest version */
    sizes(urls: string[]): Promise<(number | null)[]>
    onChange(cb: (s: DownloadsState) => void): () => void
  }
  /** Windows app only: what is in a film (sound formats, length), and the address of the converter that makes Dolby/DTS sound playable */
  transcode?: {
    info(src: string): Promise<{ base: string; duration: number; video: string; audio: string[] } | null>
  }
  /** Windows app only: helpers for installing Lumen on a Samsung TV */
  tvInstall?: {
    localIps(): Promise<string[]>
    discover(): Promise<SamsungTv[]>
    checkDevMode(ip: string): Promise<boolean>
    openInstaller(): Promise<{ ok: boolean; error?: string }>
  }
}

/** What to download: a film or one episode */
export interface DownloadRequest {
  /** the history id: the movie's id, or "<show id>:<episode id>" */
  id: string
  kind: 'movie' | 'episode'
  title: string
  subtitle?: string
  poster?: string
  /** episodes: the show's id */
  parentId?: string
  url: string
}

export interface DownloadRec extends DownloadRequest {
  /** file name in the downloads folder; the poster beside it is the same name with .jpg */
  file: string
  hasPoster: boolean
  /** bytes in all, 0 until the server has said */
  size: number
  received: number
  state: 'queued' | 'downloading' | 'paused' | 'done' | 'error'
  error?: string
  addedAt: number
  doneAt?: number
}

export interface DownloadsState {
  items: DownloadRec[]
  /** bytes the downloads may take (0 = no limit) */
  limit: number
  /** bytes taken now */
  used: number
  /** bytes free on the disk, if known */
  free: number | null
}

export interface CastDevice {
  id: string
  name: string
  kind: 'chromecast' | 'dlna'
  model?: string
  host: string
}

export interface CastMedia {
  url: string
  /** HLS variant of an Xtream live stream: Chromecast can't play raw .ts */
  hlsUrl?: string
  title: string
  poster?: string
  live: boolean
  startAt?: number
}

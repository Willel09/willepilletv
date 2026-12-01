import { contextBridge, ipcRenderer } from 'electron'
import type { Epg, IptvApi } from '../shared/types'

const on = <T>(channel: string, cb: (v: T) => void) => {
  const fn = (_e: unknown, v: T) => cb(v)
  ipcRenderer.on(channel, fn)
  return () => void ipcRenderer.removeListener(channel, fn)
}

/** The guide arrives as a small head and pieces of at most 20 000 programmes (see worker.ts); the window fetches the pieces */
const epgHead = (text: string | null): Epg | null => {
  try {
    return text ? { programmes: {}, ...JSON.parse(text) } : null
  } catch {
    return null
  }
}

const api: IptvApi = {
  platform: process.platform,
  device: 'desktop',
  version: ipcRenderer.sendSync('app:version'),
  getStore: () => ipcRenderer.invoke('store:all'),
  setStore: (key, value) => ipcRenderer.invoke('store:set', key, value),
  getLibrary: () => ipcRenderer.invoke('library:get'),
  refreshLibrary: () => ipcRenderer.invoke('library:refresh'),
  cancelRefresh: () => ipcRenderer.send('library:cancel'),
  // text stays text up to the page: objects returned over the bridge are copied item by item (2-3 s for a 1M-programme guide)
  libraryPart: (list, from, gen) => ipcRenderer.invoke('library:part', list, from, gen),
  getEpg: async () => epgHead(await ipcRenderer.invoke('epg:get')),
  refreshEpg: async () => epgHead(await ipcRenderer.invoke('epg:refresh')) ?? Promise.reject(new Error('The TV guide could not be read back')),
  epgPart: (i, gen) => ipcRenderer.invoke('epg:part', i, gen),
  mediaInfo: (sourceId, kind, id) => ipcRenderer.invoke('media:info', sourceId, kind, id),
  pickPlaylistFile: () => ipcRenderer.invoke('dialog:playlist'),
  readPlaylistFile: (path) => ipcRenderer.invoke('file:read', path),
  probe: (url) => ipcRenderer.invoke('media:probe', url),
  cast: {
    discover: () => ipcRenderer.invoke('cast:discover'),
    start: (id, media) => ipcRenderer.invoke('cast:start', id, media),
    stop: () => ipcRenderer.invoke('cast:stop'),
    onEnded: (cb) => on('cast:ended', cb)
  },
  openInVlc: (url, title) => ipcRenderer.invoke('vlc:open', url, title),
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggleMaximize'),
    close: () => ipcRenderer.send('win:close'),
    setFullscreen: (on) => ipcRenderer.send('win:fullscreen', on),
    setAlwaysOnTop: (on) => ipcRenderer.send('win:onTop', on),
    setMaterial: (m) => ipcRenderer.send('win:material', m),
    setTheme: (mode) => ipcRenderer.send('win:theme', mode)
  },
  onWindowState: (cb) => on('win:state', cb),
  tray: { setResume: (title) => ipcRenderer.send('tray:resume', title) },
  onAction: (cb) => on('app:action', cb),
  fetchImage: (url) => ipcRenderer.invoke('img:fetch', url),
  onProgress: (cb) => on('progress', cb),
  // Windows only: saved films and episodes
  downloads:
    process.platform === 'win32'
      ? {
          list: () => ipcRenderer.invoke('dl:list'),
          add: (reqs) => ipcRenderer.invoke('dl:add', reqs),
          pause: (id) => ipcRenderer.invoke('dl:pause', id),
          resume: (id) => ipcRenderer.invoke('dl:resume', id),
          remove: (id) => ipcRenderer.invoke('dl:remove', id),
          sizes: (urls) => ipcRenderer.invoke('dl:sizes', urls),
          onChange: (cb) => on('dl:state', cb)
        }
      : undefined,
  // Windows only: Dolby/DTS sound made playable
  transcode: process.platform === 'win32' ? { info: (src) => ipcRenderer.invoke('tc:info', src) } : undefined,
  tvInstall: {
    localIps: () => ipcRenderer.invoke('tv:ips'),
    discover: () => ipcRenderer.invoke('tv:discover'),
    checkDevMode: (ip) => ipcRenderer.invoke('tv:devmode', ip),
    openInstaller: () => ipcRenderer.invoke('tv:installer')
  },
  update: {
    check: () => ipcRenderer.send('update:check'),
    install: () => ipcRenderer.send('update:install'),
    onState: (cb) => on('update:state', cb)
  }
}

contextBridge.exposeInMainWorld('api', api)

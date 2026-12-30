import { AnimatePresence, MotionConfig, MotionGlobalConfig, motion } from 'framer-motion'
import { ProfilePicker } from './screens/Profiles'
import { useEffect, useState } from 'react'
import { Ambient } from './components/Ambient'
import { Screensaver, useIdle } from './components/Screensaver'
import { TitleBar, visibleTabs } from './components/TitleBar'
import { Toast } from './components/Toast'
import { cleanName, clock } from './lib/format'
import { initSpatialNav } from './lib/nav'
import { remindersSupported, takeDue } from './lib/reminders'
import { prepareSearch } from './lib/searchRuntime'
import { startSessionNote } from './lib/session'
import { initTvKeys } from './lib/tv'
import { initTvInputs } from './lib/tvinput'
import { spring } from './lib/motion'
import Player from './player/Player'
import Browse from './screens/Browse'
import Detail from './screens/Detail'
import Downloads from './screens/Downloads'
import Home from './screens/Home'
import PersonPage from './screens/Person'
import Live from './screens/Live'
import Random from './screens/Random'
import Search from './screens/Search'
import Settings, { SourceSheet } from './screens/Settings'
import { api, boot, closeDetail, closePerson, index, play, setCastTo, playChannel, resume, resumable, setTab, toast, useApp } from './store'


function Screen() {
  const tab = useApp((s) => s.tab)
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={tab}
        className="absolute inset-0"
        initial={{ opacity: 0, y: 14, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -10, scale: 0.99 }}
        transition={spring}
      >
        {tab === 'home' && <Home />}
        {tab === 'live' && <Live />}
        {tab === 'movies' && <Browse kind="movies" />}
        {tab === 'series' && <Browse kind="series" />}
        {tab === 'random' && <Random />}
        {tab === 'downloads' && <Downloads />}
        {tab === 'search' && <Search />}
        {tab === 'settings' && <Settings />}
      </motion.div>
    </AnimatePresence>
  )
}

const isTyping = () => {
  const el = document.activeElement
  // a field that only has focus on a TV is locked (read-only): nothing is being typed
  return (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.readOnly
}

// TVs: every framer animation (including exits, which otherwise keep a closed screen around) finishes at once
if (api.device === 'tv') MotionGlobalConfig.skipAnimations = true

export default function App() {
  const booted = useApp((s) => s.booted)
  const detail = useApp((s) => s.detail)
  const person = useApp((s) => s.person)
  const pickProfile = useApp((s) => s.pickProfile)
  const player = useApp((s) => s.player)
  const sheet = useApp((s) => s.sourceSheet)
  const [saver, wake] = useIdle(useApp((s) => s.settings.screensaverMins))
  // Behind a full-screen player nobody sees the app, so stop drawing it (the blurred backdrop alone is a big GPU job).
  // Waits for the player's fade-in so it still dissolves from the app; showing again is immediate.
  const mini = useApp((s) => s.playerMini)
  const full = !!player && !mini
  const [covered, setCovered] = useState(false)
  useEffect(() => {
    if (!full) return setCovered(false)
    const id = setTimeout(() => setCovered(true), api.device === 'tv' ? 0 : 800)
    return () => clearTimeout(id)
  }, [full])
  const hide = covered ? { visibility: 'hidden' as const } : undefined
  const tvAway = covered && api.device === 'tv'

  // the search index is built in the background a moment after the library is there (never while a film plays)
  const library = useApp((s) => s.library)
  const hiddenWords = useApp((s) => `${s.settings.hiddenGroups}|${s.settings.removeBs}`)
  useEffect(() => {
    if (!library) return
    const id = setTimeout(() => prepareSearch(index()), 2500)
    return () => clearTimeout(id)
  }, [library, hiddenWords])

  // an app the TV killed leaves no error: this note tells the next start what it was doing (see lib/session.ts)
  useEffect(
    () =>
      startSessionNote(api.version, () => {
        const s = useApp.getState()
        return { tab: s.tab, items: s.library ? s.library.channels.length + s.library.movies.length + s.library.series.length : 0 }
      }),
    []
  )

  // a cast that ended by itself (the TV was switched off, the stream kept failing): say so instead of showing a dead cast screen
  useEffect(() => api.cast?.onEnded((why) => (setCastTo(null), toast(why))), [])

  // Windows tray icon: what its menu asks for, and what its "Continue" entry says
  useEffect(
    () =>
      api.onAction?.((a) => {
        if (a === 'random' || a === 'search') return setTab(a)
        const h = useApp.getState().history.filter((x) => resumable(x)).sort((x, y) => y.updatedAt - x.updatedAt)[0]
        if (h) resume(h)
      }),
    []
  )
  const history = useApp((s) => s.history)
  useEffect(() => {
    const h = history.filter((x) => resumable(x)).sort((x, y) => y.updatedAt - x.updatedAt)[0]
    api.tray?.setResume(h ? cleanName(h.name) + (h.subtitle ? ` · ${h.subtitle}` : '') : null)
  }, [history])

  // reminders for live programmes: a notification when one starts
  useEffect(() => {
    if (!remindersSupported()) return
    const id = setInterval(() => {
      if (Notification.permission !== 'granted') return
      for (const r of takeDue()) {
        const n = new Notification(`${r.title} is starting`, { body: `${r.channelName} · ${clock(r.start)}` })
        n.onclick = () => {
          const c = index().channels.find((x) => x.id === r.channelId)
          if (c) playChannel(c)
          window.focus()
        }
      }
    }, 20_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    // must run before every other key handler (registers the first capture listener)
    const offTv = api.device === 'tv' ? initTvKeys() : () => {}
    const offInputs = api.device === 'tv' ? initTvInputs() : () => {}
    boot().catch((e: Error) => toast(`Lumen couldn't start properly: ${e.message}`))
    const offProgress = api.onProgress((progress) => useApp.setState({ progress }))
    const offNav = initSpatialNav()
    let leaveAsked = 0
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState()
      // the full-screen player owns the keyboard; a mini player leaves the app navigable
      if ((s.player && !s.playerMini) || s.sourceSheet) return
      if ((e.ctrlKey && e.key === 'f') || (e.key === '/' && !isTyping())) {
        e.preventDefault()
        return setTab('search')
      }
      if (e.ctrlKey && /^[1-7]$/.test(e.key)) return visibleTabs()[+e.key - 1] && setTab(visibleTabs()[+e.key - 1].id)
      if (e.key === 'Escape' || (e.key === 'Backspace' && !isTyping())) {
        if (s.person) closePerson()
        else if (s.detail) closeDetail()
        else if (isTyping()) (document.activeElement as HTMLElement).blur()
        else if (s.tab !== 'home') setTab('home')
        // Back on Home leaves the TV app, asked for twice so one press too many doesn't close it
        else if (api.device === 'tv') {
          if (s.pickProfile || Date.now() - leaveAsked < 3000) api.win.close()
          else (leaveAsked = Date.now()), toast('Press Back again to leave Lumen')
        }
      }
    }
    // Paste a stream URL anywhere to play it straight away
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text').trim() ?? ''
      if (isTyping() || useApp.getState().player || !/^(https?|rtmp|rtsp):\/\/\S+$/i.test(text)) return
      play({ kind: /\.(mp4|mkv|avi|mov|webm|m4v)(\?|$)/i.test(text) ? 'movie' : 'live', id: `url:${text}`, url: text, title: new URL(text).hostname })
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      offTv()
      offInputs()
      offProgress()
      offNav()
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [])

  return (
    // TVs: no movement animations (framer then jumps straight to the end state), which keeps the remote snappy
    <MotionConfig reducedMotion={api.device === 'tv' ? 'always' : 'user'} transition={api.device === 'tv' ? { duration: 0 } : spring}>
      <div style={hide}><Ambient /></div>
      {booted && (
        <div className="relative h-full" style={hide}>
          {/* TVs: while a film plays, the screens underneath are not kept at all (their decoded posters, lists and timers are memory and
              processor the video needs); when it closes they are built again, from the same tab and category */}
          {!(tvAway) && (
            <main className="absolute inset-0">
              <Screen />
            </main>
          )}
          <AnimatePresence>{detail && <Detail key={detail.id} item={detail} />}</AnimatePresence>
          <AnimatePresence>{person && <PersonPage key={`${person.role}:${person.name}`} name={person.name} role={person.role} />}</AnimatePresence>
          {!tvAway && <TitleBar />}
        </div>
      )}
      <AnimatePresence>{player && <Player key="player" req={player} />}</AnimatePresence>
      <AnimatePresence>{sheet && <SourceSheet key="sheet" sheet={sheet} />}</AnimatePresence>
      <AnimatePresence>{booted && pickProfile && <ProfilePicker key="profiles" />}</AnimatePresence>
      <Toast />
      {saver && <Screensaver onWake={wake} />}
    </MotionConfig>
  )
}

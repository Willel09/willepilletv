// Cast to TVs on the local network, from the Windows app:
//   - Chromecast / Google TV: found by mDNS, played with the Default Media Receiver over the Cast v2 protocol
//   - Samsung (and other DLNA) TVs: found by SSDP as UPnP MediaRenderers, played with AVTransport SOAP calls
import { randomBytes } from 'crypto'
import dgram from 'dgram'
import http from 'http'
import type { AddressInfo } from 'net'
import { networkInterfaces } from 'os'
import tls from 'tls'
import type { CastDevice, CastMedia } from '../shared/types'
import { encodeCast, frameReader, GOOGLECAST, mdnsQuery, parseMdns, type CastMsg } from './castproto'
import { createRelayHandler, type RelayItem } from './relay'

const devices = new Map<string, CastDevice & { control?: string; port?: number }>()
let session: { stop: () => Promise<void> } | null = null
/** Called when a cast ends by itself (the TV went away, or kept failing), with a sentence for the user */
type OnEnd = (why: string) => void

/* ---------- discovery ---------- */

function findChromecasts(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    sock.on('message', (buf, rinfo) => {
      const r = parseMdns(buf)
      if (!r.cast || !r.name) return
      devices.set(`cc:${rinfo.address}`, { id: `cc:${rinfo.address}`, name: r.name, kind: 'chromecast', model: r.model, host: rinfo.address, port: r.port ?? 8009 })
    })
    sock.on('error', () => resolve())
    sock.bind(0, () => {
      const q = mdnsQuery(GOOGLECAST)
      sock.send(q, 5353, '224.0.0.251')
      setTimeout(() => sock.send(q, 5353, '224.0.0.251'), 800) // one retry, UDP gets lost
    })
    setTimeout(() => (sock.close(), resolve()), ms)
  })
}

const tag = (xml: string, t: string) => xml.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1]?.trim()
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

function findDlna(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const seen = new Set<string>()
    const pending: Promise<void>[] = []
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    sock.on('message', (buf) => {
      const location = buf.toString().match(/^location:\s*(\S+)/im)?.[1]
      if (!location?.startsWith('http://') || seen.has(location)) return
      seen.add(location)
      pending.push(
        fetch(location, { signal: AbortSignal.timeout(2000) })
          .then((r) => r.text())
          .then((xml) => {
            const svc = xml.split('<service>').find((s) => s.includes('urn:schemas-upnp-org:service:AVTransport:1'))
            const control = svc && tag(svc, 'controlURL')
            if (!control) return
            const name = unxml(tag(xml, 'friendlyName') ?? 'TV')
            devices.set(`dlna:${location}`, { id: `dlna:${location}`, name, kind: 'dlna', model: tag(xml, 'manufacturer'), host: new URL(location).hostname, control: new URL(control, tag(xml, 'URLBase') || location).href })
          })
          .catch(() => {})
      )
    })
    sock.on('error', () => resolve())
    sock.bind(() => {
      const msg = 'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n'
      sock.send(msg, 1900, '239.255.255.250')
      setTimeout(() => sock.send(msg, 1900, '239.255.255.250'), 800)
    })
    setTimeout(async () => {
      try { sock.close() } catch { /* closed */ }
      await Promise.allSettled(pending)
      resolve()
    }, ms)
  })
}

export async function discoverCast(): Promise<CastDevice[]> {
  devices.clear()
  await Promise.all([findChromecasts(2500), findDlna(2500)])
  return [...devices.values()].map(({ id, name, kind, model, host }) => ({ id, name, kind, model, host }))
}

/* ---------- playback ---------- */

const MIME: Record<string, string> = { m3u8: 'application/x-mpegURL', ts: 'video/mp2t', mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', avi: 'video/x-msvideo', webm: 'video/webm', mov: 'video/quicktime' }
const mimeOf = (url: string) => MIME[url.split('?')[0].split('.').pop()?.toLowerCase() ?? ''] ?? 'video/mp4'

const NS = { conn: 'urn:x-cast:com.google.cast.tp.connection', beat: 'urn:x-cast:com.google.cast.tp.heartbeat', recv: 'urn:x-cast:com.google.cast.receiver', media: 'urn:x-cast:com.google.cast.media' }
const DEFAULT_RECEIVER = 'CC1AD845'

function castChromecast(host: string, port: number, m: CastMedia, onEnd: OnEnd): Promise<{ stop: () => Promise<void> }> {
  const url = m.hlsUrl ?? m.url // the Default Media Receiver can't play raw MPEG-TS, HLS works
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, rejectUnauthorized: false }) // Cast devices use self-signed certs
    const send = (dest: string, ns: string, data: object) => sock.write(encodeCast({ source: 'sender-0', destination: dest, namespace: ns, data: JSON.stringify(data) }))
    let transport = '', sessionId = '', done = false, stopped = false, reloads = 0, lastData = Date.now()
    const load = () =>
      send(transport, NS.media, {
        type: 'LOAD', requestId: 2, autoplay: true, currentTime: m.live ? undefined : m.startAt ?? 0,
        media: { contentId: url, contentType: mimeOf(url), streamType: m.live ? 'LIVE' : 'BUFFERED', metadata: { metadataType: 0, title: m.title, images: m.poster ? [{ url: m.poster }] : [] } }
      })
    const fail = (msg: string) => {
      if (done) return
      done = true
      clearInterval(beat)
      sock.destroy()
      reject(new Error(msg))
    }
    const timer = setTimeout(() => fail("The TV didn't respond. Check that it's on and on the same network."), 15000)
    // the TV answers our pings; silence for 30 s means it is gone (switched off, Wi-Fi lost), and the cast says so
    const beat = setInterval(() => {
      send('receiver-0', NS.beat, { type: 'PING' })
      if (done && !stopped && Date.now() - lastData > 30_000) sock.destroy()
    }, 5000)
    const stop = async () => {
      stopped = true
      clearInterval(beat)
      if (sessionId) send('receiver-0', NS.recv, { type: 'STOP', sessionId, requestId: 9 })
      await new Promise((r) => setTimeout(r, 300))
      sock.destroy()
    }
    sock.on('error', (e) => fail(`Couldn't connect to the TV (${e.message}).`))
    sock.on('close', () => {
      clearInterval(beat)
      if (done && !stopped) onEnd('The TV disconnected, so casting stopped.')
    })
    sock.on('data', frameReader((msg: CastMsg) => {
      lastData = Date.now()
      let d: { type?: string; status?: { applications?: { appId: string; transportId: string; sessionId: string }[] }; reason?: string }
      try { d = JSON.parse(msg.data) } catch { return }
      if (d.type === 'PING') return send(msg.source, NS.beat, { type: 'PONG' })
      if (d.type === 'RECEIVER_STATUS' && !transport) {
        const app = d.status?.applications?.find((a) => a.appId === DEFAULT_RECEIVER)
        if (!app) return
        transport = app.transportId
        sessionId = app.sessionId
        send(transport, NS.conn, { type: 'CONNECT' })
        load()
      } else if (d.type === 'MEDIA_STATUS' && transport && !done) {
        done = true
        clearTimeout(timer)
        resolve({ stop })
      } else if (d.type === 'MEDIA_STATUS' && done && !stopped) {
        // a live stream the TV gave up on (the provider hiccuped): load it again, a few times
        const st = (d as { status?: { playerState?: string; idleReason?: string }[] }).status?.[0]
        if (st?.playerState === 'PLAYING') reloads = 0
        else if (st?.playerState === 'IDLE' && (st.idleReason === 'ERROR' || st.idleReason === 'FINISHED') && m.live) {
          if (reloads++ < 3) setTimeout(() => !stopped && load(), 1500)
          else onEnd('The stream kept stopping on the TV, so casting ended. The channel may be offline.')
        }
      } else if (d.type === 'LOAD_FAILED' || d.type === 'LOAD_CANCELLED' || d.type === 'INVALID_REQUEST') {
        clearTimeout(timer)
        fail("The TV couldn't play this stream. Chromecast plays MP4 and HLS; some providers also block other devices.")
      } else if (d.type === 'LAUNCH_ERROR') {
        clearTimeout(timer)
        fail(`The TV refused to start playback (${d.reason ?? 'launch error'}).`)
      }
    }))
    sock.on('secureConnect', () => {
      send('receiver-0', NS.conn, { type: 'CONNECT' })
      send('receiver-0', NS.recv, { type: 'LAUNCH', appId: DEFAULT_RECEIVER, requestId: 1 })
    })
  })
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/* ---------- relay: the PC re-serves the stream so DLNA TVs accept it ----------
   Samsung TVs check the stream when they get the URL and refuse IPTV servers' generic content types
   (application/octet-stream) and missing DLNA headers; some providers also require a User-Agent.
   The relay only serves the stream being cast, under an unguessable token. */

let relay: { server: http.Server; port: number } | null = null
const relayed = new Map<string, RelayItem>()

/** The PC's address on the TV's network */
function lanIpFor(host: string) {
  const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address)
  const prefix = host.split('.').slice(0, 3).join('.')
  return ips.find((ip) => ip.startsWith(prefix + '.')) ?? ips[0] ?? '127.0.0.1'
}

async function relayUrl(url: string, mime: string, ua: string, tvHost: string, live?: boolean) {
  if (!relay) {
    const server = http.createServer(createRelayHandler(relayed))
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '0.0.0.0', () => resolve()))
    relay = { server, port: (server.address() as AddressInfo).port }
  }
  const token = randomBytes(16).toString('hex')
  relayed.clear() // only the current cast is served
  relayed.set(token, { url, mime, ua, live })
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase() ?? 'mp4'
  return `http://${lanIpFor(tvHost)}:${relay.port}/${token}/video.${ext}`
}

let seek: ReturnType<typeof setTimeout> | undefined

async function soap(control: string, action: string, args: string): Promise<string> {
  const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><InstanceID>0</InstanceID>${args}</u:${action}></s:Body></s:Envelope>`
  const res = await fetch(control, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: `"urn:schemas-upnp-org:service:AVTransport:1#${action}"` },
    body,
    signal: AbortSignal.timeout(8000)
  })
  if (!res.ok) {
    // UPnP faults carry the reason, e.g. 714 "Illegal MIME-type", 716 "Resource not found"
    const xml = await res.text().catch(() => '')
    const code = xml.match(/<errorCode>(\d+)</)?.[1]
    const desc = xml.match(/<errorDescription>([^<]*)</)?.[1]
    throw new Error(`${action} failed (${res.status}${code ? `, UPnP ${code}${desc ? ` ${desc}` : ''}` : ''})`)
  }
  return res.text()
}

async function castDlna(control: string, host: string, m: CastMedia, ua: string, onEnd: OnEnd) {
  const mime = mimeOf(m.url)
  const load = async (url: string, type: string) => {
    // Samsung TVs want DIDL-Lite metadata with a protocolInfo, or they reject the URI
    const didl = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${esc(m.title)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:${type}:*">${esc(url)}</res></item></DIDL-Lite>`
    await soap(control, 'SetAVTransportURI', `<CurrentURI>${esc(url)}</CurrentURI><CurrentURIMetaData>${esc(didl)}</CurrentURIMetaData>`)
    await soap(control, 'Play', '<Speed>1</Speed>')
  }
  await soap(control, 'Stop', '').catch(() => {}) // a TV still playing something may refuse a new URI
  // 1) the provider's URL as is; 2) through the relay (right content type + DLNA headers + User-Agent);
  // 3) Samsung's older Matroska type for .mkv
  const attempts: [() => Promise<string>, string][] = [
    [async () => m.url, mime],
    [() => relayUrl(m.url, mime, ua, host, m.live), mime],
    ...(mime === 'video/x-matroska' ? [[() => relayUrl(m.url, 'video/x-mkv', ua, host, m.live), 'video/x-mkv'] as [() => Promise<string>, string]] : [])
  ]
  let last: Error | null = null
  let worked: [() => Promise<string>, string] | null = null
  for (const [url, type] of attempts) {
    try {
      await load(await url(), type)
      last = null
      worked = [url, type]
      break
    } catch (e) {
      last = e as Error
    }
  }
  if (last)
    throw new Error(
      /UPnP 714|MIME/i.test(last.message)
        ? `The TV can't play this format (${last.message}). Try another title, or Chromecast.`
        : /EADDRINUSE|EACCES/.test(last.message)
          ? "Couldn't start streaming from this PC. Check that Windows Firewall allows Lumen on private networks."
          : `The TV didn't accept the stream (${last.message}). If Windows asked about network access for Lumen, choose Allow, then try again.`
    )
  if (m.startAt && !m.live) {
    const t = Math.floor(m.startAt)
    const hms = [t / 3600, (t / 60) % 60, t % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':')
    // the TV must be playing before it accepts a seek
    seek = setTimeout(() => soap(control, 'Seek', `<Unit>REL_TIME</Unit><Target>${hms}</Target>`).catch(() => {}), 4000)
  }
  // Watch the TV: one that stopped on its own (the stream hiccuped) is told to play again, a live one a few times;
  // one that no longer answers ends the cast with a message instead of leaving the app pretending
  let reloads = 0, silent = 0, idle = 0, stopped = false, answered = false, since = Date.now()
  const watch = setInterval(async () => {
    if (stopped || !worked || Date.now() - since < 20_000) return // a TV may say "stopped" for a while before a slow stream has loaded
    try {
      const state = (await soap(control, 'GetTransportInfo', '')).match(/<CurrentTransportState>([^<]*)</)?.[1]
      silent = 0
      answered = true
      if (state === 'PLAYING') return void ((reloads = 0), (idle = 0))
      if ((state !== 'STOPPED' && state !== 'NO_MEDIA_PRESENT') || ++idle < 2) return // buffering, paused, or only once: leave it
      idle = 0
      if (!m.live || reloads >= 3) return end(m.live ? 'The stream kept stopping on the TV, so casting ended. The channel may be offline.' : 'The TV stopped playing.')
      reloads++
      since = Date.now()
      await load(await worked[0](), worked[1])
    } catch (e) {
      // a TV that answers with an error to the status question doesn't support it: just don't watch it
      if (!answered && /failed \(\d+/.test((e as Error).message)) return void clearInterval(watch)
      if (++silent >= 3) end('Lost contact with the TV, so casting stopped.')
    }
  }, 8000)
  const end = (why: string) => {
    if (stopped) return
    stopped = true
    clearInterval(watch)
    onEnd(why)
  }
  return { stop: () => ((stopped = true), clearInterval(watch), clearTimeout(seek), soap(control, 'Stop', '').then(() => {}, () => {})) }
}

export async function startCast(id: string, media: CastMedia, ua: string, onEnd: OnEnd = () => {}): Promise<{ ok: boolean; error?: string }> {
  const dev = devices.get(id)
  if (!dev) return { ok: false, error: 'That TV is no longer available. Search again.' }
  if (!/^https?:\/\//i.test(media.url)) return { ok: false, error: 'Only internet streams can be cast.' }
  await stopCast()
  try {
    session = dev.kind === 'chromecast' ? await castChromecast(dev.host, dev.port ?? 8009, media, onEnd) : await castDlna(dev.control!, dev.host, media, ua, onEnd)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export async function stopCast() {
  const s = session
  session = null
  relayed.clear()
  clearTimeout(seek)
  // the relay listens on the network: only while something is being cast
  relay?.server.close()
  relay?.server.closeAllConnections()
  relay = null
  await s?.stop()
}

// The relay that lets DLNA TVs play IPTV streams: the PC re-serves the stream under the right content type and DLNA headers.
// Live streams are kept alive here, because a TV that is cast to for hours meets every hiccup of the provider:
//  - one upstream connection at a time (providers often allow one per account; a TV that asks twice, or asks again
//    after a hiccup, replaces the earlier request instead of opening a second connection that gets both refused)
//  - when the provider's stream ends, fails or goes quiet, it is opened again and the TV sees one continuous stream
//  - HEAD requests are answered without touching the provider
//
// The provider is read with Node's http/https, NOT fetch: fetch's undici throws "assert(!this.paused)" as an uncaught
// exception when the provider closes a connection that was paused because the TV reads slowly, which closed the whole app.
import http from 'http'
import https from 'https'

export interface RelayItem {
  url: string
  mime: string
  ua: string
  live?: boolean
}

const dlna = (item: RelayItem, seekable: boolean): Record<string, string> => ({
  'Content-Type': item.mime,
  'transferMode.dlna.org': 'Streaming',
  'contentFeatures.dlna.org': `DLNA.ORG_OP=${seekable ? '01' : '00'};DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000`
})

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** The provider's answer; follows redirects (providers often send the player on to a stream server) */
function open(url: string, headers: Record<string, string>, signal: AbortSignal, timeoutMs: number, redirects = 5): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const req = (u.protocol === 'https:' ? https : http).get(u, { headers, signal }, (res) => {
      res.on('error', () => {}) // a reset later in the body is the pump's business
      const next = res.headers.location
      if ((res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400 && next && redirects > 0) {
        res.resume()
        return resolve(open(new URL(next, u).href, headers, signal, timeoutMs, redirects - 1))
      }
      resolve(res)
    })
    // no answer, or a body that stops: the socket is idle
    req.setTimeout(timeoutMs, () => req.destroy(new Error('The provider did not answer')))
    req.on('error', reject)
  })
}

/** Copies the provider's body to the TV until it ends, fails or goes quiet for `idleMs`; resolves with the bytes sent */
function pump(up: http.IncomingMessage, res: http.ServerResponse, idleMs: number): Promise<number> {
  return new Promise((resolve) => {
    let bytes = 0
    let timer: ReturnType<typeof setTimeout>
    const finish = () => {
      clearTimeout(timer)
      up.destroy()
      resolve(bytes)
    }
    const arm = () => (clearTimeout(timer), (timer = setTimeout(finish, idleMs)))
    arm()
    up.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      arm()
      if (!res.write(chunk)) {
        // the TV reads slowly: stop reading from the provider until it catches up (the time spent waiting isn't "quiet")
        up.pause()
        clearTimeout(timer)
        res.once('drain', () => (up.resume(), arm()))
      }
    })
    up.on('end', finish)
    up.on('error', finish)
    up.on('close', finish)
    res.on('close', finish)
  })
}

export function createRelayHandler(items: Map<string, RelayItem>, opts: { idleMs?: number; retryMs?: number; maxRetries?: number } = {}): http.RequestListener {
  const { idleMs = 15_000, retryMs = 600, maxRetries = 30 } = opts
  /** the request being served for each token */
  const serving = new Map<string, () => void>()

  const live = async (res: http.ServerResponse, token: string, item: RelayItem) => {
    serving.get(token)?.() // the TV came back (or asked twice): the earlier request is dropped first
    const ctl = new AbortController()
    const drop = () => (ctl.abort(), res.destroy())
    serving.set(token, drop)
    res.on('close', () => {
      ctl.abort()
      if (serving.get(token) === drop) serving.delete(token)
    })
    let started = false
    let failures = 0
    while (!ctl.signal.aborted && failures <= maxRetries) {
      try {
        const up = await open(item.url, { 'User-Agent': item.ua }, ctl.signal, idleMs)
        if ((up.statusCode ?? 0) < 200 || (up.statusCode ?? 0) >= 300) {
          up.destroy()
          throw new Error(`HTTP ${up.statusCode}`)
        }
        if (!started) (res.writeHead(200, dlna(item, false)), (started = true))
        const bytes = await pump(up, res, idleMs)
        // a stream that delivered something counts as healthy again; one that keeps failing eventually gives up
        failures = bytes > 0 ? 0 : failures + 1
      } catch {
        if (ctl.signal.aborted) return
        failures++
        if (!started && failures >= 3) return void res.writeHead(502).end()
      }
      if (!ctl.signal.aborted) await sleep(retryMs)
    }
    if (!res.writableEnded) res.end()
  }

  return (req, res) => {
    const token = req.url?.split('/')[1] ?? ''
    const item = items.get(token)
    if (!item || (req.method !== 'GET' && req.method !== 'HEAD')) return void res.writeHead(404).end()
    if (item.live) {
      if (req.method === 'HEAD') return void res.writeHead(200, dlna(item, false)).end()
      return void live(res, token, item)
    }
    const ctl = new AbortController()
    res.on('close', () => ctl.abort())
    open(item.url, { 'User-Agent': item.ua, ...(req.headers.range ? { Range: req.headers.range } : {}) }, ctl.signal, idleMs)
      .then((up) => {
        const status = up.statusCode ?? 0
        if (status < 200 || status >= 300) return void (up.destroy(), res.writeHead(502).end())
        const seekable = up.headers['accept-ranges'] === 'bytes' || status === 206
        const headers = dlna(item, seekable)
        for (const h of ['content-length', 'content-range'] as const) if (up.headers[h]) headers[h] = String(up.headers[h])
        if (seekable) headers['Accept-Ranges'] = 'bytes'
        res.writeHead(status, headers)
        if (req.method === 'HEAD') return void (up.destroy(), res.end())
        up.on('error', () => res.destroy())
        up.pipe(res) // Node's own backpressure: nothing stays paused when either side closes
      })
      .catch(() => (res.headersSent ? res.destroy() : res.writeHead(502).end()))
  }
}

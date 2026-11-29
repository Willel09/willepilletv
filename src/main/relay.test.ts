import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createRelayHandler } from './relay.ts'

const listen = (h: http.RequestListener) => new Promise<http.Server>((r) => { const s = http.createServer(h); s.listen(0, '127.0.0.1', () => r(s)) })
const port = (s: http.Server) => (s.address() as AddressInfo).port
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** reads a response until `want` appears in it, or a second passes */
async function readUntil(url: string, want: string, init: RequestInit = {}): Promise<string> {
  const ctl = new AbortController()
  const res = await fetch(url, { ...init, signal: ctl.signal })
  let got = ''
  const dec = new TextDecoder()
  const end = Date.now() + 3000
  const reader = res.body!.getReader()
  while (Date.now() < end && !got.includes(want)) {
    const { done, value } = await Promise.race([reader.read(), sleep(3000).then(() => ({ done: true, value: undefined }))])
    if (done) break
    got += dec.decode(value)
  }
  ctl.abort()
  return got
}

test('a live stream that ends is opened again and the TV sees one stream', async () => {
  let connections = 0
  const upstream = await listen((_req, res) => {
    connections++
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
    res.write(`part${connections};`)
    if (connections === 1) res.end() // the provider drops the first connection
  })
  const items = new Map([['tok', { url: `http://127.0.0.1:${port(upstream)}/live.ts`, mime: 'video/mp2t', ua: 'x', live: true }]])
  const relay = await listen(createRelayHandler(items, { retryMs: 20, idleMs: 2000 }))
  const got = await readUntil(`http://127.0.0.1:${port(relay)}/tok/video.ts`, 'part2;')
  assert.match(got, /part1;.*part2;/)
  assert.ok(connections >= 2)
  relay.close(); upstream.close(); relay.closeAllConnections(); upstream.closeAllConnections()
})

test('a stream that goes quiet is reopened after the idle time', async () => {
  let connections = 0
  const upstream = await listen((_req, res) => {
    connections++
    res.writeHead(200)
    if (connections > 1) res.write('alive;') // the first connection hangs without a byte
  })
  const items = new Map([['tok', { url: `http://127.0.0.1:${port(upstream)}/live.ts`, mime: 'video/mp2t', ua: 'x', live: true }]])
  const relay = await listen(createRelayHandler(items, { retryMs: 20, idleMs: 150 }))
  assert.match(await readUntil(`http://127.0.0.1:${port(relay)}/tok/video.ts`, 'alive;'), /alive;/)
  relay.close(); upstream.close(); relay.closeAllConnections(); upstream.closeAllConnections()
})

test('only one provider connection at a time, and HEAD never opens one', async () => {
  let open = 0, peak = 0, total = 0
  const upstream = await listen((_req, res) => {
    open++; total++; peak = Math.max(peak, open)
    res.on('close', () => open--)
    res.writeHead(200)
    res.write('data;')
  })
  const items = new Map([['tok', { url: `http://127.0.0.1:${port(upstream)}/live.ts`, mime: 'video/mp2t', ua: 'x', live: true }]])
  const relay = await listen(createRelayHandler(items, { retryMs: 20, idleMs: 2000 }))
  const url = `http://127.0.0.1:${port(relay)}/tok/video.ts`
  const head = await fetch(url, { method: 'HEAD' })
  assert.equal(head.headers.get('content-type'), 'video/mp2t')
  assert.equal(total, 0)
  const ctl = new AbortController()
  const first = await fetch(url, { signal: ctl.signal }) // the TV asks...
  await first.body!.getReader().read()
  const second = await readUntil(url, 'data;') // ...and asks again: the first request is replaced
  assert.match(second, /data;/)
  await sleep(100)
  assert.equal(peak, 1)
  ctl.abort(); relay.close(); upstream.close(); relay.closeAllConnections(); upstream.closeAllConnections()
})

test('a relay for an unknown token or method says no', async () => {
  const relay = await listen(createRelayHandler(new Map()))
  assert.equal((await fetch(`http://127.0.0.1:${port(relay)}/nope/video.ts`)).status, 404)
  relay.close(); relay.closeAllConnections()
})

test('a live stream the provider refuses gives the TV a clean error, not a hang', async () => {
  const upstream = await listen((_req, res) => void res.writeHead(403).end())
  const items = new Map([['tok', { url: `http://127.0.0.1:${port(upstream)}/live.ts`, mime: 'video/mp2t', ua: 'x', live: true }]])
  const relay = await listen(createRelayHandler(items, { retryMs: 10 }))
  assert.equal((await fetch(`http://127.0.0.1:${port(relay)}/tok/video.ts`)).status, 502)
  relay.close(); upstream.close(); relay.closeAllConnections(); upstream.closeAllConnections()
})

test('a TV that reads slowly while the provider closes does not take the relay down (the undici crash)', async () => {
  const crashes: unknown[] = []
  const onCrash = (e: unknown) => crashes.push(e)
  process.on('uncaughtException', onCrash)
  const big = Buffer.alloc(64 * 1024, 'x')
  const upstream = await listen((_req, res) => {
    res.writeHead(200)
    for (let i = 0; i < 400; i++) res.write(big) // far more than the buffers hold
    res.end() // the provider closes while the relay is waiting for the TV
  })
  const items = new Map([['tok', { url: `http://127.0.0.1:${port(upstream)}/movie.mp4`, mime: 'video/mp4', ua: 'x' }]])
  const relay = await listen(createRelayHandler(items))
  const res = await fetch(`http://127.0.0.1:${port(relay)}/tok/video.mp4`)
  const reader = res.body!.getReader()
  await reader.read() // read a little, then stop: the pipe backs up
  await sleep(400)
  let total = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) total += r.value.length // now catch up
  assert.ok(total > 1_000_000)
  await sleep(100)
  process.off('uncaughtException', onCrash)
  assert.deepEqual(crashes, [])
  relay.close(); upstream.close(); relay.closeAllConnections(); upstream.closeAllConnections()
})

test('redirects from the provider are followed', async () => {
  const target = await listen((_req, res) => void res.writeHead(200).end('final'))
  const upstream = await listen((_req, res) => void res.writeHead(302, { Location: `http://127.0.0.1:${port(target)}/real.mp4` }).end())
  const items = new Map([['tok', { url: `http://127.0.0.1:${port(upstream)}/movie.mp4`, mime: 'video/mp4', ua: 'x' }]])
  const relay = await listen(createRelayHandler(items))
  assert.equal(await (await fetch(`http://127.0.0.1:${port(relay)}/tok/video.mp4`)).text(), 'final')
  for (const s of [relay, upstream, target]) { s.close(); s.closeAllConnections() }
})

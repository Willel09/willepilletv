import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoAsync } from './memo.ts'

test('memoAsync: the same question is asked once, at once or later', async () => {
  let calls = 0
  const f = memoAsync(async (id: number) => (calls++, `info${id}`), (id) => String(id))
  const [a, b] = await Promise.all([f(1), f(1)])
  assert.equal(a, 'info1')
  assert.equal(b, 'info1')
  await f(1)
  await f(2)
  assert.equal(calls, 2)
})
test('memoAsync: a failure is asked again, and old answers expire', async () => {
  let calls = 0
  let t = 0
  const f = memoAsync(async (id: number) => { if (calls++ === 0) throw new Error('down'); return id }, (id) => String(id), 80, 1000, () => t)
  await assert.rejects(f(1))
  assert.equal(await f(1), 1)
  assert.equal(await f(1), 1)
  assert.equal(calls, 2)
  t = 1500
  await f(1)
  assert.equal(calls, 3)
})
test('memoAsync: keeps at most max answers, dropping the least recently asked', async () => {
  let calls = 0
  const f = memoAsync(async (id: number) => (calls++, id), (id) => String(id), 2)
  await f(1); await f(2); await f(1); await f(3) // 2 is the oldest now
  calls = 0
  await f(1); await f(3)
  assert.equal(calls, 0)
  await f(2)
  assert.equal(calls, 1)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupEpg, groupsOfStored, joinGroups, splitGroups } from './epgpieces.ts'

const prog = (n: number, tag = 'p') => Array.from({ length: n }, (_, i) => ({ start: i, stop: i + 1, title: `${tag}${i}` }))

test('channels sharing one list become one group, and share it again afterwards', () => {
  const shared = prog(3, 'a')
  const rec = { 'x:1': shared, 'x:2': shared, 'x:3': prog(2, 'b') }
  const groups = groupEpg(rec)
  assert.equal(groups.length, 2)
  assert.deepEqual(groups.find((g) => g[1] === shared)![0], ['x:1', 'x:2'])
  const back = joinGroups(splitGroups(groups, 100))
  assert.deepEqual(Object.keys(back).sort(), ['x:1', 'x:2', 'x:3'])
  assert.equal(back['x:1'], back['x:2'])
})

test('pieces hold at most max programmes; a bigger single list is a piece of its own', () => {
  const groups = Array.from({ length: 10 }, (_, i) => [[`c${i}`], prog(30)] as [string[], ReturnType<typeof prog>])
  const pieces = splitGroups(groups, 100)
  assert.deepEqual(pieces.map((p) => p.length), [3, 3, 3, 1])
  assert.ok(pieces.every((p) => p.reduce((n, g) => n + g[1].length, 0) <= 100))
  assert.deepEqual(splitGroups([[['big'], prog(250)], [['s'], prog(1)]], 100).map((p) => p.length), [1, 1])
  assert.deepEqual(splitGroups([], 100), [])
})

test('1M programmes (20 000 channels x 50) come out as ~50 pieces, none over the limit', () => {
  const rec: Record<string, ReturnType<typeof prog>> = {}
  for (let c = 0; c < 20000; c++) rec['s1:l' + c] = prog(50)
  const pieces = splitGroups(groupEpg(rec))
  assert.ok(pieces.length >= 50 && pieces.length <= 52)
  assert.equal(pieces.reduce((n, p) => n + p.reduce((m, g) => m + g[1].length, 0), 0), 1_000_000)
  assert.equal(Object.keys(joinGroups(pieces)).length, 20000)
})

test('old stored pieces ([channel, list] pairs) read like groups', () => {
  const l = prog(2)
  const g = groupsOfStored([['a', l], [['b', 'c'], l]])
  assert.deepEqual(g.map((x) => x[0]), [['a'], ['b', 'c']])
})

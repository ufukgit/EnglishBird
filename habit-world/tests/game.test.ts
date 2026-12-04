import assert from 'node:assert/strict'
import { advanceDay, catchUpRealDays, createHabit, levelOf, MAX_XP, sampleWorld, toggleToday, closeDay } from '../src/game/logic'
import { buildModel, blueprintSize } from '../src/world/buildings'
import { buildTerrain, plotOrigin } from '../src/world/terrain'
import type { Style } from '../src/game/types'

let n = 0
const test = (name: string, fn: () => void) => {
  fn()
  n++
  console.log('ok -', name)
}

const names = { read: 'a', water: 'b', workout: 'c', meditate: 'd', garden: 'e', language: 'f', sleep: 'g' }

test('toggle grows and undo restores', () => {
  const h = createHabit([], 'Read', 'cottage', 'skill', 1)
  const a = toggleToday(h)
  assert.equal(a.xp, 1)
  assert.equal(a.streak, 1)
  assert.equal(a.doneToday, true)
  const b = toggleToday(a)
  assert.equal(b.xp, 0)
  assert.equal(b.streak, 0)
  assert.equal(b.doneToday, false)
})

test('missing days decays to rubble and resets progress', () => {
  let h = { ...createHabit([], 'x', 'tower', 'health', 1), xp: 10, streak: 4 }
  h = closeDay(h)
  assert.equal(h.decay, 1)
  assert.equal(h.streak, 0)
  h = closeDay(closeDay(closeDay(h)))
  assert.equal(h.decay, 4)
  assert.equal(h.xp, 0)
  h = toggleToday(h)
  assert.equal(h.decay, 0)
  assert.equal(h.xp, 1)
})

test('completion repairs one step per day', () => {
  let h = { ...createHabit([], 'x', 'tower', 'health', 1), xp: 10, decay: 3 as const }
  h = toggleToday(h)
  assert.equal(h.decay, 2)
  h = closeDay(h)
  assert.equal(h.decay, 2)
  assert.equal(h.doneToday, false)
})

test('forced miss reverts today and decays', () => {
  const w = sampleWorld(names)
  w.habits[0] = toggleToday(w.habits[0])
  const xp = w.habits[0].xp
  const next = advanceDay(w, true)
  assert.equal(next.habits[0].xp, xp - 1)
  assert.equal(next.habits[0].decay, 1)
  assert.equal(next.day, w.day + 1)
})

test('real-day catch up', () => {
  const w = { ...sampleWorld(names), lastRealDate: '2026-01-01' }
  const c = catchUpRealDays(w, '2026-01-03')
  assert.equal(c.day, w.day + 2)
  assert.equal(c.lastRealDate, '2026-01-03')
  assert.equal(catchUpRealDays(c, '2026-01-03'), c)
})

test('levels', () => {
  assert.equal(levelOf(0), 0)
  assert.equal(levelOf(1), 1)
  assert.equal(levelOf(MAX_XP), 5)
})

test('buildings grow monotonically and decay removes blocks', () => {
  for (const s of ['cottage', 'tower', 'library', 'windmill', 'farm'] as Style[]) {
    assert.ok(blueprintSize(s) > 40, s)
    const empty = buildModel(s, 0, 0, 1).blocks.filter((b) => b.y > 0)
    assert.ok(empty.length === 4 && empty.every((b) => b.t === 'fence'), `${s} empty plot is staked out`)
    let prev = -1
    for (let xp = 1; xp <= MAX_XP; xp++) {
      const m = buildModel(s, xp / MAX_XP, 0, 1)
      const solid = m.blocks.filter((b) => b.y > 0 && b.t !== 'scaffold').length
      assert.ok(solid >= prev, `${s} xp ${xp}`)
      prev = solid
    }
    const full = buildModel(s, 1, 0, 1).blocks.filter((b) => b.y > 0).length
    const ruined = buildModel(s, 1, 3, 1).blocks.filter((b) => b.y > 0 && b.t !== 'vine' && b.t !== 'crack' && b.t !== 'leaves').length
    assert.ok(ruined < full, `${s} ruined < full`)
    const rubble = buildModel(s, 0, 4, 1).blocks.filter((b) => b.y > 0)
    assert.ok(rubble.length > 5 && Math.max(...rubble.map((b) => b.y)) <= 3, `${s} rubble`)
  }
})

test('terrain leaves plot cells free and plots do not overlap', () => {
  const plots = [0, 1, 2, 3, 4, 5, 6]
  const terr = buildTerrain(plots)
  const seen = new Set<string>()
  for (const p of plots) {
    const [ox, oz] = plotOrigin(p)
    const k = `${ox},${oz}`
    assert.ok(!seen.has(k))
    seen.add(k)
    assert.ok(!terr.blocks.some((b) => b.y === 0 && b.x === ox + 4 && b.z === oz + 4), 'plot centre is not terrain')
  }
  assert.ok(terr.blocks.length > 1000)
})

console.log(`${n} tests passed`)

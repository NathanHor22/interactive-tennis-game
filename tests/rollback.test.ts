import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game, type GameEvent, type Mode } from '../src/game.ts'
import { HZ, Rollback, ROLLBACK_MS } from '../src/rollback.ts'

function court(mode: Mode = 'practice', seats = [0]) {
  const game = new Game({ mode, humans: new Set(seats), seed: 412 })
  const net = new Rollback(game, 0)
  const effects: GameEvent[] = []
  let now = 0
  function advance(to: number, frame = 17) {
    while (now < to) {
      now = Math.min(to, now + frame)
      effects.push(...net.advance(now))
    }
  }
  function stroke(at: number, delay = 0, seat = 0, power = 0.8) {
    advance(at + delay)
    assert.ok(net.swing(seat, power, at, now))
  }
  return { game, net, effects, stroke, advance }
}

test('a delayed stroke reproduces an on-time return down to the RNG and every animation', () => {
  const reference = court()
  reference.advance(1100)
  const at = (reference.game.contactTime - 0.1) * 1000
  reference.stroke(at)
  reference.advance(at + 365)
  assert.equal(reference.game.returns, 1)
  for (const lag of [32, 178, 279, ROLLBACK_MS]) {
    const late = court()
    late.advance(at + lag, 33)
    assert.equal(late.game.returns, 0)
    late.stroke(at, lag)
    late.advance(at + 365)
    assert.deepEqual(late.game, reference.game)
    assert.deepEqual(late.effects, reference.effects)
  }
})

test('rewinding twice preserves later inputs, including another player, without repeating effects', () => {
  const a = court('doubles', [0, 1, 2, 3])
  const b = court('doubles', [0, 1, 2, 3])
  a.stroke(1100, 0, 0)
  a.stroke(1190, 0, 1)
  a.stroke(1300, 0, 2)
  a.stroke(1320, 0, 3)
  a.advance(2000)
  b.stroke(1300, 0, 2)
  b.stroke(1320, 0, 3)
  b.stroke(1100, 275, 0)
  b.stroke(1190, 330, 1)
  b.advance(2000)
  assert.deepEqual(b.game, a.game)
  assert.deepEqual(
    b.effects
      .filter((e) => e.type === 'swing')
      .map((e) => e.seat)
      .sort(),
    [0, 1, 2, 3],
  )
  assert.deepEqual(
    b.effects.filter((e) => e.type === 'hit').map((e) => e.seat),
    [0],
  )
  // Play out the rally without a return, including the scoring transition.
  a.advance(7800, 11)
  b.advance(7800, 91)
  assert.deepEqual(b.game, a.game)
  assert.deepEqual(b.net.score, [1, 0])
  assert.equal(b.effects.filter((e) => e.type === 'point').length, 1)
})

test('an earlier swing added after a visible hit never plays a second impact', () => {
  const { game, stroke, effects, advance } = court()
  advance(1200)
  const at = game.contactTime * 1000
  stroke(at - 78)
  advance(at + 50)
  assert.equal(game.returns, 1)
  stroke(at - 140, 260)
  advance(at + 490)
  assert.equal(game.returns, 1)
  assert.equal(effects.filter((e) => e.type === 'swing').length, 2)
  assert.equal(effects.filter((e) => e.type === 'hit').length, 1)
})

test('rapid swings with network jitter converge to the same match at different render rates', () => {
  const a = court('singles', [0, 2])
  const b = court('singles', [0, 2])
  const strokes = Array.from({ length: 140 }, (_, i) => ({
    at: 500 + i * 97,
    seat: i % 2 === 0 ? 0 : 2,
    lag: (i * 61) % 324,
    power: 0.32 + (i % 6) / 8,
  }))
  for (const s of strokes) a.stroke(s.at, 0, s.seat, s.power)
  for (const s of strokes.sort((x, y) => x.at + x.lag - y.at - y.lag)) {
    b.advance(s.at + s.lag, 47)
    b.stroke(s.at, s.lag, s.seat, s.power)
  }
  a.advance(15000)
  b.advance(15000)
  assert.deepEqual(b.game, a.game)
  assert.ok(a.effects.filter((e) => e.type === 'hit').length >= 2)
  assert.equal(b.effects.filter((e) => e.type === 'swing').length, 140)
})

test('restart and pause boundaries discard old and queued inputs, and clock error is bounded', () => {
  const { game, net, advance, effects } = court()
  advance(1000)
  assert.equal(net.swing(0, 1, 1000 - ROLLBACK_MS - 1, 1000), false)
  assert.equal(net.swing(0, 1, 1300, 1000), false)
  assert.equal(net.swing(0, NaN, 1000, 1000), false)
  assert.equal(net.swing(0, 1, NaN, 1000), false)
  assert.equal(net.swing(2, 1, 1000, 1000), false)
  assert.ok(net.swing(0, 1, 950, 1000))
  net.reset(1000)
  assert.equal(net.swing(0, 1, 999, 1000), false)
  advance(1050)
  assert.equal(game.players[0].swing, -1)
  assert.ok(net.swing(0, 1, 1120, 1050))
  advance(1050 + 1000 / HZ)
  assert.ok(game.players[0].swing >= 0)
  assert.equal(effects.filter((e) => e.type === 'swing').length, 1)
})

test('successive rewinds of jittered racket poses never replay an impact the display already showed', () => {
  // Four phones streaming poses at 60Hz. With jitter, later packets repeatedly
  // rewind the same rally and can move an already shown hit past the present.
  function rally(jitter: number) {
    const game = new Game({ mode: 'doubles', humans: new Set([0, 1, 2, 3]), seed: 7 })
    const net = new Rollback(game, 0)
    const packets = Array.from({ length: 480 }, (_, i) =>
      [0, 1, 2, 3].map((seat) => {
        const at = Math.round((i * 1000) / 60)
        const f = i / 3 + seat
        const pose = {
          sweep: Math.sin(f) * 0.84,
          lift: Math.cos(f * 0.5) * 0.47,
          twist: Math.sin(f / 4),
          power: Math.abs(Math.cos(f)) * 0.7,
        }
        return { seat, pose, at, arrival: jitter ? at + ((11 + i * jitter + seat * 43) % 328) : at }
      }),
    )
      .flat()
      .sort((a, b) => a.arrival - b.arrival)
    const hits: { seat: number; now: number }[] = []
    let next = 0
    for (let now = 0; now <= 8600; now += 16) {
      while (next < packets.length && packets[next].arrival <= now) {
        const { seat, pose, at } = packets[next++]
        assert.ok(net.pose(seat, pose, at, now))
      }
      for (const e of net.advance(now)) if (e.type === 'hit') hits.push({ seat: e.seat, now })
    }
    return { game, hits, score: net.score }
  }
  const baseline = rally(0)
  // With assisted strokes the same stream keeps the ball in play for all
  // eight shots. Each one switches ends and every impact belongs to this rally.
  assert.deepEqual(
    baseline.hits.map((h) => h.seat),
    [0, 2, 1, 3, 0, 3, 1, 3],
  )
  assert.equal(baseline.game.rally, baseline.hits.length)
  for (const jitter of [131, 211]) {
    const late = rally(jitter)
    assert.deepEqual(late.game, baseline.game)
    assert.deepEqual(late.score, baseline.score)
    assert.deepEqual(
      late.hits.map((h) => h.seat),
      baseline.hits.map((h) => h.seat),
    )
    late.hits.forEach((h, i) => assert.ok(Math.abs(h.now - baseline.hits[i].now) <= ROLLBACK_MS))
  }
})

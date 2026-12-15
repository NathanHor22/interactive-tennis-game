import assert from 'node:assert/strict'
import test from 'node:test'
import { COURT, Game, type GameEvent } from '../src/game.ts'
import { Rollback } from '../src/rollback.ts'
import { opponent, tourReturn, tourServe, type Legend } from '../src/tour-ai.ts'

const pose = (sweep: number) => ({ sweep, lift: 0, twist: 0, power: sweep ? 0.8 : 0 })

test('each story stage has a deciding point, independently of regular singles', () => {
  for (const [i, target] of [3, 3, 5, 5, 7, 7].entries()) {
    const g = new Game({ mode: 'singles', humans: new Set([0, 2]), story: i + 1 })
    assert.equal(g.target, target)
    g.score = [target - 1, target - 1]
    g.replayPoint()
    assert.ok(g.swing(0))
    g.step(4)
    assert.equal(g.phase, 'over')
    assert.deepEqual(g.score, [target, target - 1])
    assert.deepEqual(g.sets, [1, 0])
    assert.equal(g.winner, 0)
  }
  for (const story of [0, 1.5, 8, NaN])
    assert.throws(() => new Game({ mode: 'singles', humans: new Set([0]), story }), RangeError)
  assert.throws(() => new Game({ mode: 'doubles', humans: new Set([0]), story: 1 }), RangeError)
})

test('a split final plays a decider, alternates the opening server and retains the last score', () => {
  const g = new Game({ mode: 'singles', humans: new Set([0, 2]), story: 7 })
  const openers: number[] = []
  const events: GameEvent[] = []
  // Serve and leave each serve unreturned. This yields 5–4 to the first
  // server of each set, alternating as the next set begins.
  while (g.phase !== 'over' && g.time < 240) {
    if (g.awaitingServe) {
      if (!g.score[0] && !g.score[1]) openers.push(g.server)
      assert.ok(g.swing(g.server))
    }
    g.step(1 / 30)
    events.push(...g.drain())
  }
  assert.deepEqual(openers, [0, 2, 0])
  assert.deepEqual(g.score, [5, 4])
  assert.deepEqual(g.sets, [2, 1])
  assert.deepEqual(g.totals, [14, 13])
  assert.equal(g.winner, 0)
  assert.equal(events.filter((e) => e.type === 'point').length, 27)
  assert.equal(events.filter((e) => e.type === 'over').length, 1)
  g.reset()
  assert.equal(g.winner, -1)
  for (const pair of [g.sets, g.score, g.totals]) assert.deepEqual(pair, [0, 0])
})

test('the champions have distinct signature serves and ground strokes', () => {
  const wide = tourServe(7, 'sterling', 1, 0.8)
  const inside = tourServe(7, 'sterling', 1, 0.1)
  assert.ok(wide.width > 3 && inside.width < 1 && wide.duration < tourServe(7, 'vega', 1, 0.8).duration)
  const shot = (stage: number, legend: Legend, forehand = true) =>
    tourReturn(stage, legend, 0.8, -10, 1.5, forehand, 0.2, 0.1)
  assert.ok(shot(7, 'vega').spin > 0)
  assert.equal(shot(7, 'vega', false).spin, 0)
  assert.equal(shot(7, 'sterling').spin, 0)
  assert.ok(shot(6, 'vega').z < 5)
  assert.ok(Math.abs(shot(1, 'vega').x) < 1 && shot(3, 'vega').x < -3)
  for (let stage = 2; stage <= 7; stage++) {
    const a = opponent(stage - 1, 'vega')
    const b = opponent(stage, 'vega')
    assert.ok(b.reaction < a.reaction && b.error < a.error)
  }
})

test('skilled motion and keyboard players can win every stage, including left-handed rematches', () => {
  for (const motion of [false, true]) {
    for (const [index, stage] of [1, 2, 3, 4, 5, 6, 7, 7].entries()) {
      const legend = index === 7 ? 'sterling' : 'vega'
      const g = new Game({
        mode: 'singles',
        humans: new Set([0]),
        story: stage,
        legend,
        hero: 'vega',
        seed: 2133,
      })
      const rivalVega = stage === 7 && legend === 'vega'
      assert.equal(g.leftHanded(2), rivalVega)
      assert.equal(g.leftHanded(0), !rivalVega)
      let last = -1
      let volleys = 0
      let serves = 0
      while (g.phase !== 'over' && g.time < 600) {
        const inReach = g.phase === 'flight' && g.contactTime - g.time < 0.11
        if (g.receiver === 0 && g.turn !== last && (g.awaitingServe || inReach)) {
          if (motion) {
            g.track(0, pose(0))
            g.track(0, pose(g.rally % 2 ? -0.6 : 0.6))
          } else assert.ok(g.swing(0, 0.8))
          last = g.turn
        }
        g.step(1 / 30)
        if (motion && g.turn !== last) g.track(0, pose(0))
        for (const e of g.drain()) {
          if (e.type !== 'hit') continue
          if (e.text === 'Volley' && e.seat === 2) volleys++
          if (e.text === 'Serve' && g.leftHanded(e.seat)) {
            const offset = (e.x - g.players[e.seat].x) * COURT.scaleX
            assert.ok(Math.abs(offset - (e.seat === 2 ? 0.38 : -0.38)) < 0.01)
            serves++
          }
        }
      }
      assert.ok(serves > 0)
      if (stage === 4) assert.ok(volleys > 0)
      assert.equal(g.winner, 0)
      assert.deepEqual(g.sets, [stage === 7 ? 2 : 1, 0])
      assert.equal(g.totals[0], g.target * g.sets[0])
    }
  }
})

test('delayed phone gestures reproduce the same rival behaviour and set result through rollback', () => {
  for (const story of [6, 7]) {
    const run = (delay: number) => {
      const g = new Game({ mode: 'singles', humans: new Set([0]), story, seed: 3 })
      g.score = [g.target - 1, g.target - 1]
      g.replayPoint()
      const timeline = new Rollback(g, 0)
      const events: GameEvent[] = []
      const gestures: { at: number; sweep: number }[] = []
      let last = -1
      for (let now = 0; now <= 20000; now += 10) {
        if (g.receiver === 0 && g.turn !== last && (g.awaitingServe || g.contactTime - g.time < 0.1)) {
          last = g.turn
          gestures.push({ at: now, sweep: 0.5 }, { at: now + 60, sweep: 0 })
        }
        while (gestures.length && gestures[0].at + delay <= now) {
          const input = gestures.shift()!
          assert.ok(timeline.pose(0, pose(input.sweep), input.at, now))
        }
        events.push(...timeline.advance(now))
        if (events.some((e) => e.type === 'point')) break
      }
      assert.equal(events.filter((e) => e.type === 'point').length, 1)
      assert.deepEqual(g.sets, [1, 0])
      return { g, hits: events.filter((e) => e.type === 'hit') }
    }
    assert.deepEqual(run(330), run(0))
  }
})

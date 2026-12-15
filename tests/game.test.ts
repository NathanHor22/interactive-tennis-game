import assert from 'node:assert/strict'
import test from 'node:test'
import { Game, COURT, hasWon, isIn, serverFor, type Mode } from '../src/game.ts'

import { strings } from '../src/strokes.ts'

const game = (mode: Mode) => new Game({ mode, humans: new Set([0, 1, 2, 3]), seed: 91 })

function until(g: Game, predicate: () => boolean, timeout = 6) {
  const by = g.time + timeout
  while (!predicate() && g.time < by) g.step(1 / 120)
  assert.ok(predicate(), 'Timed out in ' + g.phase + ' with receiver ' + g.receiver)
}

function incoming(g: Game) {
  until(g, () => g.receiver >= 0 && g.contactTime > g.time)
}

function strike(g: Game, power = 0.7) {
  incoming(g)
  const seat = g.receiver
  if (g.phase === 'flight') g.step(g.contactTime - g.time - 0.1)
  const turn = g.turn
  assert.ok(g.swing(seat, power))
  until(g, () => g.turn !== turn, 0.4)
  return seat
}

test('practice feeds are slow and central first, and a still phone never hits', () => {
  const g = game('practice')
  assert.deepEqual(g.seats, [0])
  incoming(g)
  assert.ok(g.contactTime - g.time > 1.8)
  assert.equal(g.bounce?.x, 0)
  assert.equal(g.receiver, 0)
  until(g, () => g.phase === 'point')
  assert.equal(g.attempts, 1)
  assert.equal(g.streak, 0)
  const events = g.drain()
  assert.ok(events.some((e) => e.type === 'miss'))
  assert.equal(
    events.some((e) => e.type === 'hit'),
    false,
  )
  incoming(g)
  assert.equal(g.bounce?.x, 0)
  assert.equal(g.score[0] + g.score[1], 0)
})

test('every swing is an action, including before the feed, mid-flight and on the follow-through', () => {
  const g = game('practice')
  assert.ok(!g.swing(1))
  assert.ok(!g.swing(0, NaN))
  assert.ok(g.swing(0))
  g.step(0.08)
  const p = g.players[0]
  assert.ok(p.swing > 0)
  const first = strings(p)
  assert.ok(g.swing(0))
  assert.deepEqual(strings(p), first, 'a repeat does not teleport the racket')
  g.step(0.13)
  assert.ok(p.swing < 0.05, 'a second stroke began after the first forward sweep')
  incoming(g)
  assert.ok(g.swing(0))
  g.step(0.6)
  assert.equal(g.drain().filter((e) => e.type === 'swing').length, 3)
  assert.equal(g.rally, 0)
  assert.equal(p.swing, -1)
  strike(g)
  assert.ok(g.swing(0))
  g.step(0.6)
  const events = g.drain()
  assert.equal(events.filter((e) => e.type === 'hit').length, 1)
  assert.equal(events.filter((e) => e.type === 'swing').length, 2)
  assert.equal(events.filter((e) => e.type === 'miss').length, 0)
  assert.deepEqual([g.returns, g.streak, g.attempts], [1, 1, 1])
})

test('rapid repeated strokes keep moving, make contact once per ball, and do not leave a backlog', () => {
  for (const interval of [0.04, 0.1, 0.12, 0.14, 0.2]) {
    const g = game('practice')
    let inputs = 0
    while (g.attempts < 4 && g.time < 25) {
      assert.ok(g.swing(0))
      inputs++
      g.step(interval)
    }
    const events = g.drain()
    assert.equal(events.filter((e) => e.type === 'swing').length, inputs)
    assert.equal(events.filter((e) => e.type === 'hit').length, 4)
    assert.deepEqual([g.streak, g.returns, g.attempts], [4, 4, 4])
    g.step(0.8)
    assert.equal(g.players[0].swing, -1)
    incoming(g)
    until(g, () => g.phase === 'point')
    assert.deepEqual([g.streak, g.best, g.returns, g.attempts], [0, 4, 4, 5])
  }
})

test('physical contact follows the moving strings and the ball keeps its speed past a still racket', () => {
  const g = game('practice')
  incoming(g)
  const intercept = g.contactTime
  g.step(intercept - g.time - 0.1)
  assert.ok(g.swing(0))
  until(g, () => g.rally === 1)
  const shot = g.drain().find((e) => e.type === 'hit')!
  assert.equal(shot.text, 'Return')
  const player = g.players[0]
  const head = strings(player)
  const dx = (player.x - shot.x) * COURT.scaleX - head.x
  assert.ok(Math.hypot(dx, shot.y - head.y, player.z - shot.z - head.z) < 0.22)
  const still = game('practice')
  incoming(still)
  still.step(still.contactTime - still.time - 0.07)
  const before = still.ball.z
  still.step(0.07)
  const at = still.ball.z
  still.step(0.07)
  assert.ok(at - before > 0.4)
  assert.ok(Math.abs(still.ball.z - at - (at - before)) < 1e-6)
  assert.equal(still.rally, 0)
})

test('an otherwise identical stroke cannot reach a ball beyond its racket', () => {
  const g = game('practice')
  incoming(g)
  g.step(g.contactTime - g.time - 0.1)
  g.players[0].x += 4
  assert.ok(g.swing(0))
  until(g, () => g.phase === 'point')
  assert.equal(g.rally, 0)
  assert.equal(g.attempts, 1)
  assert.equal(g.drain().filter((e) => e.type === 'miss').length, 1)
})

test('a glancing tap or keyboard stroke counts, but a completed sweep cannot catch a later ball', () => {
  function play(lead: number) {
    const g = game('practice')
    incoming(g)
    g.step(g.contactTime - g.time - lead)
    g.swing(0)
    g.step(0.6)
    return g.returns
  }
  // The first forward swing passes about 0.63 m from the central practice feed.
  assert.equal(play(0.255), 1)
  assert.equal(play(0.3), 0)
})

test('a player who swings as soon as the court opens serves without needing another swing', () => {
  const g = game('singles')
  assert.ok(g.swing(0))
  g.step(0.4)
  assert.equal(g.phase, 'flight')
  assert.equal(g.drain().filter((e) => e.type === 'hit').length, 1)
})

test('a human serve waits indefinitely, then a single swing starts the toss and serves diagonally', () => {
  const g = game('doubles')
  incoming(g)
  assert.equal(g.server, 0)
  const first = g.turn
  g.step(8)
  assert.equal(g.turn, first)
  assert.equal(g.phase, 'toss')
  assert.equal(g.faults, 0)
  assert.equal(g.receiver, 0)
  assert.ok(g.swing(0))
  g.step(0.12)
  assert.ok(g.ball.y > 1.1 && g.ball.y < 2.4)
  assert.ok(g.swing(0))
  until(g, () => g.phase === 'flight')
  assert.equal(g.receiver, 2)
  const shot = g.bounce!
  assert.ok(shot.x < 0 && shot.z < 0 && Math.abs(shot.z) <= COURT.service)
  assert.equal(g.players[0].style, 'serve')
  const hit = g.drain().find((e) => e.type === 'hit')!
  assert.ok(Math.abs(hit.y - 2.4) < 0.02)
  assert.ok(Math.abs((hit.x - g.players[0].x) * COURT.scaleX - 0.38) < 0.02)
  until(g, () => g.bounce === null)
  assert.ok(g.time < g.contactTime - 0.15)
  until(g, () => g.phase === 'point')
  assert.deepEqual(g.score, [1, 0])
  strike(g)
  assert.equal(g.server, 0)
  assert.equal(g.receiver, 3)
  assert.ok(Number(g.bounce?.x) > 0)
})

test('a wide CPU serve followed by a net fault awards exactly one point', () => {
  const g = new Game({ mode: 'singles', humans: new Set([2]), seed: 3503 })
  until(g, () => g.faults === 1)
  assert.deepEqual(g.score, [0, 0])
  assert.ok(g.drain().some((e) => e.type === 'fault' && e.text === 'Out'))
  until(g, () => g.score[1] === 1)
  const events = g.drain()
  assert.ok(events.some((e) => e.type === 'net' && Math.abs(e.z) < 0.001))
  assert.ok(events.some((e) => e.type === 'point' && e.text === 'Double fault' && e.team === 1))
  assert.deepEqual(g.score, [0, 1])
  assert.equal(g.faults, 0)
  assert.ok(g.swing(2))
  g.step(0.8)
  assert.deepEqual(g.score, [0, 1])
})

test('line calls include both sidelines, the service T and corners', () => {
  const { singles, doubles, baseline, service } = COURT
  assert.ok(isIn('singles', 0, { x: singles, z: -baseline }, false, 0))
  assert.ok(!isIn('singles', 0, { x: singles + 0.001, z: -baseline }, false, 0))
  assert.ok(isIn('doubles', 2, { x: -doubles, z: baseline }, false, 0))
  assert.ok(!isIn('doubles', 2, { x: -doubles, z: baseline + 0.01 }, false, 0))
  assert.ok(isIn('doubles', 1, { x: -singles, z: -service }, true, 0))
  assert.ok(!isIn('doubles', 1, { x: -doubles, z: -service }, true, 0))
  assert.ok(isIn('singles', 2, { x: 0, z: service }, true, 1))
  assert.ok(!isIn('singles', 2, { x: 0.1, z: service }, true, 1))
})

test('both doubles partners can swing but only the receiving racket can return the ball', () => {
  const g = game('doubles')
  strike(g)
  const expected = g.receiver
  const turn = g.turn
  g.step(g.contactTime - g.time - 0.1)
  assert.ok(g.swing(expected ^ 1))
  assert.equal(g.receiver, expected)
  assert.ok(g.swing(expected))
  assert.ok(g.swing(expected))
  assert.ok(g.swing(expected ^ 1))
  g.step(0.12)
  assert.notEqual(g.turn, turn)
  assert.equal(g.rally, 2)
  assert.ok(g.players[expected].swing > 0 && g.players[expected ^ 1].swing > 0)
  const events = g.drain()
  assert.equal(events.filter((e) => e.type === 'swing').length, 5)
  assert.deepEqual(
    events.filter((e) => e.type === 'hit').map((e) => e.seat),
    [0, expected],
  )
})

test('a CPU partner cannot rescue a locked human miss', () => {
  const g = game('doubles')
  g.humans.delete(3)
  strike(g)
  assert.equal(g.receiver, 2)
  until(g, () => g.phase === 'point')
  assert.deepEqual(g.score, [1, 0])
  assert.equal(g.rally, 1)
  assert.ok(g.drain().every((e) => e.type !== 'hit' || e.seat !== 3))
})

test('replay clears moving rackets and keeps a settled practice result exactly once', () => {
  const g = game('practice')
  incoming(g)
  assert.ok(g.swing(0))
  assert.ok(g.swing(0))
  g.replayPoint()
  assert.equal(g.players[0].swing, -1)
  incoming(g)
  assert.equal(g.attempts, 0)
  strike(g)
  g.replayPoint()
  incoming(g)
  assert.deepEqual([g.attempts, g.streak, g.returns], [1, 1, 1])
})

test('a CPU can take over an unattended toss, and replay preserves the second serve', () => {
  const g = new Game({ mode: 'singles', humans: new Set([0, 2]), seed: 8 })
  incoming(g)
  g.step(3)
  g.humans.delete(0)
  assert.ok(!g.swing(0))
  until(g, () => g.faults === 1)
  incoming(g)
  assert.equal(g.faults, 1)
  g.replayPoint()
  incoming(g)
  assert.equal(g.faults, 1)
  until(g, () => g.phase === 'flight')
  assert.equal(g.receiver, 2)
  until(g, () => g.phase === 'point')
  assert.equal(g.faults, 0)
  assert.deepEqual(g.score, [1, 0])
  g.humans.add(0)
  assert.equal(strike(g), 0)
})

test('power changes depth and superhuman inputs are capped', () => {
  function landing(power: number) {
    const g = game('singles')
    strike(g)
    strike(g, power)
    return g.bounce!
  }
  assert.ok(landing(0.3).z < landing(1).z)
  assert.deepEqual(landing(9), landing(1))
})

test('server rotation, deuce and deciding point follow the short match rules', () => {
  assert.deepEqual(
    Array.from({ length: 16 }, (_, i) => serverFor('doubles', i)),
    [0, 0, 2, 2, 1, 1, 3, 3, 0, 0, 2, 2, 1, 3, 0, 2],
  )
  assert.deepEqual(
    Array.from({ length: 6 }, (_, i) => serverFor('singles', i)),
    [0, 0, 2, 2, 0, 0],
  )
  assert.ok(!hasWon(6, 0))
  assert.ok(hasWon(7, 5))
  assert.ok(!hasWon(7, 6))
  assert.ok(hasWon(8, 6))
  assert.ok(!hasWon(9, 8))
  assert.ok(hasWon(10, 9))
})

test('9–9 deciding point freezes the result and rematch invalidates old turns', () => {
  const g = game('doubles')
  g.score = [9, 9]
  g.replayPoint()
  const server = strike(g)
  const turn = g.turn
  until(g, () => g.phase === 'over')
  assert.equal(g.winner, server >> 1)
  assert.equal(g.score[g.winner], 10)
  assert.ok(g.players[server].style === 'cheer')
  assert.equal(g.drain().filter((e) => e.type === 'over').length, 1)
  g.step(3)
  assert.equal(g.score[0] + g.score[1], 19)
  assert.ok(!g.swing(server))
  g.reset()
  assert.deepEqual(g.score, [0, 0])
  assert.equal(g.winner, -1)
  incoming(g)
  assert.notEqual(g.turn, turn)
  assert.ok(g.swing(0))
})

test('full CPU matches finish at all skill levels, with legal stances and finite ball arcs', () => {
  for (const mode of ['singles', 'doubles'] as const) {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const g = new Game({ mode, difficulty, humans: new Set(), seed: 723 })
      const contacts = new Set<number>()
      let volleys = 0,
        completed = 0
      while (g.time < 600 && g.phase !== 'over') {
        g.step(1 / 30)
        assert.ok(Number.isFinite(g.ball.x + g.ball.y + g.ball.z))
        assert.ok(g.ball.y >= 0 && g.ball.y < 5)
        for (const s of g.seats) {
          const p = g.players[s]
          assert.ok(Math.abs(p.z) <= 13.45 && Math.abs(p.x) <= 5.5)
          assert.ok((s < 2 ? 1 : -1) * p.z > 0)
          assert.ok(p.speed >= 0 && p.speed <= 1 && Math.abs(p.dx) <= 1.00001)
        }
        for (const event of g.drain()) {
          if (event.type === 'point') completed++
          if (event.type !== 'hit') continue
          contacts.add(event.seat)
          if (g.players[event.seat].style === 'volley') volleys++
          assert.ok(Math.abs(event.y - (g.rally === 1 ? 2.4 : 1)) < 0.07)
        }
      }
      assert.equal(g.phase, 'over')
      assert.equal(g.score[0] + g.score[1], completed)
      assert.ok(hasWon(g.score[g.winner], g.score[1 - g.winner]))
      assert.deepEqual([...contacts].sort(), g.seats)
      if (mode === 'doubles') assert.ok(volleys > 0)
    }
  }
})

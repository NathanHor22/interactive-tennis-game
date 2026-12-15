import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, COURT, type GameEvent } from '../src/game.ts'
import { DRIVE, strings } from '../src/strokes.ts'
import { strokeTrail } from '../src/lead.ts'
import { Rollback } from '../src/rollback.ts'

const pose = (sweep: number, power = 0, lift = 0, twist = 0) => ({ sweep, lift, twist, power })
const practice = () => new Game({ mode: 'practice', humans: new Set([0]), seed: 7 })

test('a flick animates the full stroke, then recovers without another input or a ball', () => {
  const g = practice()
  g.track(0, pose(0))
  g.track(0, pose(0.68, 0.73, 0.24, -0.37))
  const p = g.players[0]
  assert.equal(p.swing, 0)
  const start = strings(p)
  g.step(0.17)
  assert.ok(Math.abs(p.swing - DRIVE) < 1e-5)
  const atContact = strings(p)
  assert.notDeepEqual(atContact, start)
  assert.deepEqual(strokeTrail(p)!.path[0], atContact)
  g.step(0.1)
  assert.ok(p.swing > DRIVE && strings(p).x > atContact.x)
  g.step(0.3)
  assert.equal(p.swing, -1)
  assert.equal(strokeTrail(p), undefined)
  g.step(3.3)
  assert.equal(g.returns, 0)
  assert.ok(!g.drain().some((e) => e.type === 'hit'))
})

test('a stationary phone, a twist alone and a zero-speed recenter cannot hit, even at the ball', () => {
  for (const action of [pose(0, 1), pose(0, 1, 0, 1), pose(0.32, 0)]) {
    const g = practice()
    g.track(0, pose(0))
    g.step(1)
    g.step(g.contactTime - g.time)
    g.track(0, action)
    g.step(1)
    assert.equal(g.returns, 0)
    assert.equal(g.attempts, 1)
    assert.ok(!g.drain().some((e) => e.type === 'swing' || e.type === 'hit'))
  }
})

test('a centre ball uses the same block for either swipe, regardless of phone height or twist', () => {
  function play(sign: number, lift: number, twist = 0, power = 0.7) {
    const g = practice()
    g.track(0, pose(-0.4 * sign, 0, lift, twist))
    g.step(1)
    g.step(g.contactTime - g.time - 0.025)
    g.track(0, pose(-0.4 * sign, 0, lift, twist))
    g.step(0.03)
    g.track(0, pose(0.45 * sign, power, lift, twist))
    return g
  }
  const left = play(-1, 0)
  const right = play(1, 0)
  assert.equal(left.returns, 1)
  assert.equal(right.returns, 1)
  assert.ok(left.bounce!.x < 0 && right.bounce!.x > 0)
  assert.deepEqual(play(1, 0, 0.5).bounce, right.bounce)
  assert.ok(play(1, 0, 0, 0.4).bounce!.z > right.bounce!.z)
  assert.equal(play(1, 1).returns, 1)
  assert.equal(play(-1, -1).returns, 1)
  for (const g of [left, right]) {
    const p = g.players[0]
    assert.equal(p.style, 'centre')
    assert.equal(p.swing, DRIVE)
    assert.ok(Math.abs(strings(p).x) < 0.01)
  }
})

test('close swings count once, including high or far-side grips, and early and late misses stay misses', () => {
  function returns(from: number, to: number, lift: number, offset = 0) {
    const g = practice()
    g.track(0, pose(from, 0, lift))
    g.step(1)
    g.step(g.contactTime - g.time + offset - 0.025)
    g.track(0, pose(from, 0, lift))
    g.step(0.025)
    g.track(0, pose(to, 0.8, lift))
    g.step(0.025)
    g.track(0, pose(to, 0, lift))
    g.step(1)
    assert.equal(g.returns, g.drain().filter((e) => e.type === 'hit').length)
    return g.returns
  }
  assert.equal(returns(0.75, 0.65, 0), 1)
  assert.equal(returns(-0.1, 0.1, 0.65), 1)
  assert.equal(returns(0.95, 0.85, 0), 1)
  assert.equal(returns(-0.1, 0.1, 0.85), 1)
  assert.equal(returns(-0.06, 0.06, 0, -0.06), 1)
  assert.equal(returns(-0.06, 0.06, 0, 0.1), 1)
  // A stroke that finishes a moment early still meets the arriving ball.
  assert.equal(returns(-0.06, 0.06, 0, -0.08), 1)
  assert.equal(returns(-0.06, 0.06, 0, -0.085), 1)
  assert.equal(returns(-0.06, 0.06, 0, 0.115), 1)
  assert.equal(returns(0.84, 0.74, 0), 1)
  assert.equal(returns(-0.06, 0.06, 0, -0.25), 1)
  assert.equal(returns(-0.06, 0.06, 0, -0.4), 0)
  assert.equal(returns(-0.06, 0.06, 0, 0.22), 0)
  assert.equal(returns(0.88, 0.78, 0), 1)
  assert.equal(returns(-0.1, 0.1, 0.75), 1)
})

test('stopping or turning the phone after a short swing lets the athlete complete the return', () => {
  // Finish a short stroke just before the ball reaches the strings.
  function early(then: (g: Game) => void) {
    const g = practice()
    g.track(0, pose(-0.06))
    g.step(1)
    g.step(g.contactTime - g.time - 0.105)
    g.track(0, pose(-0.06))
    g.step(0.025)
    g.track(0, pose(0.06, 0.8))
    then(g)
    g.step(1)
    return g.returns
  }
  assert.equal(
    early((g) => g.step(0.04)),
    1,
  )
  assert.equal(
    early((g) => (g.step(0.008), g.track(0, pose(0.06, 0)))),
    1,
  )
  assert.equal(
    early((g) => (g.step(0.008), g.track(0, pose(0.055, 0.05)))),
    1,
  )
  // Without any motion, a racket held in the ball's path never returns it.
  const g = practice()
  g.track(0, pose(0, 0))
  g.step(1)
  g.step(g.contactTime - g.time + 0.2)
  assert.equal(g.returns, 0)
})

test('the same vertical flick covers left, centre and right, with the animated strings on the ball', () => {
  for (const [attempts, style] of [
    [8, 'backhand'],
    [0, 'centre'],
    [7, 'forehand'],
  ] as const) {
    const g = practice()
    g.attempts = attempts
    g.track(0, pose(0.97, 0, -0.85))
    g.step(1)
    g.step(g.contactTime - g.time - 0.21)
    g.track(0, pose(0.97, 0.18, -0.78))
    const p = g.players[0]
    assert.equal(p.style, style)
    assert.equal(p.swing, 0)
    g.step(0.02)
    g.track(0, pose(0.97, 0, -0.78))
    g.step(0.19)
    const hit = g.drain().find((e) => e.type === 'hit')!
    assert.ok(hit)
    const head = strings(p)
    assert.ok(Math.abs(hit.x - p.x + head.x / COURT.scaleX) < 0.01)
    assert.ok(Math.abs(hit.y - head.y) < 0.01)
    assert.ok(Math.abs(hit.z - p.z + head.z) < 0.01)
    assert.equal(g.returns, 1)
  }
})

test('a faster feed gets past the player sooner, while timely short strokes still count', () => {
  function receive(attempts: number, delay: number, offset = 0) {
    const g = practice()
    g.attempts = attempts
    g.track(0, pose(0))
    g.step(1)
    g.step(g.contactTime - g.time + delay)
    g.players[0].x += offset
    g.track(0, pose(-0.05, 0.12))
    g.track(0, pose(-0.05))
    g.step(0.75)
    assert.equal(g.drain().filter((e) => e.type === 'swing').length, 1)
    return g.returns
  }
  assert.equal(receive(0, 0.13), 1)
  assert.equal(receive(8, 0.13), 0)
  assert.equal(receive(8, 0.05), 1)
  assert.equal(receive(8, -0.18), 1)
  assert.equal(receive(0, 0, 4), 0, 'an unreachable ball cannot be rescued')
})

test('moving a racket through a serve requires the bounce and the correct doubles receiver', () => {
  const g = new Game({ mode: 'doubles', humans: new Set([0, 1, 2, 3]) })
  g.track(2, pose(0))
  g.track(3, pose(0))
  g.swing(0)
  g.step(0.4)
  assert.equal(g.receiver, 2)
  // Put the receiving racket on the descending serve before it bounces.
  while (g.bounce && (g.ball.z > 0 || g.ball.y > 1.15)) g.step(1 / 120)
  assert.ok(g.bounce)
  const { x, z } = g.players[2]
  const head = strings(g.players[2])
  g.players[2].x = g.ball.x - head.x / COURT.scaleX
  g.players[2].z = g.ball.z - head.z
  g.track(2, pose(0.1, 0.7))
  assert.equal(g.rally, 1)
  Object.assign(g.players[2], { x, z })
  g.step(g.contactTime - g.time)
  assert.equal(g.bounce, null)
  // Both rackets are now in reach, but only the assigned player may return.
  g.players[3].x = g.players[2].x
  g.players[3].z = g.players[2].z
  g.track(3, pose(-0.1, 0.7))
  assert.equal(g.rally, 1)
  g.track(2, pose(-0.1, 0.7))
  assert.equal(g.rally, 2)
})

test('a single short swing launches a serve with a brief toss and overhead follow-through', () => {
  const g = new Game({ mode: 'singles', humans: new Set([0, 2]) })
  g.track(0, pose(-0.4))
  g.step(1)
  assert.ok(g.awaitingServe)
  // Quiet drift (no power) and a sub-floor wobble never toss the ball.
  for (const [sweep, power] of [
    [-0.37, 0],
    [-0.33, 0],
    [-0.326, 0.05],
    [-0.33, 0.05],
  ]) {
    g.track(0, pose(sweep, power))
    g.step(0.05)
  }
  g.step(1.3)
  assert.ok(g.awaitingServe)
  assert.equal(g.drain().filter((e) => e.type === 'swing').length, 0)
  g.track(0, pose(-0.12, 0.63, 0.3))
  const p = g.players[0]
  assert.equal(p.style, 'serve')
  assert.equal(p.swing, 0)
  g.step(0.155)
  const face = strings(p)
  assert.equal(g.phase, 'flight')
  assert.ok(Math.abs(g.ball.x - p.x + face.x / COURT.scaleX) < 0.01)
  assert.ok(Math.abs(g.ball.y - face.y) < 0.01)
  assert.ok(Math.abs(g.ball.z - p.z + face.z) < 0.01)
  assert.equal(g.drain().filter((e) => e.type === 'hit').length, 1)
  g.step(0.5)
  assert.notDeepEqual(strings(p), face)
  assert.equal(p.swing, -1)
  g.track(0, null)
  g.swing(0)
  g.step(0.1)
  assert.ok(p.swing > 0)
})

test('rollback replays a stream of measured poses, with a single impact and the same outcome under lag', () => {
  function run(lag: number) {
    const game = practice()
    const net = new Rollback(game, 0)
    const effects: GameEvent[] = []
    for (let time = 0; time <= 4100; time += 10) {
      const at = time - lag
      if (at >= 0 && at <= 3600 && at % 30 === 0) {
        const angle = (2 * Math.PI * at) / 375
        const input = pose(0.43 * Math.sin(angle), Math.abs(Math.cos(angle)))
        assert.ok(net.pose(0, input, at, time))
      }
      effects.push(...net.advance(time))
    }
    assert.equal(game.returns, 1)
    assert.equal(effects.filter((e) => e.type === 'hit').length, 1)
    return game
  }
  const expected = run(0)
  assert.deepEqual(run(180), expected)
  assert.deepEqual(run(330), expected)
})

const swings = (g: Game) => g.drain().filter((e) => e.type === 'swing').length

test('pulling back before or after contact never restarts the animation or changes the shot', () => {
  for (const serve of [false, true]) {
    for (const sign of [-1, 1]) {
      function play(pullAt: number) {
        const g = serve ? new Game({ mode: 'singles', humans: new Set([0, 2]) }) : practice()
        g.track(0, pose(0))
        g.step(1)
        if (!serve) g.step(g.contactTime - g.time - 0.18)
        g.drain()
        const frames = []
        g.track(0, pose(sign * 0.8, 0.35, 0.27))
        for (let i = 0; i < 95; ++i) {
          // Include a pause at full extension, then a louder, slightly curved
          // return and a small overshoot through the starting grip.
          if (i === 3) g.track(0, pose(sign * 0.8, 0, 0.27))
          if (i === pullAt) g.track(0, pose(sign * 0.52, 1, 0.21))
          if (i === pullAt + 2) g.track(0, pose(sign * 0.14, 1, 0.07))
          if (i === pullAt + 4) g.track(0, pose(-sign * 0.035, 1, -0.01))
          if (i === pullAt + 9) g.track(0, pose(-sign * 0.035, 0, -0.01))
          g.step(1 / 120)
          const p = g.players[0]
          frames.push([p.swing, p.style, strings(p)])
        }
        const events = g.drain()
        assert.equal(events.filter((e) => e.type === 'swing').length, 1)
        assert.equal(events.filter((e) => e.type === 'hit').length, 1)
        assert.equal(g.players[0].swing, -1)
        return { frames, events, ball: g.ball }
      }
      const held = play(Infinity)
      for (const at of [5, 18, 28, 49, 67]) assert.deepEqual(play(at), held)
    }
  }
})

test('one continuous stroke entering reach never winds up twice and a missed flick recovers smoothly', () => {
  const g = practice()
  g.track(0, pose(0))
  g.step(1)
  g.step(g.contactTime - g.time - 0.32)
  const p = g.players[0]
  for (let i = 0; i < 10; i++) {
    const phase = p.swing
    g.track(0, pose((i + 1) * 0.065, 0.52))
    assert.ok(p.swing >= phase, 'restarted the windup at the edge of reach')
    g.step(1 / 60)
  }
  g.step(0.7)
  assert.equal(g.returns, 1)
  assert.equal(swings(g), 1)
  const miss = practice()
  miss.track(0, pose(0))
  miss.step(1)
  miss.step(miss.contactTime - miss.time - 0.47)
  miss.track(0, pose(0.6, 0.8))
  miss.step(0.44)
  const player = miss.players[0]
  for (let i = 0; i < 40; i++) {
    const a = strings(player)
    miss.step(1 / 120)
    const b = strings(player)
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.1, 'racket snapped after a miss')
  }
  assert.equal(miss.returns, 0)
  assert.equal(player.prep, 0)
})

test('a reordered pullback gives one swish and one impact through rollback', () => {
  function run(delays: number[]) {
    const game = practice()
    const net = new Rollback(game, 0)
    const packets = [
      pose(0),
      pose(-0.52, 0.7),
      pose(-0.8, 0.86),
      pose(-0.8),
      pose(-0.6, 1),
      pose(-0.33, 1),
      pose(0, 1),
      pose(0),
    ]
      .map((sample, i) => {
        const at = [2400, 2600, 2632, 2672, 2700, 2750, 2790, 2830][i]
        return { at, sample, arrived: at + (delays[i] ?? 0) }
      })
      .sort((a, b) => a.arrived - b.arrived)
    const effects: GameEvent[] = []
    for (let now = 0; now <= 3700; now += 10) {
      while (packets.length && packets[0].arrived <= now) {
        const { at, sample } = packets.shift()!
        assert.ok(net.pose(0, sample, at, now))
      }
      effects.push(...net.advance(now))
    }
    assert.equal(effects.filter((e) => e.type === 'swing').length, 1)
    assert.equal(effects.filter((e) => e.type === 'hit').length, 1)
    assert.equal(game.players[0].swing, -1)
    return game
  }
  assert.deepEqual(run([0, 260, 160, 300, 210, 245, 215, 50]), run([]))
})

test('a fast pullback is silent while a new outward stroke registers without waiting', () => {
  const g = practice()
  g.track(0, pose(0))
  assert.equal(g.phase, 'ready')
  // A quick wrist flick registers on its first sample, before any feed.
  g.track(0, pose(0.06, 0.15))
  assert.equal(swings(g), 1)
  // Speeding up and brief backward chatter are one sustained stroke.
  for (const [sweep, power] of [
    [0.14, 0.4],
    [0.24, 0.6],
    [0.228, 0.3],
    [0.32, 0.5],
    [0.4, 0.4],
  ]) {
    g.step(1 / 60)
    g.track(0, pose(sweep, power))
  }
  assert.equal(swings(g), 0)
  // Bringing the phone back towards the grip is recovery, even at full speed.
  g.step(1 / 60)
  g.track(0, pose(0.2, 0.9))
  assert.equal(swings(g), 0)
  g.step(1 / 60)
  g.track(0, pose(0.45, 0.9))
  assert.equal(swings(g), 1)
  // Stopping and repeating the same stroke straight away has no cooldown.
  g.step(1 / 60)
  g.track(0, pose(0.45, 0))
  g.step(1 / 60)
  g.track(0, pose(0.5, 0.2))
  assert.equal(swings(g), 1)
  // So does starting again after a pause in the stream.
  g.step(0.2)
  g.track(0, pose(0.56, 0.2))
  assert.equal(swings(g), 1)
  assert.equal(g.rally, 0)
})

test('a soft start registers by its second sample while drift, jitter and twists never do', () => {
  const g = practice()
  g.track(0, pose(0))
  g.step(1 / 60)
  g.track(0, pose(0.008, 0.01))
  assert.equal(swings(g), 0)
  g.step(1 / 60)
  g.track(0, pose(0.018, 0.03))
  assert.equal(swings(g), 1)
  g.step(1 / 60)
  g.track(0, pose(0.032, 0.06))
  assert.equal(swings(g), 0)

  // The phone reports power only once its own onset check passes. Its
  // unpowered lead-in counts toward the stroke but never sounds by itself,
  // so the first powered sample sounds at once.
  const lead = practice()
  lead.track(0, pose(0))
  for (const sweep of [-0.007, -0.014, -0.021]) {
    lead.step(1 / 60)
    lead.track(0, pose(sweep, 0))
  }
  assert.equal(swings(lead), 0)
  lead.step(1 / 60)
  lead.track(0, pose(-0.028, 0.1))
  assert.equal(swings(lead), 1)
  // After a stop, one powered sample just past the phone's travel floor.
  lead.step(1 / 60)
  lead.track(0, pose(-0.028, 0))
  lead.step(1 / 60)
  lead.track(0, pose(-0.0175, 0.1))
  assert.equal(swings(lead), 1)

  const quiet = new Game({ mode: 'singles', humans: new Set([0, 2]), seed: 3 })
  quiet.track(0, pose(0))
  quiet.step(1)
  assert.ok(quiet.awaitingServe)
  let sweep = 0
  // Slow drift with low power, and faster drift with none.
  for (let i = 0; i < 30; i++) {
    quiet.track(0, pose((sweep += 0.008), 0.01))
    quiet.step(0.08)
  }
  for (let i = 0; i < 30; i++) {
    quiet.track(0, pose((sweep -= 0.02), 0))
    quiet.step(1 / 60)
  }
  // Hand tremor, and a twist or a sub-floor wobble at speed.
  for (let i = 0; i < 60; i++) {
    quiet.track(0, pose(sweep + (i % 2 ? 0.009 : 0), 0.04))
    quiet.step(1 / 60)
  }
  for (let i = 0; i < 30; i++) {
    quiet.track(0, pose(sweep + (i % 2 ? 0.005 : 0), 0.9, 0, Math.sin(i)))
    quiet.step(1 / 60)
  }
  assert.ok(quiet.awaitingServe)
  assert.equal(quiet.drain().filter((e) => e.type === 'swing' || e.type === 'hit').length, 0)
})

test('short low-power forehands and backhands serve and return, including a soft start at contact', () => {
  for (const flick of [0.016, -0.016, 0.03, -0.03]) {
    const g = new Game({ mode: 'singles', humans: new Set([0, 2]), seed: 3 })
    g.track(0, pose(0))
    g.step(1)
    assert.ok(g.awaitingServe)
    g.track(0, pose(flick, 0.04))
    g.step(0.16)
    assert.equal(g.phase, 'flight')
    const events = g.drain()
    assert.equal(events.filter((e) => e.type === 'swing').length, 1)
    assert.equal(events.filter((e) => e.type === 'hit').length, 1)
  }
  for (const sign of [1, -1]) {
    for (const offset of [-0.05, 0, 0.03]) {
      const g = practice()
      g.track(0, pose(0))
      g.step(1)
      g.step(g.contactTime - g.time + offset)
      g.track(0, pose(0))
      g.step(1 / 60)
      g.track(0, pose(0.03 * sign, 0.05))
      g.step(1 / 60)
      g.track(0, pose(0.03 * sign, 0))
      g.step(1)
      assert.equal(g.returns, 1)
    }
    // A soft start that only reaches intent as the ball arrives sweeps its
    // whole measured path and still returns it, exactly once.
    const g = practice()
    g.track(0, pose(0))
    g.step(1)
    g.step(g.contactTime - g.time - 0.02)
    g.track(0, pose(0))
    let sweep = 0
    for (const d of [0.008, 0.01, 0.014, 0.02]) {
      g.step(1 / 60)
      g.track(0, pose((sweep += d * sign), 0.02))
    }
    g.step(1 / 60)
    g.track(0, pose(sweep, 0))
    g.step(1)
    assert.equal(g.returns, 1)
    assert.equal(g.drain().filter((e) => e.type === 'hit').length, 1)
  }
})

test('rapid alternating strokes under lag and jitter register every stroke and hit each ball once', () => {
  // Forehand and backhand halves of six fast samples, each with one sample
  // of backward chatter, streamed at 60Hz for over four seconds.
  const stream: { at: number; pose: ReturnType<typeof pose> }[] = [{ at: 900, pose: pose(-0.39) }]
  let sweep = -0.39
  for (let half = 0; half < 36; half++) {
    const dir = half % 2 ? -1 : 1
    for (let i = 0; i < 6; i++) {
      sweep += dir * 0.13
      stream.push({ at: 0, pose: pose(sweep, 0.55) })
      if (i === 2) stream.push({ at: 0, pose: pose((sweep -= dir * 0.012), 0.3) })
    }
  }
  stream.forEach((s, i) => i && (s.at = 1000 + Math.round(((i - 1) * 1000) / 60)))
  function run(lag: number, jitter: number) {
    const game = practice()
    const net = new Rollback(game, 0)
    const packets = stream
      .map((s, i) => ({ ...s, arrival: s.at + lag + ((i * jitter) % 97) }))
      .sort((a, b) => a.arrival - b.arrival)
    const effects: GameEvent[] = []
    let next = 0
    for (let now = 0; now <= 7000; now += 10) {
      while (next < packets.length && packets[next].arrival <= now) {
        const { pose, at } = packets[next++]
        assert.ok(net.pose(0, pose, at, now))
      }
      effects.push(...net.advance(now))
    }
    const hits = effects.filter((e) => e.type === 'hit').length
    assert.equal(effects.filter((e) => e.type === 'swing').length, 36)
    assert.equal(hits, game.returns)
    assert.ok(hits >= 1)
    return game
  }
  const expected = run(0, 0)
  for (const [lag, jitter] of [
    [150, 0],
    [340, 0],
    [120, 31],
    [200, 53],
  ])
    assert.deepEqual(run(lag, jitter), expected)
})

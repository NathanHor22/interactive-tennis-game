import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { RacketPose } from '../server/protocol.ts'
import { PoseStream, Tracker, neutral, type Reading } from '../src/motion.ts'
import { Game } from '../src/game.ts'

const missing: Reading = { acceleration: null, accelerationIncludingGravity: null, rotationRate: null }
const linear = (x: number): Reading => ({ ...missing, acceleration: { x, y: 0, z: 0 } })
const gravity = (x: number): Reading => ({ ...missing, accelerationIncludingGravity: { x, y: 9.81, z: 0 } })
const gyro = (gamma: number): Reading => ({ ...missing, rotationRate: { alpha: null, beta: null, gamma } })
const upright = (alpha = 0, beta = 90, gamma = 0) => ({ alpha, beta, gamma })

function center(heading = 0) {
  const t = new Tracker()
  t.orientation(upright(heading), 0)
  t.orientation(upright(heading), 300)
  assert.deepEqual(t.sample(300), neutral)
  return t
}

function motionOnly(still: Reading) {
  const t = new Tracker()
  for (let at = 0; at <= 300; at += 20) t.motion(still, at)
  assert.deepEqual(t.sample(300), neutral)
  return t
}

function streamAtRest() {
  const stream = new PoseStream()
  stream.tracker.orientation(upright(), 0)
  stream.tracker.orientation(upright(), 300)
  assert.deepEqual(stream.read(300), { pose: neutral, at: 300 })
  return stream
}

test('the first movement after idle dispatches on that event, even right after an idle heartbeat', () => {
  const stream = streamAtRest()
  assert.deepEqual(stream.read(600), { pose: neutral, at: 600 })
  stream.tracker.orientation(upright(350), 601)
  const update = stream.read(604)!
  assert.equal(update.at, 601)
  assert.ok(update.pose.sweep > 0.2 && update.pose.power > 0)
})

test('a burst sends only its latest pose at the deadline, retaining the original sensor timestamp', () => {
  const stream = streamAtRest()
  stream.tracker.orientation(upright(350), 320)
  assert.ok(stream.read(320)!.pose.sweep > 0)
  for (const [time, heading] of [
    [322, 350],
    [324, 352],
    [330, 8],
  ]) {
    stream.tracker.orientation(upright(heading), time)
    assert.equal(stream.read(time), undefined)
    assert.equal(stream.next, 336)
  }
  stream.tracker.motion(gyro(0), 335)
  const reversed = stream.read(336)!
  assert.equal(reversed.at, 330)
  assert.ok(reversed.pose.sweep < -0.15 && reversed.pose.power > 0)
  const stop = stream.read(stream.next)!
  assert.deepEqual(stop.pose, { ...reversed.pose, power: 0 })
  assert.equal(stream.read(stop.at + 1), undefined)
  assert.equal(stream.next, stop.at + 300)
})

test('paired motion and orientation events do not inject false stops or speed up the stroke', () => {
  const stream = streamAtRest()
  for (let i = 1; i <= 8; i++) {
    const at = 300 + i * 20
    stream.tracker.motion(gyro(100), at - 1)
    assert.equal(stream.read(at - 1), undefined)
    stream.tracker.orientation(upright(2 * i), at)
    const update = stream.read(at)!
    assert.equal(update.at, at)
    assert.ok(Math.abs(update.pose.power - (100 / 44 - 0.35) / 4.6) < 1e-6)
  }
})

test('high-rate sensor bursts stay within the relay budget and deliver the final reading', () => {
  const stream = streamAtRest()
  let count = 0
  for (let time = 301; time <= 1300; time++) {
    stream.tracker.orientation(upright(24 * Math.sin(time / 50)), time)
    if (stream.read(time)) count++
  }
  assert.ok(count >= 58 && count <= 63, 'updates per second: ' + count)
  stream.read(stream.next)
  assert.ok(Math.abs(stream.lastPose.sweep + (24 * Math.sin(1300 / 50)) / 44) < 0.006)
})

test('centering needs steady, usable readings and no calibration swings', () => {
  const t = new Tracker()
  t.motion(missing, 0)
  t.orientation({ alpha: NaN, beta: null, gamma: null }, 0)
  t.motion({ ...missing, acceleration: { x: NaN, y: 0, z: 1 } }, 0)
  assert.equal(t.sample(4000), undefined)
  t.orientation(upright(), 4100)
  t.orientation(upright(12), 4300)
  assert.equal(t.sample(4500), undefined)
  assert.deepEqual(t.sample(4600), neutral)
  t.orientation(upright(12), 4620)
  assert.deepEqual(t.sample(4620), neutral)
})

test('small grip changes during calibration do not create a swing on activation', () => {
  const t = new Tracker()
  t.orientation(upright(), 0)
  t.orientation(upright(2.8), 300)
  assert.deepEqual(t.sample(300), neutral)
  t.orientation(upright(2.8), 325)
  assert.deepEqual(t.sample(325), neutral)
})

test('a held backswing stays where the player left it and reverses on the next sample', () => {
  const t = center()
  t.orientation(upright(338), 325)
  const moving = t.sample(325)!
  assert.ok(Math.abs(moving.sweep - 0.5) < 0.001 && moving.power > 0.5)
  const stationary = { ...moving, power: 0 }
  assert.deepEqual(t.sample(350), stationary)
  for (let time = 400; time <= 2400; time += 50) {
    t.orientation(upright(338), time)
    assert.deepEqual(t.sample(time), stationary)
  }
  t.orientation(upright(350), 2425)
  const reversed = t.sample(2425)!
  assert.ok(reversed.sweep < moving.sweep && reversed.power > 0.5)
  t.orientation(upright(22), 2450)
  assert.ok(t.sample(2450)!.sweep < -0.45)
})

test('a pause in sensor delivery ends power without returning the racket to neutral', () => {
  const t = center(350)
  t.orientation(upright(15), 330)
  const pose = t.sample(330)!
  assert.ok(pose.sweep < -0.5)
  assert.deepEqual(t.sample(5000), { ...pose, power: 0 })
  t.orientation(upright(340), 320)
  assert.deepEqual(t.sample(5100), { ...pose, power: 0 })
})

test('relative orientation crosses north smoothly, and calibration works in either hemisphere', () => {
  for (const offset of [0, 39, 170, 359]) {
    const t = center(offset)
    for (let i = 1; i <= 12; i++) {
      const time = 300 + i * 25
      t.orientation(upright((offset + i) % 360), time)
      const { sweep, power } = t.sample(time)!
      assert.ok(Math.abs(sweep + i / 44) < 0.001)
      assert.ok(power > 0 && power < 0.2)
    }
  }
})

test('pitch changes height and a wrist roll turns the racket face', () => {
  const t = center()
  t.orientation(upright(0, 108), 325)
  const raised = t.sample(325)!
  assert.ok(Math.abs(raised.lift - 0.5) < 0.001)
  assert.ok(Math.abs(raised.sweep) < 0.001)
  t.orientation(upright(0, 72), 350)
  assert.ok(t.sample(350)!.lift < -0.4)
  // Roll around the display normal, represented near the upright Euler singularity.
  t.orientation(upright(90, 70, -90), 375)
  assert.ok(Math.abs(t.sample(375)!.twist) > 0.35)
})

test('faster motion generates more power along exactly the same path', () => {
  const speed = (step: number) => {
    const t = center()
    t.orientation(upright(2), 300 + step)
    return t.sample(300 + step)!
  }
  const slow = speed(50),
    fast = speed(15)
  assert.equal(fast.sweep, slow.sweep)
  assert.ok(fast.power > slow.power + 0.3)
})

test('gyro-only reversals move immediately in either direction and stop without drift', () => {
  for (const hz of [15, 30, 60, 120]) {
    const t = motionOnly(gyro(0))
    const dt = 1000 / hz
    let at = 300
    const turn = (r: number) => {
      for (let i = 0; i < hz / 8; i++) t.motion(gyro(r), (at += dt))
      return t.sample(at)!
    }
    const right = turn(-220)
    assert.ok(right.sweep > 0.5 && right.power > 0.6)
    const stopped = turn(0)
    assert.deepEqual(stopped, { ...right, power: 0 })
    assert.deepEqual(turn(1.1), stopped)
    assert.ok(Math.abs(turn(220).sweep) < 0.01)
    assert.ok(turn(220).sweep < -0.5)
  }
})

test('a delayed gyro sample does not integrate a previous motion across a sleeping tab', () => {
  const t = motionOnly(gyro(0))
  t.motion(gyro(315), 5300)
  assert.deepEqual(t.sample(5300), neutral)
})

test('orientation and simultaneous gyro samples never apply the same turn twice', () => {
  const t = center()
  for (let i = 1; i <= 10; i++) {
    const at = 300 + i * 20
    t.orientation(upright(i * 2), at)
    t.motion(gyro(100), at + 1)
    const pose = t.sample(at + 1)!
    assert.ok(Math.abs(pose.sweep + (i * 2) / 44) < 0.001)
  }
})

test('linear and gravity-only input produce signed translations, stop at rest and remain bounded', () => {
  for (const signal of [linear, gravity]) {
    const t = motionOnly(signal(0))
    for (let i = 1; i <= 5; i++) t.motion(signal(9), 300 + 20 * i)
    const translated = t.sample(400)!
    assert.ok(translated.sweep > 0.15 && translated.power > 0.2)
    for (let at = 420; at <= 800; at += 20) t.motion(signal(0), at)
    assert.deepEqual(t.sample(800), { ...translated, power: 0 })
    for (let at = 820; at <= 1400; at += 20) t.motion(signal(-12), at)
    const pose = t.sample(1400)!
    assert.ok(pose.sweep < -0.5 && pose.sweep >= -1)
  }
})

test('small angular noise and acceleration jitter cannot create phantom swings', () => {
  const t = center()
  for (let i = 1; i <= 1000; i++) {
    const at = 300 + i * 16
    t.orientation(upright(0.08 * Math.cos(i), 90 + 0.07 * Math.sin(i)), at)
    t.motion(linear(0.21 * Math.cos(i)), at)
    assert.deepEqual(t.sample(at), neutral)
  }
})

// Fused sensors: a gyro and an orientation that reports the same wrist path late.
const rates = (beta: number, gamma: number, alpha: number): Reading => ({
  ...missing,
  rotationRate: { alpha, beta, gamma },
})
// An upright phone turned about its screen normal, which only turns the racket face.
const rolled = (r: number) => (r >= 0 ? upright(90, 90 - r, -90) : upright(-90, 90 + r, 90))
type Axis = 'yaw' | 'pitch' | 'roll'
const turned = (axis: Axis, angle: number) =>
  axis === 'yaw' ? upright(angle) : axis === 'pitch' ? upright(0, 90 + angle) : rolled(angle)
const spinning = (axis: Axis, rate: number) =>
  axis === 'yaw' ? rates(0, rate, 0) : axis === 'pitch' ? rates(rate, 0, 0) : rates(0, 0, rate)
// Signed travel of the racket along the axis, in degrees.
const travel = (axis: Axis, p: RacketPose) =>
  axis === 'yaw' ? -p.sweep * 44 : axis === 'pitch' ? p.lift * 36 : -p.twist * 45

function fused(tracker = new Tracker()) {
  for (let at = 0; at <= 300; at += 10) {
    tracker.motion(gyro(0), at)
    if (at % 20 === 0) tracker.orientation(upright(), at)
  }
  return tracker
}

type Event = { at: number; gyro: boolean }
function timeline({ from = 300, to = 900, gyroHz = 125, orientationHz = 60 } = {}) {
  const events: Event[] = []
  for (let at = from + 1000 / gyroHz; at <= to + 1e-9; at += 1000 / gyroHz) events.push({ at, gyro: true })
  for (let at = from + 1000 / orientationHz; at <= to + 1e-9; at += 1000 / orientationHz)
    events.push({ at, gyro: false })
  return events.sort((a, b) => a.at - b.at)
}

/** Feed a wrist path (degrees, 0 until 300 ms) through both sensors and sample after every event. */
function replay(t: Tracker, path: (at: number) => number, axis: Axis = 'yaw', options = {}, delay = 50) {
  let lastGyro = 300
  return timeline(options).map(({ at, gyro }) => {
    if (gyro) {
      t.motion(spinning(axis, (path(at) - path(lastGyro)) / ((at - lastGyro) / 1000)), at)
      lastGyro = at
    } else t.orientation(turned(axis, path(at - delay)), at)
    return { at, gyro, pose: t.sample(at)! }
  })
}

test('gyro moves the first stroke at once, and late orientation neither repeats nor rewinds it', () => {
  for (const axis of ['yaw', 'pitch'] as const)
    for (const sign of [1, -1]) {
      const t = fused()
      assert.deepEqual(t.sample(300), neutral)
      // A 300°/s wrist turn of 30°, reported by orientation 50 ms late.
      const path = (at: number) => sign * Math.min(30, Math.max(0, at - 300) * 0.3)
      const samples = replay(t, path, axis)
      const [first] = samples
      assert.ok(first.gyro && first.at === 308)
      assert.ok(
        Math.abs(travel(axis, first.pose) - sign * 2.4) < 1e-6,
        axis + ' moves on the first gyro reading',
      )
      assert.ok(first.pose.power > 0.5)
      let reached = 0
      for (const { at, pose } of samples) {
        const progress = sign * travel(axis, pose)
        assert.ok(progress >= reached - 1e-9, `${axis} ${sign} rewound at ${at}`)
        assert.ok(progress <= 30 + 1e-6, `${axis} ${sign} overshot at ${at}`)
        reached = progress
      }
      assert.ok(Math.abs(reached - 30) < 1e-6, 'late orientation adds nothing: ' + reached)
    }
})

test('rapid wrist flicks reverse on the first gyro reading of every turn in both directions', () => {
  for (const sign of [1, -1])
    for (const delay of [0, 40, 90]) {
      const t = fused()
      t.sample(300)
      // Four 64 ms flicks of 16° at 250°/s, alternating, then still.
      const path = (at: number) => {
        const leg = Math.floor((at - 300) / 64)
        if (at <= 300 || leg >= 4) return 0
        const into = at - 300 - 64 * leg
        return sign * 0.25 * (leg % 2 ? 64 - into : into)
      }
      const samples = replay(t, path, 'yaw', {}, delay)
      for (let leg = 0; leg < 4; leg++) {
        const direction = sign * (leg % 2 ? -1 : 1)
        const start = 300 + 64 * leg
        const inside = samples.filter((s) => s.at > start && s.at <= start + 64)
        const firstGyro = inside.findIndex((s) => s.gyro)
        const before = samples[samples.indexOf(inside[firstGyro]) - 1]?.pose ?? neutral
        const turn = inside[firstGyro].pose
        assert.ok(
          direction * (travel('yaw', turn) - travel('yaw', before)) > 1.9,
          `leg ${leg} delay ${delay}`,
        )
        assert.ok(turn.power > 0.5, `leg ${leg} delay ${delay} has power`)
        // Nothing within the flick moves the racket back the way it came.
        let last = travel('yaw', before)
        for (const { at, pose } of inside) {
          assert.ok(direction * (travel('yaw', pose) - last) >= -1e-9, `leg ${leg} delay ${delay} at ${at}`)
          last = travel('yaw', pose)
        }
      }
      assert.ok(Math.abs(travel('yaw', samples.at(-1)!.pose)) < 1e-6, 'settles where the hand stopped')
    }
})

test('a gentle flick has power on its first reading from either sensor', () => {
  for (const hz of [60, 100]) {
    const t = motionOnly(gyro(0))
    t.motion(gyro(-70), 300 + 1000 / hz)
    const pose = t.sample(300 + 1000 / hz)!
    assert.ok(pose.sweep > 0 && pose.power > 0, 'gyro at ' + hz + ' Hz')
  }
  const t = center()
  t.orientation(upright(-70 / 60), 300 + 1000 / 60)
  assert.ok(t.sample(317)!.power > 0, 'orientation alone')
  const both = fused()
  both.sample(300)
  const [first] = replay(both, (at) => -0.07 * Math.max(0, at - 300), 'yaw', { gyroHz: 60, to: 400 })
  assert.ok(first.gyro && first.pose.sweep > 0 && first.pose.power > 0, 'fused')
})

test('tremor and a pure twist of the racket face never carry hitting power', () => {
  for (const axis of ['yaw', 'pitch'] as const) {
    const t = fused()
    t.sample(300)
    // 0.3° physiological tremor at 9 Hz, with accelerometer jitter.
    const path = (at: number) => (at <= 300 ? 0 : 0.3 * Math.sin((2 * Math.PI * 9 * (at - 300)) / 1000))
    for (const { at, pose } of replay(t, path, axis, { to: 2300 }, 20)) {
      t.motion(linear(0.4 * Math.sin(at)), at + 0.5)
      assert.equal(pose.power, 0, `${axis} tremor at ${at}`)
      assert.ok(Math.abs(travel(axis, pose)) < 0.5)
    }
  }
  // A fast 25° roll of the face, from fused sensors and from a gyro alone.
  const t = fused()
  t.sample(300)
  const roll = replay(t, (at) => Math.min(25, Math.max(0, at - 300) * 0.3), 'roll', {}, 30)
  assert.ok(roll.every(({ pose }) => pose.power === 0))
  assert.ok(Math.abs(roll.at(-1)!.pose.twist + 25 / 45) < 1e-6)
  const g = motionOnly(gyro(0))
  for (let at = 316; at <= 400; at += 16) g.motion(rates(0, 0, 300), at)
  const face = g.sample(400)!
  assert.ok(face.twist < -0.4 && face.power === 0)
})

test('translation is read in the calibrated grip, so a turned phone still rises when raised', () => {
  for (const sign of [1, -1]) {
    const t = center()
    t.orientation(rolled(40 * sign), 320)
    const held = t.sample(320)!
    for (let at = 340; at <= 440; at += 20) {
      t.orientation(rolled(40 * sign), at)
      t.motion(linear(9), at)
    }
    const raised = t.sample(440)!
    // Device x points 40° up from the player's sideways axis after the roll.
    assert.ok(sign * (raised.lift - held.lift) > 0.1 && raised.sweep > held.sweep)
    assert.ok(raised.power > 0)
  }
})

test('slow drift between gyro and orientation settles at rest without power or a jump', () => {
  const t = fused()
  t.sample(300)
  // This gyro reads 10% high, so its stroke goes past the orientation.
  let at = 300
  for (; at < 400; at += 8) t.motion(gyro(-330), at + 8)
  for (let o = 316; o <= 400; o += 16) t.orientation(upright(-Math.min(30, (o - 300) * 0.3)), o)
  const stroke = t.sample(400)!
  assert.ok(stroke.sweep > 30 / 44 && stroke.power > 0)
  let last = stroke.sweep
  for (at = 408; at <= 1200; at += 8) {
    t.motion(gyro(0), at)
    if (at % 16 === 0) t.orientation(upright(-30), at)
    const pose = t.sample(at)!
    assert.equal(pose.power, 0)
    assert.ok(pose.sweep <= last + 1e-9 && last - pose.sweep < 0.02, 'eases back at ' + at)
    last = pose.sweep
  }
  assert.ok(Math.abs(last - 30 / 44) < 1e-6)
})

test('a fused stroke dispatches on its first gyro reading, and a reversal may use the next slot early', () => {
  const stream = new PoseStream()
  fused(stream.tracker)
  assert.deepEqual(stream.read(300), { pose: neutral, at: 300 })
  const sent: { pose: RacketPose; at: number; now: number }[] = []
  const feed = (rate: number, at: number) => {
    stream.tracker.motion(gyro(rate), at)
    const update = stream.read(at)
    if (update) sent.push({ ...update, now: at })
    return update
  }
  const forehand = feed(-250, 308)!
  assert.ok(forehand.at === 308 && forehand.pose.sweep > 0 && forehand.pose.power > 0)
  // The wrist turns back at 312, too soon after the last send to dispatch.
  assert.equal(feed(250, 312), undefined)
  assert.equal(stream.next, 324)
  // Once the racket is behind the forehand it was last shown at, the reversal
  // takes the next slot 4 ms early, with its own sensor timestamp.
  const backhand = feed(250, 320)!
  assert.equal(backhand.at, 320)
  assert.ok(backhand.pose.sweep < forehand.pose.sweep && backhand.pose.power > 0)
  // The early send borrowed that slot, so the next one is no sooner.
  assert.equal(feed(250, 336), undefined)
  assert.equal(stream.next, 340)
  // An orientation reading of the earlier forehand doesn't send it again.
  stream.tracker.orientation(upright(-2), 337)
  assert.equal(stream.read(337), undefined)
  assert.ok(feed(250, 340)!.pose.sweep < backhand.pose.sweep)
  // Continuing in the same direction is not urgent.
  assert.equal(feed(250, 352), undefined)
  // A turn that is still ahead of the last send isn't sent early: the display
  // would read it as more forehand. It goes out once it is behind that send.
  const tight = new PoseStream()
  fused(tight.tracker)
  tight.read(300)
  const turn = (rate: number, at: number) => {
    tight.tracker.motion(gyro(rate), at)
    return tight.read(at)
  }
  const ahead = turn(-250, 308)!
  assert.equal(turn(-250, 316), undefined)
  assert.equal(turn(250, 320), undefined)
  assert.equal(turn(250, 324), undefined)
  const behind = turn(250, 328)!
  assert.ok(behind.at === 328 && behind.pose.sweep < ahead.pose.sweep && behind.pose.power > 0)
  // After a powerless creep, the start of a real stroke is urgent too.
  const calm = new PoseStream()
  fused(calm.tracker)
  calm.read(300)
  calm.tracker.motion(gyro(-34), 310)
  const creep = calm.read(310)!
  assert.ok(creep.pose.sweep > 0 && creep.pose.power === 0)
  calm.tracker.motion(gyro(-300), 322)
  const swing = calm.read(322)!
  assert.ok(swing.at === 322 && swing.pose.power > 0)
})

test('wide forehands and backhands track the pullback without firing a second stroke', () => {
  for (const sign of [-1, 1]) {
    for (const extent of [44, 60, 80, 100]) {
      const stream = streamAtRest()
      const game = new Game({ mode: 'practice', humans: new Set([0]) })
      game.track(0, neutral)
      let time = 300
      const strokes: number[] = []
      function turn(degrees: number) {
        time += 16
        game.step(0.016)
        stream.tracker.orientation(upright(degrees * sign), time)
        const update = stream.read(time)
        if (update) game.track(0, update.pose)
        for (const event of game.drain()) if (event.type === 'swing') strokes.push(time)
        return update?.pose
      }
      for (let angle = 4; angle <= extent; angle += 4) turn(angle)
      assert.ok(Math.abs(stream.lastPose.sweep + sign) < 1e-9)
      const backhand = turn(extent - 4)!
      assert.ok(Math.abs(backhand.sweep) < 1 && backhand.power > 0)
      for (let angle = extent - 8; angle >= 0; angle -= 4) turn(angle)
      assert.deepEqual(strokes, [316])
      assert.ok(Math.abs(stream.lastPose.sweep) < 0.001)
      // The opposite side should retain the original sensitivity.
      assert.ok(Math.abs(turn(-22)!.sweep - sign * 0.5) < 0.001)
      assert.deepEqual(strokes, [316, time])
    }
  }
})

test('fused high-rate flicks stay within the relay budget', () => {
  const stream = new PoseStream()
  fused(stream.tracker)
  stream.read(300)
  let count = 0
  let lastMove = -Infinity
  let gap = Infinity
  for (let at = 302; at <= 1300; at += 2) {
    // 500 Hz gyro, flicking direction every 18 ms; orientation 60 Hz, 40 ms late.
    stream.tracker.motion(gyro(Math.floor((at - 300) / 18) % 2 ? 400 : -400), at)
    if (at % 16 === 0) stream.tracker.orientation(upright(0), at)
    const update = stream.read(at)
    if (!update) continue
    count++
    if (update.pose.sweep !== undefined && update.at === at) {
      gap = Math.min(gap, at - lastMove)
      lastMove = at
    }
  }
  assert.ok(count <= 63, 'updates per second: ' + count)
  assert.ok(gap >= 16 - 5, 'closest updates: ' + gap)
})

test('both sides serve and return with the phone flat, banked, tilted forward or upright', () => {
  for (const beta of [-35, -15, 0, 5, 25, 45, 90]) {
    for (const gamma of [-60, 0, 35]) {
      for (const direction of [-1, 1]) {
        const stream = new PoseStream()
        const sample = (at: number, angle: number) => {
          stream.tracker.orientation({ alpha: (352 + angle + 360) % 360, beta, gamma }, at)
          return stream.read(at)?.pose
        }
        sample(0, 0)
        const still = sample(300, 0)!
        const stroke = sample(316, direction * 8)!
        assert.ok(stroke.power > 0.9, 'first moving sample has power')
        assert.ok(Math.abs(stroke.sweep + (direction * 8) / 44) < 1e-6)
        assert.ok(Math.hypot(stroke.twist, stroke.lift) < 1e-6)
        for (const mode of ['singles', 'practice'] as const) {
          const game = new Game({ mode, humans: new Set([0]), seed: 7 })
          game.track(0, still)
          game.step(1)
          if (mode === 'practice') game.step(game.contactTime - game.time)
          game.track(0, stroke)
          if (mode === 'singles') game.step(0.16)
          const events = game.drain()
          assert.equal(events.filter((e) => e.type === 'swing').length, 1)
          assert.equal(events.filter((e) => e.type === 'hit').length, 1)
          if (mode === 'practice') assert.equal(Math.sign(game.bounce!.x), -direction)
        }
      }
    }
  }
})

test('a flat grip tracks fast gyroscope reversals before delayed heading and separates handle twist', () => {
  for (const sign of [1, -1]) {
    const stream = new PoseStream()
    const t = stream.tracker
    for (let at = 0; at <= 320; at += 16) {
      t.orientation({ alpha: 0, beta: 0, gamma: 0 }, at)
      t.motion(rates(0, 0, 0), at)
      stream.read(at)
    }
    const game = new Game({ mode: 'practice', humans: new Set([0]) })
    game.track(0, neutral)
    const headings = [0, 0, 0]
    let angle = 0
    for (let i = 1; i <= 24; i++) {
      const at = 320 + i * 16
      const dir = (i - 1) % 8 < 4 ? sign : -sign
      angle += 8 * dir
      headings.push(angle)
      // Screen normal is vertical. The orientation sensor is 48ms behind.
      t.motion(rates(0, 0, dir * 500), at)
      const pose = stream.read(at)!.pose
      assert.ok(Math.abs(pose.sweep + angle / 44) < 1e-6)
      assert.ok(pose.power > 0.9)
      game.step(0.016)
      game.track(0, pose)
      t.orientation({ alpha: headings[i - 1], beta: 0, gamma: 0 }, at)
      assert.equal(stream.read(at), undefined)
    }
    // The three outward flicks are swings. All three returns to the
    // original grip still track on the phone but trigger no extra shot.
    assert.equal(game.drain().filter((e) => e.type === 'swing').length, 3)
    const face = new Tracker()
    face.orientation({ alpha: 0, beta: 0, gamma: 0 }, 0)
    face.orientation({ alpha: 0, beta: 0, gamma: 0 }, 300)
    face.sample(300)
    face.orientation({ alpha: 0, beta: 0, gamma: 30 * sign }, 316)
    const twist = face.sample(316)!
    assert.ok(Math.abs(twist.twist) > 0.5)
    assert.equal(twist.power, 0)
    assert.ok(Math.abs(twist.sweep) < 0.001)
  }
})

test('gravity-only calibration identifies the vertical axis for a screen-up grip', () => {
  for (const gravitySign of [-1, 1]) {
    for (const dir of [-1, 1]) {
      const resting = {
        ...rates(0, 0, 0),
        accelerationIncludingGravity: { x: 0, y: 0, z: gravitySign * 9.81 },
      }
      const t = motionOnly(resting)
      t.motion(rates(0, 0, dir * 300), 316)
      const pose = t.sample(316)!
      assert.equal(Math.sign(pose.sweep), -dir)
      assert.ok(pose.power > 0.9)
    }
  }
})

test('rolling the handle or pushing forward cannot cancel one side of a forehand and backhand pair', () => {
  for (const sign of [-1, 1]) {
    const t = new Tracker()
    t.orientation({ alpha: 0, beta: 0, gamma: 0 }, 0)
    t.orientation({ alpha: 0, beta: 0, gamma: 0 }, 300)
    t.sample(300)
    // Swing left or right while rotating the racket face in the same direction each time.
    t.orientation({ alpha: sign * 18, beta: 0, gamma: 25 }, 332)
    const turned = t.sample(332)!
    assert.ok(-sign * turned.sweep > 0.35 && turned.twist > 0.45 && turned.power > 0.9)

    const push = motionOnly(linear(0))
    // Identical forward acceleration used to cancel one direction of travel.
    for (const at of [320, 340, 360]) {
      push.motion({ ...missing, acceleration: { x: sign * 9, y: 0, z: -20 } }, at)
    }
    const moved = push.sample(360)!
    assert.ok(sign * moved.sweep > 0.08 && moved.power > 0)
  }
})

test('a straight pull towards the body stays quiet until the forward block starts', () => {
  for (const beta of [0, 90]) {
    const t = new Tracker()
    for (let at = 0; at <= 300; at += 20) {
      t.orientation({ alpha: 0, beta, gamma: 0 }, at)
      t.motion(linear(0), at)
    }
    const motion = (at: number, amount: number) => {
      const acceleration = beta ? { x: 0, y: 0, z: amount } : { x: 0, y: -amount, z: 0 }
      t.motion({ ...missing, acceleration }, at)
      return t.sample(at)!
    }
    t.sample(300)
    for (let at = 320; at <= 400; at += 20) assert.equal(motion(at, 11).power, 0)
    assert.ok(motion(420, -11).power > 0)
  }
})

test('a forward block without wrist rotation returns a close ball with either grip', () => {
  for (const beta of [0, 90]) {
    const t = new Tracker()
    for (let at = 0; at <= 300; at += 20) {
      t.orientation({ alpha: 0, beta, gamma: 0 }, at)
      t.motion(linear(0), at)
    }
    const game = new Game({ mode: 'practice', humans: new Set([0]) })
    game.track(0, t.sample(300)!)
    game.step(1)
    game.step(game.contactTime - game.time)
    const push = beta ? { x: 0, y: 0, z: -10 } : { x: 0, y: 10, z: 0 }
    t.motion({ ...missing, acceleration: push }, 320)
    const block = t.sample(320)!
    assert.ok(block.power > 0 && Math.abs(block.sweep) < 0.001)
    game.track(0, block)
    assert.equal(game.returns, 1)
  }
})

test('a fast cross-body sweep between samples can travel more than 90 degrees in either direction', () => {
  for (const sign of [-1, 1]) {
    const t = center()
    t.orientation(upright(-55 * sign), 340)
    t.sample(340)
    t.orientation(upright(55 * sign), 430)
    const change = t.sample(430)!
    assert.ok(change.power > 0.9 && Math.sign(change.sweep) === -sign)
    t.orientation(upright(-55 * sign), 2000)
    assert.equal(t.sample(2000)!.power, 0)
  }
})

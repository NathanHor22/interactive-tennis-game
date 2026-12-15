import type { RacketPose } from '../server/protocol'

type Vec = { x: number | null; y: number | null; z: number | null }
type Angles = { alpha: number | null; beta: number | null; gamma: number | null }
export type Reading = {
  acceleration: Vec | null
  accelerationIncludingGravity: Vec | null
  rotationRate: Angles | null
}
type Rotation = [x: number, y: number, z: number, w: number]
const limit = (value: number, max = 1) => Math.max(-max, Math.min(max, value))
const valid = (v: Vec | null): v is { x: number; y: number; z: number } =>
  !!v && [v.x, v.y, v.z].every(Number.isFinite)
const axis = (n: number | null) => (Number.isFinite(n) ? n! : 0)
const rad = Math.PI / 180
const still: Rotation = [0, 0, 0, 1]

// Browser orientation is an intrinsic Z-X-Y rotation. Relative quaternions
// avoid heading wrap and the Euler-angle flip near an upright phone.
function orientation(e: Angles): Rotation {
  const [a, b, g] = [e.alpha, e.beta, e.gamma].map((angle) => (axis(angle) * rad) / 2)
  const sa = Math.sin(a),
    sb = Math.sin(b),
    sg = Math.sin(g)
  const ca = Math.cos(a),
    cb = Math.cos(b),
    cg = Math.cos(g)
  return [
    ca * sb * cg - sa * cb * sg,
    ca * cb * sg + sa * sb * cg,
    sa * cb * cg + ca * sb * sg,
    ca * cb * cg - sa * sb * sg,
  ]
}

/** The current grip in the player's calibrated frame. */
function local([a, b, c, d]: Rotation, [i, j, k, l]: Rotation): Rotation {
  return [
    d * i - a * l - b * k + c * j,
    d * j - b * l - c * i + a * k,
    d * k - c * l - a * j + b * i,
    d * l + a * i + b * j + c * k,
  ]
}

// Rotation vector in degrees.
function degrees([x, y, z, w]: Rotation) {
  const length = Math.hypot(x, y, z)
  const scale = length < 1e-8 ? 0 : ((w < 0 ? -2 : 2) * Math.atan2(length, Math.abs(w))) / (rad * length)
  return [x * scale, y * scale, z * scale]
}

// Device-frame readings (rates, acceleration) expressed in the calibrated grip.
function rotate([x, y, z, w]: Rotation, [a, b, c]: number[]) {
  const tx = 2 * (y * c - z * b),
    ty = 2 * (z * a - x * c),
    tz = 2 * (x * b - y * a)
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// Build a level frame in the phone's resting grip once per calibration.
// A turn around world up is a sweep even with the display facing the sky.
// The top edge points down the court. Near vertical its horizontal projection
// vanishes, so use the short edge as the right axis instead.
function courtFrame(reference?: Rotation, gravity?: number[]) {
  let up = [0, 1, 0]
  if (reference) {
    up = rotate(local(reference, still), [0, 0, 1])
  } else if (gravity) {
    // Motion-only browsers can use either sign for gravity. Assume a resting
    // grip with the screen up or the top edge raised.
    const vertical = Math.abs(gravity[1]) > Math.abs(gravity[2]) ? gravity[1] : gravity[2]
    const length = Math.hypot(...gravity)
    if (length > 6 && length < 14) up = gravity.map((n) => (vertical < 0 ? -n : n) / length)
  }
  const [x, y, z] = up
  const side = Math.hypot(x, z) > 0.3 ? [z, 0, -x] : [1 - x * x, -x * y, -x * z]
  const length = Math.hypot(...side)
  const right = side.map((n) => n / length)
  const [a, b, c] = right
  const back = [b * z - c * y, c * x - a * z, a * y - b * x]
  return (v: number[]) => [dot(right, v), dot(up, v), dot(back, v)]
}

export const neutral: RacketPose = { sweep: 0, lift: 0, twist: 0, power: 0 }

const GYRO = 0
const ABSOLUTE = 1
type Credit = { from: typeof GYRO | typeof ABSOLUTE; amount: number; at: number }

const NOISE = 3 // deg/s below which a gyro axis is ignored
const QUIET = 10 // deg/s below which the hand counts as still
const SETTLE = 80 // ms of a still gyro before orientation may correct the pose
const FRESH = 120 // ms a gyro reading describes the current motion
const CONFIRM = 220 // ms the slower sensor has to report the same turn
const CORRECT = 30 // deg/s of drift correction, far below hitting speed
const STEP = 0.006 // smallest pose change worth sending
const TRAVEL = 0.01 // net stroke travel before power, rejects tremor
const ONSET = 0.8 // pose units per second before power, rejects tremor

// A wrist can turn farther than the arm can reach. Remember the furthest
// point on this side of centre so the very first movement back comes off
// the edge, even after a long backswing. Crossing neutral restores 1:1 travel.
function reach(value: number, previous: number) {
  if (Math.abs(value) < STEP) return 1
  const side = Math.sign(value)
  return side * Math.max(1, Math.abs(value), side * previous)
}

/** A pose always comes from the sensors. With no input, its position stays fixed.
 *
 * Gyro rates move the racket the moment they arrive. Fused orientation, which
 * often lags, first confirms that same travel and only moves the racket by what
 * the gyro has not already reported, and vice versa. Each sensor keeps the
 * unconfirmed path in order, so a late orientation reading that still shows a
 * forward stroke cannot undo a reversal the gyro already reported. Once the
 * hand is still, the pose eases onto the absolute orientation without power. */
export class Tracker {
  private reference?: Rotation
  private settledGrip?: Rotation
  private grip = still
  private toCourt = courtFrame()
  private angle = [0, 0, 0]
  private absolute?: number[]
  private credit: Credit[][] = [[], [], []]
  private shift = [0, 0]
  private sweepRange = 1
  private liftRange = 1
  private position = { sweep: 0, lift: 0, twist: 0 }
  private velocity = [0, 0]
  private depthMotion = false
  private gravity?: number[]
  private lastOrientation = -Infinity
  private lastMotion = -Infinity
  private gyroAt = -Infinity
  private activeAt = -Infinity
  private steadySince = Infinity
  private previous = neutral
  private anchor = neutral
  private heading = [0, 0]
  private emittedAt = -Infinity
  private peak = 0
  sampledAt = -Infinity
  private ready = false

  orientation(e: Angles, at: number) {
    if (
      !Number.isFinite(at) ||
      at < this.lastOrientation ||
      ![e.alpha, e.beta, e.gamma].some(Number.isFinite)
    )
      return
    const q = orientation(e)
    this.reference ??= q
    const elapsed = at - this.lastOrientation
    this.lastOrientation = at
    if (!this.ready) {
      const angle = degrees(local(this.reference, q))
      this.settledGrip = q
      if (Math.hypot(...angle) > 3) {
        this.reference = q
        this.steadySince = at
      }
      this.steadySince = Math.min(this.steadySince, at)
      this.sampledAt = Math.max(this.sampledAt, at)
      return
    }
    this.grip = local(this.reference, q)
    const next = this.toCourt(degrees(this.grip))
    const last = this.absolute ?? next
    this.absolute = next
    const before = this.angle.slice()
    const step = next.map((n, i) => n - last[i])
    if (Math.hypot(...step) > 180 || (elapsed > 140 && Math.hypot(...step) > 90)) {
      // A flip at half a turn, or a large jump after sensor sleep, isn't a
      // measured swing. A fast stroke can cross 90 degrees between readings.
      this.angle = next.slice()
      this.forget()
    } else {
      // Late orientation keeps catching up after the gyro stops. It only takes
      // over once it is still too, or when there is no live gyro at all.
      const dt = Math.min(65, Math.max(5, elapsed)) / 1000
      const calm = Math.hypot(...step) / dt < QUIET
      const settled = at - this.gyroAt > FRESH || (at - this.activeAt >= SETTLE && calm)
      if (settled) this.forget()
      const applied = step.map((n, i) => this.apply(i, n, ABSOLUTE, at, at - elapsed))
      this.observe(applied[0], applied[1], dt)
      if (settled) {
        const error = this.angle.map((n, i) => n - next[i])
        const size = Math.hypot(...error)
        const room = CORRECT * dt
        if (size > 0.01) this.angle = this.angle.map((n, i) => n - error[i] * Math.min(1, room / size))
      }
    }
    if (this.angle.some((n, i) => Math.abs(n - before[i]) > 1e-9)) this.project(at)
  }

  motion(e: Reading, at: number) {
    if (!Number.isFinite(at) || at < this.lastMotion) return
    const gyro = e.rotationRate
    const rotation = gyro ? [gyro.beta, gyro.gamma, gyro.alpha] : [null, null, null]
    const hasRates = rotation.some(Number.isFinite)
    const g = e.accelerationIncludingGravity
    const hasGravity = valid(g) && Math.hypot(g.x, g.y, g.z) > 0
    if (!hasRates && !valid(e.acceleration) && !hasGravity) return
    // A repeated timestamp carries no new interval to integrate over.
    if (at === this.lastMotion) return
    const dt = (at - this.lastMotion) / 1000
    this.lastMotion = at
    const rates = rotation.map(axis)
    const spin = Math.hypot(...rates)
    if (hasRates) this.gyroAt = at
    if (spin > QUIET) this.activeAt = at
    // Some devices only expose acceleration including gravity. Track slow
    // changes of grip separately from the acceleration of a short stroke.
    let acceleration = valid(e.acceleration)
      ? [e.acceleration.x, e.acceleration.y, e.acceleration.z]
      : [0, 0, 0]
    if (hasGravity && (!this.ready || !Math.hypot(...acceleration))) {
      const sample = [g.x, g.y, g.z]
      if (!this.gravity || dt > 0.14 || Math.abs(Math.hypot(...sample) - 9.81) < 0.35)
        this.gravity = sample.slice()
      const base = this.gravity
      const difference = sample.map((n, i) => n - base[i])
      if (!Math.hypot(...acceleration)) acceleration = difference
      for (let i = 0; i < 3; i++) base[i] += difference[i] * Math.min(0.12, dt * 3)
    }
    if (!this.ready) {
      this.steadySince = spin > 18 || Math.hypot(...acceleration) > 1.8 ? at : Math.min(this.steadySince, at)
      this.sampledAt = Math.max(this.sampledAt, at)
      return
    }
    // Never advance an old rate or velocity over a sensor dropout.
    if (dt > 0.14) {
      this.velocity = [0, 0]
      return
    }
    const before = [...this.angle, ...this.shift]
    // Integrate only signed rates above the noise floor, in the calibrated grip.
    const turn = this.toCourt(rotate(this.grip, rates)).map((n) => (Math.abs(n) > NOISE ? n : 0))
    turn.forEach((n, i) => {
      if (!n) return
      if (this.absolute) this.apply(i, n * dt, GYRO, at, at - dt * 1000)
      else this.angle[i] = limit(this.angle[i] + n * dt, 75)
    })
    // Approximate short translations for swings with little wrist rotation.
    // Zero velocity at rest and cap travel to keep accelerometer drift bounded.
    const [x, y, z] = this.toCourt(rotate(this.grip, acceleration))
    // Forward acceleration is common on both strokes. Adding it to one side
    // can cancel a left swing and exaggerate an identical right swing. A
    // straight punch with very little rotation is a block. Map that gesture
    // to the lift channel only when depth dominates the other two axes.
    const block = valid(e.acceleration) && Math.abs(z) > Math.max(4, 2 * Math.hypot(x, y))
    // Pulling the handle toward the body winds up a block. Keep measuring
    // the movement so the next forward push can register immediately.
    if (block && z < 0 && this.depthMotion && this.velocity[1] < 0) this.velocity[1] = 0
    this.depthMotion = block
    for (const [i, force] of [x, block ? -z : y].entries()) {
      this.velocity[i] =
        Math.abs(force) < 0.8 || spin > 65 ? 0 : limit(this.velocity[i] * Math.exp(-dt * 4) + force * dt, 2.1)
      this.shift[i] = limit(this.shift[i] + (this.velocity[i] * dt) / 0.18, 0.84)
    }
    this.observe(turn[0] * dt, turn[1] * dt, dt)
    if ([...this.angle, ...this.shift].some((n, i) => Math.abs(n - before[i]) > 1e-9)) this.project(at)
  }

  /** Move one axis by a sensor's increment, less any travel the other sensor
   * already applied. Returns the amount the racket actually moved. */
  private apply(i: number, amount: number, from: Credit['from'], at: number, since: number) {
    const queue = this.credit[i]
    while (queue.length && at - queue[0].at > CONFIRM) queue.shift()
    let rest = amount
    while (rest && queue.length && queue[0].from !== from) {
      const head = queue[0]
      if (Math.sign(head.amount) !== Math.sign(rest)) {
        // The other sensor's next pending travel runs the other way. Lagging
        // orientation that disagrees with the gyro only adds to what it must
        // still confirm; it never reverses the racket ahead of the gyro.
        const later = queue.findIndex((c) => Math.sign(c.amount) === Math.sign(rest))
        if (later < 0 && from === ABSOLUTE) {
          head.amount -= rest
          return 0
        }
        // Otherwise this reading has already passed that travel: a late view
        // of a reversal, or a gyro reversal over an interval that includes the
        // orientation's latest step. Older orientation leads are dropped
        // without moving the racket and settle at rest.
        for (const c of queue.splice(0, later < 0 ? queue.length : later))
          if (from === ABSOLUTE || c.at >= since) rest -= c.amount
        continue
      }
      const used = Math.sign(rest) * Math.min(Math.abs(rest), Math.abs(head.amount))
      head.amount -= used
      rest -= used
      if (Math.abs(head.amount) < 1e-9) queue.shift()
    }
    if (Math.abs(rest) < 1e-12) return 0
    queue.push({ from, amount: rest, at })
    if (queue.length > 64) queue.shift()
    this.angle[i] += rest
    return rest
  }

  private forget() {
    for (const queue of this.credit) queue.length = 0
  }

  // Racket speed of a reading in pose units per second. A pure twist of the
  // face (roll) never contributes, so turning the wrist alone can't hit.
  private observe(pitch: number, yaw: number, dt: number) {
    if (!(dt > 0)) return
    const sweep = this.velocity[0] / 0.18 - yaw / dt / 44
    const vertical = this.depthMotion ? Math.max(0, this.velocity[1]) : this.velocity[1]
    const lift = vertical / 0.18 + pitch / dt / 36
    this.peak = Math.max(this.peak, Math.hypot(sweep, lift))
  }

  private project(at: number) {
    const [pitch, yaw, roll] = this.angle
    const sweep = this.shift[0] - yaw / 44
    const lift = this.shift[1] + pitch / 36
    this.sweepRange = reach(sweep, this.sweepRange)
    this.liftRange = reach(lift, this.liftRange)
    this.position = {
      sweep: sweep / Math.abs(this.sweepRange),
      lift: lift / Math.abs(this.liftRange),
      twist: limit(-roll / 45),
    }
    this.sampledAt = Math.max(this.sampledAt, at)
  }

  // Power needs a real stroke: enough speed and travel since the stroke began
  // or last reversed. Tremor keeps reversing within a hair of where it began.
  private assess(pose: Omit<RacketPose, 'power'>) {
    const previous = this.previous
    const move = [pose.sweep - previous.sweep, pose.lift - previous.lift]
    const distance = Math.hypot(move[0], move[1], (pose.twist - previous.twist) * 0.55)
    const reversed = move[0] * this.heading[0] + move[1] * this.heading[1] < 0
    const anchor = reversed || this.sampledAt - this.emittedAt > 120 ? previous : this.anchor
    const travel = Math.hypot(pose.sweep - anchor.sweep, pose.lift - anchor.lift)
    const power =
      travel < TRAVEL || this.peak < ONSET ? 0 : Math.max(0, Math.min(1, (this.peak - 0.35) / 4.6))
    return { move, distance, reversed, anchor, power }
  }

  /** True when the latest readings begin a stroke or reverse it, and are worth
   * sending before the regular send interval. Doesn't change the tracker. */
  urgent() {
    if (!this.ready) return false
    const { distance, reversed, power } = this.assess(this.position)
    return distance >= STEP && power > 0 && (reversed || !this.previous.power)
  }

  /** Sample at the network frame rate. Power measures the sensors' speed since
   * the last sample, so a held angle or stale sensor can never keep hitting balls. */
  sample(now: number): RacketPose | undefined {
    if (!Number.isFinite(now)) return
    if (!this.ready) {
      if (now - this.steadySince < 300) return
      // The hand can settle by a degree or two while centering. Capture its
      // final resting angle so that first live sample cannot launch a serve.
      this.reference = this.settledGrip
      this.toCourt = courtFrame(this.reference, this.gravity)
      if (this.reference) this.absolute = [0, 0, 0]
      this.peak = 0
      this.ready = true
    }
    const pose = this.position
    const { move, distance, anchor, power } = this.assess(pose)
    this.peak = 0
    if (distance < STEP) {
      if (this.previous.power) this.previous = { ...this.previous, power: 0 }
    } else {
      this.anchor = anchor
      this.heading = move
      this.emittedAt = this.sampledAt
      this.previous = { ...pose, power }
    }
    return this.previous
  }
}

// Leading edge on sensor delivery, with a single pending update for faster
// sensors. A 16 ms average leaves room for control messages under the relay's
// 80-message limit. A stroke's onset or reversal may use the next slot up to
// 5 ms early. Heartbeats and stop packets never block a new stroke.
const SEND_INTERVAL = 16
const EARLY = 5
const STOP_AFTER = 36
const HEARTBEAT = 300

export class PoseStream {
  readonly tracker = new Tracker()
  private due = -Infinity
  private sentAt = -Infinity
  lastPose = neutral
  next = Infinity

  read(now: number) {
    this.next = this.due
    if (now < this.due && (now < this.due - EARLY || !this.tracker.urgent())) return
    const pose = this.tracker.sample(now)
    if (!pose) {
      this.next = now + HEARTBEAT
      return
    }
    const last = this.lastPose
    const moved = pose.sweep !== last.sweep || pose.lift !== last.lift || pose.twist !== last.twist
    if (moved) this.due = Math.max(this.due, now) + SEND_INTERVAL
    else {
      // A second sensor event can arrive before the next orientation. Don't
      // send a false stop in that gap. Position itself is never extrapolated.
      this.next = this.sentAt + (last.power ? STOP_AFTER : HEARTBEAT)
      if (now < this.next) return
    }
    this.sentAt = now
    this.lastPose = pose
    this.next = now + (pose.power ? STOP_AFTER : HEARTBEAT)
    return { pose, at: moved ? this.tracker.sampledAt : now }
  }
}

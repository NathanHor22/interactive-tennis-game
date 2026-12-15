import { DRIVE, strings, strokeKey, type Shot, type StrokePose } from './strokes'
import { newPath, pullingBack } from './recovery'
import { opponent, targetFor, tourReturn, tourServe, type Legend } from './tour-ai'
import type { RacketPose } from '../server/protocol'

/** The display is the only authority for play. Coordinates are metres, time is in
 * seconds, and seats 0/1 play from +Z. No DOM, network or wall-clock dependencies. */
export type Mode = 'practice' | 'singles' | 'doubles'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Phase = 'ready' | 'toss' | 'flight' | 'point' | 'over'
type Ground = { x: number; z: number }
type Vec = Ground & { y: number }
type Arc = { from: Vec; velocity: Vec; duration: number; gravity: number }
export type GameEvent = Vec & {
  type: 'swing' | 'hit' | 'bounce' | 'net' | 'point' | 'fault' | 'over' | 'feed' | 'miss'
  seat: number
  team: number
  text: string
  power: number
}
export type Player = Ground & StrokePose & { speed: number; dx: number; dz: number; stride: number }
type Options = {
  mode: Mode
  humans: Set<number>
  difficulty?: Difficulty
  seed?: number
  story?: number
  legend?: Legend
  hero?: Legend
}
type Flight = {
  launch: number
  striker: number
  serve: boolean
  first: Arc
  rebound: Arc
  legal: boolean
  netAt: number
  bounced: boolean
  intercept: number
}

// The renderer widens the court for legibility while athletes keep their
// original proportions. Divide local racket offsets by scaleX when aiming.
export const COURT = {
  singles: 4.115,
  doubles: 5.485,
  baseline: 11.885,
  service: 6.4,
  net: 0.914,
  scaleX: 1.19,
}
const G = 9.81,
  FLOOR = 0.075,
  RUN = 8.1,
  EPS = 1e-7
const CPU_REACH = 0.57
const PLAYER_REACH = 0.7
const PLAYER_DEPTH = 0.84
const FOLLOW_THROUGH = 0.285
const RECOVERY = 0.435
// The character can start a stroke this far before the predicted contact.
// Late reach is a distance: a fast ball gets past the hip more quickly.
const PREPARE = 0.29
const LATE_REACH = 1.32
const SIDE_REACH = 1.85
// Movement intent replaces fixed power hurdles. The phone reports zero power
// at rest and until its own onset check passes, so any nonzero power starts a
// stroke once travel (including the unpowered lead-in) adds up in one
// direction quickly enough. Slow drift, tremor and twists never do. One
// sample is enough for a flick; a soft start needs two or three.
const MIN_TRAVEL = 0.006
const MIN_POWER = 0.001
const INTENT_TRAVEL = 0.01
const INTENT_WINDOW = 0.06
// A stroke turns back only when the racket really travels the other way.
// Brief backward chatter during one sustained stroke is ignored.
const REVERSE_TRAVEL = 0.024
const REVERSE_DOT = -0.5
// Consecutive phone samples farther apart than this are separate movements.
const SAMPLE_GAP = 0.09
const centre = strings({ swing: DRIVE, prep: 0, style: 'centre' })
function reach(shot: Shot) {
  return shot === 'centre' ? centre : { x: shot === 'backhand' ? 1 : -1, z: 0.52 }
}
const clamp = (n: number, low = 0, high = 1) => Math.max(low, Math.min(high, n))
const side = (seat: number) => (seat < 2 ? 1 : -1)
const distance = (a: Ground, b: Ground) => Math.hypot(a.x - b.x, a.z - b.z)
const teamOf = (seat: number) => (seat < 0 ? -1 : seat >> 1)
const serviceLane = (seat: number, points: number) => side(seat) * (points % 2 ? -1 : 1)
const cpu = {
  easy: { reaction: 0.32, error: 0.26, pace: 0.42 },
  normal: { reaction: 0.19, error: 0.13, pace: 0.66 },
  hard: { reaction: 0.09, error: 0.055, pace: 0.86 },
}

export function isIn(mode: Mode, seat: number, spot: Ground, serve: boolean, points: number) {
  const depth = -side(seat) * spot.z
  if (serve) {
    const width = -serviceLane(seat, points) * spot.x
    return depth > 0 && depth <= COURT.service + EPS && width >= -EPS && width <= COURT.singles + EPS
  }
  return (
    depth > 0 &&
    depth <= COURT.baseline + EPS &&
    Math.abs(spot.x) <= (mode === 'doubles' ? COURT.doubles : COURT.singles) + EPS
  )
}

export function serverFor(mode: Mode, points: number) {
  const order = mode === 'doubles' ? [0, 2, 1, 3] : [0, 2]
  return mode === 'practice' ? -1 : order[(points < 12 ? Math.floor(points / 2) : points - 6) % order.length]
}

export function hasWon(points: number, other: number) {
  return points >= 7 && (points - other >= 2 || points === 10)
}

function sample(arc: Arc, t: number): Vec {
  const { from: p, velocity: v, gravity } = arc
  return { x: p.x + v.x * t, y: p.y + (v.y - 0.5 * gravity * t) * t, z: p.z + v.z * t }
}

// Solve the launch velocity for the selected landing spot. Use the very same
// arcs for interception, visible ball motion and line calls, including at low FPS.
function trajectory(from: Vec, to: Ground, duration: number, spin = 0): [Arc, Arc] {
  // Topspin adds downward force until the bounce. The resulting steeper
  // approach gives Vega's forehand its high kick without moving the target.
  const gravity = G * (1 + spin)
  const velocity = {
    x: (to.x - from.x) / duration,
    y: 0.5 * gravity * duration + (FLOOR - from.y) / duration,
    z: (to.z - from.z) / duration,
  }
  const rebound = { x: velocity.x * 0.8, y: (gravity * duration - velocity.y) * 0.74, z: velocity.z * 0.8 }
  return [
    { from, velocity, duration, gravity },
    { from: { ...to, y: FLOOR }, velocity: rebound, duration: (2 * rebound.y) / G, gravity: G },
  ]
}

function crossing(arc: Arc, descending: boolean) {
  const vy = arc.velocity.y
  const discriminant = vy * vy + 2 * arc.gravity * (arc.from.y - 1)
  return (vy + (descending ? 1 : -1) * Math.sqrt(Math.max(0, discriminant))) / arc.gravity
}

const newPlayer = (): Player => ({
  x: 0,
  z: 0,
  speed: 0,
  dx: 0,
  dz: 0,
  stride: 0,
  swing: -1,
  style: 'ready',
  prep: 0,
})
const newMotion = () => ({
  x: 0,
  z: 0,
  moveAt: 0,
  shot: 'forehand' as Shot,
  swingAt: -Infinity,
  cpuAt: Infinity,
  windup: 0.17,
  power: 0,
  followUp: undefined as number | undefined,
  // Keep sensor data out of the rig. The player aims at the incoming ball.
  phone: undefined as RacketPose | undefined,
  path: newPath(),
  armedTurn: -1,
  direction: 0,
  // Tracked stroke state. `stroke` is true once intent is established, with
  // heading (hx, hy). `run` collects travel toward a new onset, or against
  // the heading toward a reversal, starting at `runAt`. `heldAt` is the
  // time of the last sample with measured travel.
  stroke: false,
  hx: 0,
  hy: 0,
  run: 0,
  rx: 0,
  ry: 0,
  runAt: -Infinity,
  heldAt: -Infinity,
})

// Work in the player's coordinate system so the collision hull stays aligned
// with the racket on both ends of the court, including while running.
function separation(seat: number, player: Player, ball: Vec, hand: number) {
  const head = strings(player)
  return {
    x: (player.x - ball.x) * side(seat) * COURT.scaleX - head.x * hand,
    y: ball.y - head.y,
    z: (player.z - ball.z) * side(seat) - head.z,
    forward: head.z,
  }
}

type Separation = ReturnType<typeof separation>
function contact(a: Separation, b: Separation, cpu: boolean) {
  // A backswing or recovery can't scoop the ball up. Sweep the relative
  // motion between ticks and hit at closest approach to the string bed.
  if (b.forward <= a.forward) return false
  // Human swings get a little extra room, especially along the court where
  // the ball moves fastest. Scale depth before finding the closest point
  // so a glancing shot still has to cross the same bounded ellipsoid.
  const radius = cpu ? CPU_REACH : PLAYER_REACH
  const depthScale = cpu ? 1 : radius / PLAYER_DEPTH
  const z = a.z * depthScale
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = (b.z - a.z) * depthScale
  const length2 = dx * dx + dy * dy + dz * dz
  if (length2 < EPS) return false
  const t = -(a.x * dx + a.y * dy + z * dz) / length2
  if (t > 1 + EPS) return false
  const u = clamp(t)
  return Math.hypot(a.x + u * dx, a.y + u * dy, z + u * dz) <= radius
}

export class Game {
  readonly mode: Mode
  readonly seats: number[]
  readonly story?: number
  readonly legend: Legend
  readonly hero?: Legend
  readonly target: number
  humans: Set<number>
  difficulty: Difficulty
  players = Array.from({ length: 4 }, newPlayer)
  ball = { x: 0, y: 1, z: 0, visible: false }
  bounce: Ground | null = null
  score: [number, number] = [0, 0]
  sets: [number, number] = [0, 0]
  totals: [number, number] = [0, 0]
  phase: Phase = 'ready'
  time = 0
  turn = 0
  server = -1
  receiver = -1
  contactTime = Infinity
  winner = -1
  streak = 0
  best = 0
  returns = 0
  attempts = 0
  faults = 0
  rally = 0

  private seed: number
  private events: GameEvent[] = []
  private motion = Array.from({ length: 4 }, newMotion)
  private transition = 0
  private flight?: Flight
  private startFaults = 0
  private tendency = 0

  constructor({ mode, humans, difficulty = 'normal', seed = 1, story, legend = 'vega', hero }: Options) {
    this.mode = mode
    if (story !== undefined && (mode !== 'singles' || !Number.isInteger(story) || story < 1 || story > 7))
      throw new RangeError('Story matches require a singles stage from 1 to 7')
    this.story = story
    this.legend = legend
    // A rematch against your own unlocked champion uses the original player.
    if (story && !(story === 7 && hero === legend)) this.hero = hero
    this.target = story ? targetFor(story) : 7
    this.humans = humans
    this.difficulty = difficulty
    this.seed = seed >>> 0
    this.seats = mode === 'doubles' ? [0, 1, 2, 3] : mode === 'singles' ? [0, 2] : [0]
    this.reset()
  }

  leftHanded(seat: number) {
    return (seat === 0 && this.hero === 'vega') || (seat === 2 && this.story === 7 && this.legend === 'vega')
  }

  private opponentFor(seat: number) {
    return this.story && seat === 2 ? opponent(this.story, this.legend) : cpu[this.difficulty]
  }

  private random() {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  private get points() {
    return this.score[0] + this.score[1]
  }

  private emit(type: GameEvent['type'], seat: number, text = '', power = 0, team = teamOf(seat)) {
    const { x, y, z } = this.ball
    this.events.push({ type, seat, team, text, x, y, z, power })
  }

  drain() {
    const batch = this.events
    this.events = []
    return batch
  }

  reset() {
    this.score = [0, 0]
    this.totals = [0, 0]
    this.sets = [0, 0]
    this.tendency = 0
    this.time = this.streak = this.best = this.returns = this.attempts = this.faults = 0
    this.winner = -1
    this.events = []
    this.ready(true)
  }

  replayPoint() {
    if (this.phase === 'over' || this.phase === 'point') return
    // A returned practice ball has already counted towards the streak.
    if (this.mode === 'practice' && this.flight?.striker === 0) {
      this.finish('Return', 0.27)
      return
    }
    this.events = []
    this.faults = this.startFaults
    this.ready(true)
  }

  private clearReceiver() {
    this.receiver = -1
    this.contactTime = Infinity
  }

  private ready(instant = false) {
    this.phase = 'ready'
    this.flight = undefined
    this.turn++
    this.clearReceiver()
    // Leave the completed set on screen through the point celebration.
    if (this.story === 7 && this.score.includes(this.target)) this.score = [0, 0]
    this.server = serverFor(this.mode, this.points)
    if (this.story === 7 && (this.sets[0] + this.sets[1]) % 2) this.server ^= 2
    this.startFaults = this.faults
    this.rally = 0
    this.bounce = null
    this.ball.visible = false
    this.transition = this.time + (instant ? 0.9 : 0.42)
    for (const seat of this.seats) {
      const lane = serviceLane(this.server, this.points)
      const direction = side(seat)
      const doubles = this.mode === 'doubles'
      const atNet =
        doubles && (direction === side(this.server) ? seat !== this.server : (seat % 2 ? 1 : -1) === lane)
      const x =
        seat === this.server
          ? lane * 1.35
          : doubles
            ? (direction === side(this.server) ? -lane : seat % 2 ? 1 : -1) * 2.55
            : 0
      const z = direction * (seat === this.server ? 12.35 : atNet ? 5 : 10.9)
      if (instant) {
        Object.assign(this.players[seat], newPlayer(), { x, z, blendFrom: undefined })
        this.motion[seat] = newMotion()
      }
      Object.assign(this.motion[seat], { x, z, moveAt: this.time, shot: 'forehand', cpuAt: Infinity })
      if (this.players[seat].swing < 0) this.players[seat].style = 'ready'
      this.players[seat].prep = 0
      this.transition = Math.max(
        this.transition,
        this.time + distance(this.players[seat], { x, z }) / RUN + 0.16,
      )
    }
  }

  private startBall() {
    this.turn++
    this.clearReceiver()
    this.ball.visible = true
    if (this.mode === 'practice') {
      Object.assign(this.ball, { x: 0, y: 1.2, z: -11.4 })
      const challenge = clamp((this.attempts - 1) / 6)
      const dir = this.attempts % 2 ? 1 : -1
      const x = challenge ? challenge * dir * (1.45 + 1.55 * this.random()) : 0
      this.emit('feed', -1)
      this.launch(
        -1,
        { x, z: 7.6 + this.random() * 1.6 },
        1.72 - challenge * (0.16 + this.random() * 0.28),
        false,
      )
      return
    }
    this.phase = 'toss'
    this.receiver = this.server
    const player = this.players[this.server]
    if (!this.motion[this.server].phone?.power) this.motion[this.server].path = newPath()
    this.motion[this.server].shot = 'serve'
    this.motion[this.server].cpuAt = this.time + 0.42
    if (player.swing < 0) player.style = 'serve'
    const sign = side(this.server)
    const toss = this.leftHanded(this.server) ? -0.38 : 0.38
    Object.assign(this.ball, { x: player.x + (sign * toss) / COURT.scaleX, y: 1.1, z: player.z - sign * 0.4 })
  }

  /** One physical gesture drives one animated stroke. The receiver chooses
   * its side from the incoming ball, even for an opposite or vertical flick. */
  track(seat: number, pose: RacketPose | null) {
    if (!this.seats.includes(seat) || (pose && !this.humans.has(seat))) return
    const m = this.motion[seat]
    const old = m.phone
    m.phone = pose ?? undefined
    if (!pose || !old) {
      Object.assign(m, {
        stroke: false,
        run: 0,
        rx: 0,
        ry: 0,
        runAt: -Infinity,
        heldAt: -Infinity,
        armedTurn: -1,
        path: newPath(),
      })
      if (!pose || !pose.power) return
    }
    if (this.phase === 'over') return
    if (pullingBack(m.path, old ?? { sweep: 0, lift: 0, twist: 0, power: 0 }, pose)) {
      // A retreat breaks up accumulated jitter, even if the change is
      // too small to end the outward stroke.
      m.run = 0
      if (m.path.returning) m.stroke = false
      return
    }
    const dx = pose.sweep - (old?.sweep ?? 0)
    const dy = pose.lift - (old?.lift ?? 0)
    const travel = Math.hypot(dx, dy)
    const { moving, onset } = this.intent(seat, dx, dy, travel, pose.power)
    if (!moving) return
    if (onset && this.phase === 'ready' && seat === this.server && this.inPosition()) this.startBall()

    // A legitimate gesture remains committed through its short follow-through,
    // even if the phone reports a stop. Never carry it into the next ball.
    const remaining = this.contactTime - this.time
    if (
      this.flight &&
      seat === this.receiver &&
      remaining <= PREPARE + EPS &&
      remaining >= -LATE_REACH / Math.abs(this.flight.rebound.velocity.z) - EPS
    ) {
      if (onset) this.emit('swing', seat, '', pose.power)
      if (m.armedTurn !== this.turn) {
        const p = this.players[seat]
        // A swing started just outside reach can enter the contact window
        // mid-drive. Retarget the remaining arc without winding back to zero.
        if (p.swing >= 0 && p.swing < DRIVE && p.style === m.shot) {
          m.windup = Math.max(1 / 120, remaining) / Math.max(EPS, 1 - p.swing / DRIVE)
          m.swingAt = this.time - (m.windup * p.swing) / DRIVE
          m.power = Math.max(m.power, pose.power)
        } else {
          if (!onset && p.swing >= DRIVE) return
          this.startSwing(seat, pose.power)
          m.windup = Math.max(1 / 120, remaining)
        }
        m.armedTurn = this.turn
        m.direction = dx / travel
      } else {
        m.power = Math.max(m.power, pose.power)
      }
      this.assistedReturn(seat)
    } else if (onset) this.playStroke(seat, pose.power)
  }

  private assistedReturn(seat: number) {
    const f = this.flight
    const m = this.motion[seat]
    if (!f || m.armedTurn !== this.turn || this.time + EPS < this.contactTime || (f.serve && !f.bounced))
      return
    const p = this.players[seat]
    const depth = (p.z - this.ball.z) * side(seat)
    const offset = reach(m.shot).z
    if (
      Math.abs(p.x - this.ball.x) * COURT.scaleX > SIDE_REACH ||
      depth > offset + 0.65 ||
      depth < offset - LATE_REACH ||
      this.ball.y > 2.35 ||
      this.time - this.contactTime > LATE_REACH / Math.abs((f.bounced ? f.rebound : f.first).velocity.z) + EPS
    )
      return
    // A late flick takes the racket straight through contact, then finishes
    // the stroke. The ball continues from its current position.
    p.swing = DRIVE
    m.swingAt = this.time - m.windup
    this.strike(m.direction)
  }

  /** Classify one measured step of the racket. A stroke starts once travel
   * adds up in one direction within a short window and the phone reports
   * power, and turns back once it travels far enough the other way. It ends
   * when the phone reports a stop (no travel, no power) or the stream pauses.
   * Unpowered travel leads up to an onset but never sounds or strikes. */
  private intent(seat: number, dx: number, dy: number, travel: number, power: number) {
    const m = this.motion[seat]
    const powered = power > MIN_POWER
    if (this.time - m.heldAt > SAMPLE_GAP + EPS) m.stroke = false
    if (!powered && travel <= MIN_TRAVEL) {
      Object.assign(m, { stroke: false, run: 0, rx: 0, ry: 0, runAt: -Infinity })
      return { moving: false, onset: false }
    }
    // A twist or a sub-floor wobble neither counts nor ends the stroke.
    if (travel <= MIN_TRAVEL) return { moving: false, onset: false }
    m.heldAt = this.time
    const ux = dx / travel,
      uy = dy / travel
    if (m.stroke && ux * m.hx + uy * m.hy >= REVERSE_DOT) {
      // Follow the stroke as it curves into the follow-through.
      const hx = m.hx * 0.5 + ux,
        hy = m.hy * 0.5 + uy,
        h = Math.hypot(hx, hy)
      Object.assign(m, { hx: hx / h, hy: hy / h, run: 0, rx: 0, ry: 0, runAt: -Infinity })
      return { moving: powered, onset: false }
    }
    // Collect travel toward an onset or a reversal. Restart on a change of
    // direction, or once the window passes without enough travel.
    const r = Math.hypot(m.rx, m.ry)
    if (m.run <= 0 || this.time - m.runAt > INTENT_WINDOW + EPS || (r > 0 && (ux * m.rx + uy * m.ry) / r < 0))
      Object.assign(m, { run: 0, rx: 0, ry: 0, runAt: this.time })
    m.run += travel
    m.rx += dx
    m.ry += dy
    const needed = m.stroke ? REVERSE_TRAVEL : INTENT_TRAVEL
    if (!powered || m.run < needed - EPS) return { moving: m.stroke && powered, onset: false }
    const h = Math.hypot(m.rx, m.ry) || 1
    Object.assign(m, { stroke: true, hx: m.rx / h, hy: m.ry / h, run: 0, rx: 0, ry: 0 })
    return { moving: true, onset: true }
  }

  private inPosition() {
    return this.seats.every((s) => distance(this.players[s], this.motion[s]) < 0.01)
  }

  /** Each accepted input is an action. Contact is resolved later from the pose. */
  swing(seat: number, power = 0.7): boolean {
    if (
      this.phase === 'over' ||
      !this.seats.includes(seat) ||
      !this.humans.has(seat) ||
      !Number.isFinite(power)
    )
      return false
    // At kickoff everyone is already in position. Let the server start
    // immediately, even while the opening caption is still on the court.
    if (this.motion[seat].phone) this.track(seat, null)
    if (this.phase === 'ready' && seat === this.server && this.inPosition()) this.startBall()
    this.playStroke(seat, clamp(power))
    return true
  }

  get awaitingServe() {
    return this.phase === 'toss' && this.contactTime === Infinity
  }

  private playStroke(seat: number, power: number) {
    const p = this.players[seat]
    const serving = this.awaitingServe && seat === this.server
    this.emit('swing', seat, '', power)
    // A phone supplies a stream of readings. Never queue a second animation
    // behind the first, or cut a serve/return short during its follow-through.
    // A new incoming ball can still be played immediately via track().
    if (this.motion[seat].phone && !serving && p.swing >= 0) return
    if (!serving && p.swing >= 0 && p.swing < RECOVERY) {
      // Complete the forward sweep before reversing. A burst faster than
      // the arm can move drives consecutive strokes without a long backlog.
      this.motion[seat].followUp = power
      return
    }
    this.startSwing(seat, power, serving)
  }

  private startSwing(seat: number, power: number, serving = false) {
    const p = this.players[seat],
      m = this.motion[seat]
    const incoming = seat === this.receiver && this.phase === 'flight'
    p.blendFrom = strokeKey(p)
    p.style = serving ? 'serve' : incoming ? m.shot : 'forehand'
    p.swing = 0
    p.prep = 0
    m.swingAt = this.time
    m.power = power
    m.followUp = undefined
    m.windup = 0.17
    if (serving) {
      // The first stroke starts its own toss, even after waiting indefinitely.
      m.windup = m.phone ? 0.155 : 0.31
      this.contactTime = this.time + m.windup
      m.cpuAt = Infinity
    } else if (incoming && this.flight) {
      // Shorten the backswing for a fast ball close to the player's hip.
      const gap = (p.z - this.ball.z) * side(seat) - 0.52
      const arc = this.flight.bounced ? this.flight.rebound : this.flight.first
      m.windup = clamp(gap / Math.abs(arc.velocity.z), 0.046, m.windup)
    }
  }

  private cpuStroke(seat: number) {
    this.motion[seat].cpuAt = Infinity
    const power = clamp(this.opponentFor(seat).pace + (this.random() - 0.5) * 0.38)
    this.playStroke(seat, power)
  }

  private strike(sweepDirection = 0) {
    const seat = this.receiver
    const serving = this.phase === 'toss'
    const sign = side(seat)
    const power = this.motion[seat].power
    const phone = this.motion[seat].phone
    const volley = this.flight && !this.flight.bounced
    this.emit('hit', seat, serving ? 'Serve' : volley ? 'Volley' : 'Return', power)
    this.rally++
    if (this.mode === 'practice') {
      this.attempts++
      this.returns++
      this.streak++
      this.best = Math.max(this.best, this.streak)
    }
    const pace = 0.45 + power * 0.55
    const stage = seat === 2 && !this.humans.has(seat) ? this.story : undefined
    let spin = 0
    let x: number, z: number, duration: number
    if (serving) {
      const serve = stage && tourServe(stage, this.legend, power, this.random())
      x = -serviceLane(seat, this.points) * (serve ? serve.width : 1.25 + pace * 1.35)
      z = -sign * (serve ? serve.depth : 3.95 + pace * 1.96)
      duration = serve ? serve.duration : 1.23 - pace * 0.28
      // CPU service errors go through the same net and line calls as any ball.
      if (!this.humans.has(seat) && this.random() < 0.025) {
        if (this.random() < 0.5) x = Math.sign(x) * (COURT.singles + 0.32)
        else duration = 0.39
      }
    } else if (stage) {
      const shot = tourReturn(
        stage,
        this.legend,
        power,
        this.ball.z,
        this.players[0].x,
        this.players[seat].style === 'forehand',
        this.random(),
        this.random(),
      )
      x = shot.x
      z = shot.z
      duration = shot.duration
      spin = shot.spin
    } else if (phone) {
      const width = this.mode === 'doubles' ? COURT.doubles : COURT.singles
      const aim = 0.56 * sweepDirection
      x = sign * width * aim
      z = -sign * (5.55 + 3.1 * pace)
      duration = 1.5 - pace * 0.3 + 0.012 * (Math.abs(this.ball.z) - 10)
    } else {
      const width = this.mode === 'doubles' ? COURT.doubles : COURT.singles
      const opponents = this.seats.filter((s) => side(s) !== sign)
      const gap = (lane: number) =>
        Math.min(...opponents.map((s) => Math.abs(this.players[s].x - lane * (width - 0.7))))
      const open = gap(-1) > gap(1) ? -1 : 1
      const lane = this.random() < 0.8 ? open : -open
      x = lane * width * (0.36 + pace * 0.19 + this.random() * 0.275)
      z = -sign * (5.55 + 3.1 * pace + 0.6 * this.random())
      duration = 1.5 - pace * 0.3 + 0.012 * (Math.abs(this.ball.z) - 10)
    }
    this.turn++
    this.clearReceiver()
    this.launch(seat, { x, z }, duration, serving, spin)
  }

  private launch(striker: number, to: Ground, duration: number, serve: boolean, spin = 0) {
    this.phase = 'flight'
    const from = { x: this.ball.x, y: this.ball.y, z: this.ball.z }
    const [first, rebound] = trajectory(from, to, duration, spin)
    const netTime = -from.z / first.velocity.z
    const crossingNet = sample(first, netTime)
    const netHeight = COURT.net + 0.15 * (crossingNet.x / COURT.doubles) ** 2
    const netAt = crossingNet.y - FLOOR <= netHeight ? netTime : Infinity
    const legal = striker < 0 || isIn(this.mode, striker, to, serve, this.points)
    this.bounce = to
    const f: Flight = {
      first,
      rebound,
      launch: this.time,
      striker,
      serve,
      netAt,
      legal,
      bounced: false,
      intercept: Infinity,
    }
    this.flight = f
    const incoming = striker === -1 ? 1 : -side(striker)
    const defending = this.seats.filter((s) => side(s) === incoming)
    for (const s of this.seats) {
      if (side(s) !== incoming) {
        const p = this.players[s]
        const doubles = this.mode === 'doubles'
        let x = doubles ? (Math.sign(p.x) || 1) * 2.65 : 0
        let z = side(s) * (doubles && Math.abs(p.z) < 7.8 ? 5.1 : 10.45)
        if (s === 2 && !this.humans.has(s)) {
          if (this.story === 4 && !serve) z = -5.65
          if (this.story === 6) x = this.tendency * 1.55
        }
        this.motion[s] = { ...this.motion[s], x, z, moveAt: this.time + (s === striker ? 0.23 : 0) }
      }
    }
    if (!legal || Number.isFinite(netAt) || !defending.length) return
    this.intercept(f, defending)
  }

  private intercept(f: Flight, defending: number[]) {
    let bestCost = Infinity
    const volleyAt = crossing(f.first, true)
    const afterBounce = f.first.duration + crossing(f.rebound, false)
    for (const s of defending) {
      const p = this.players[s]
      const direction = side(s)
      if (f.serve && defending.length === 2 && (s % 2 ? 1 : -1) === serviceLane(this.server, this.points))
        continue
      const delay = this.humans.has(s) ? 0.065 : this.opponentFor(s).reaction
      const hand = this.leftHanded(s) ? -1 : 1
      const volley = f.striker !== -1 && !f.serve && Math.abs(p.z) < 7.8
      for (const t of volley ? [volleyAt, afterBounce] : [afterBounce]) {
        const isVolley = t === volleyAt
        const spot = isVolley ? sample(f.first, t) : sample(f.rebound, t - f.first.duration)
        if (isVolley && direction * spot.z < 2) continue
        const lateral = (spot.x - p.x) * direction * hand
        const shot =
          this.motion[s].phone && Math.abs(lateral) <= 0.6
            ? 'centre'
            : lateral < 0
              ? 'backhand'
              : isVolley
                ? 'volley'
                : 'forehand'
        const head = reach(shot)
        const x = spot.x + (direction * head.x * hand) / COURT.scaleX
        const z = spot.z + direction * head.z
        const travel = distance(p, { x, z })
        const spare = t - delay - travel / RUN
        if (isVolley && spare < 0.12) continue
        // Compare both players once. The teammate cannot steal a locked
        // return by sending an earlier packet, even on a centre ball.
        const lanePenalty = spot.x * p.x < 0 ? 1.5 : 0
        const cost = travel + lanePenalty + Math.max(0, -spare) * RUN - (isVolley ? 2.1 : 0)
        if (cost >= bestCost) continue
        bestCost = cost
        this.receiver = s
        this.motion[s] = { ...this.motion[s], x, z, moveAt: this.time + delay }
        this.motion[s].shot = shot
        f.intercept = t
      }
    }
    const chosen = this.receiver
    if (chosen < 0) return
    // A held position left over from the previous rally is a valid starting
    // grip for this ball, including for a swing back towards centre.
    const next = this.motion[chosen]
    if (next.phone && !next.phone.power && this.players[chosen].swing < 0) next.path = newPath()
    for (const s of defending) {
      if (s === chosen) continue
      const target = this.motion[chosen]
      const x = target.x > 0 ? -2.7 : 2.7
      const z = side(s) * (Math.abs(target.z) < 7.8 ? 10.4 : 5.1)
      this.motion[s] = { ...this.motion[s], x, z, moveAt: this.time + 0.12 }
    }
    this.contactTime = f.launch + f.intercept
    // A CPU can misread the bounce and commit to a stroke too far in front.
    // Its racket still has to get to the ball, just like a human's.
    const pressure = clamp((this.rally - 4) / 14) * 0.22
    let risk = this.opponentFor(chosen).error * (this.rally < 3 ? 0.45 : 1) + pressure
    if (this.story === 6 && chosen === 2 && !f.serve) {
      // Anticipate repeated directions using only earlier strokes. Changing
      // sides wrong-foots Leo. Include the read in the rollback snapshots.
      const lane = Math.sign(f.rebound.from.x)
      risk *= 1 - 0.65 * this.tendency * lane
      this.tendency = 0.6 * this.tendency + 0.4 * lane
    }
    const rushed = !this.humans.has(chosen) && this.random() < risk
    this.motion[chosen].cpuAt = this.contactTime - (rushed ? 0.43 : 0.14)
  }

  private move(dt: number) {
    for (const s of this.seats) {
      const p = this.players[s],
        m = this.motion[s]
      const d = distance(p, m)
      const v = this.time >= m.moveAt ? Math.min(RUN, d / dt) : 0
      const vx = d > 0 ? ((m.x - p.x) / d) * v : 0
      const vz = d > 0 ? ((m.z - p.z) / d) * v : 0
      p.x += vx * dt
      p.z += vz * dt
      p.speed += (v / RUN - p.speed) * Math.min(1, dt * 17)
      if (v > EPS) {
        p.stride += v * dt
        p.dx = (-side(s) * vx) / v
        p.dz = (-side(s) * vz) / v
      }
      if (p.swing >= 0) {
        const age = this.time - m.swingAt
        p.swing =
          age < m.windup
            ? (DRIVE * age) / m.windup
            : DRIVE + ((1 - DRIVE) * (age - m.windup)) / FOLLOW_THROUGH
        if (p.swing >= RECOVERY && m.followUp !== undefined) this.startSwing(s, m.followUp)
        if (p.swing > 1) {
          p.swing = -1
          p.blendFrom = undefined
        }
      }
      if (p.swing < 0 && p.style !== 'cheer') {
        p.style = s === this.receiver ? m.shot : 'ready'
        const remaining = this.contactTime - this.time
        const target = s === this.receiver && remaining >= 0 ? clamp(1 - remaining / 0.67) : 0
        // Ease back into preparation after a missed swing. The last frame
        // of the previous stroke ends at ready, even if the ball is close.
        p.prep += clamp(target - p.prep, -dt * 5, dt * 5)
      }
    }
  }

  private travel(f: Flight) {
    const t = this.time - f.launch
    if (t >= f.netAt) {
      Object.assign(this.ball, sample(f.first, f.netAt))
      this.emit('net', f.striker, 'Net')
      this.lost(f.striker, 'Into the net', f.serve)
      return
    }
    const after = t - f.first.duration
    if (after < 0) {
      Object.assign(this.ball, sample(f.first, t))
      return
    }
    if (!f.bounced) {
      f.bounced = true
      Object.assign(this.ball, f.rebound.from)
      this.emit('bounce', f.striker, f.legal ? 'In' : 'Out')
      this.bounce = null
      if (!f.legal) this.lost(f.striker, 'Out', f.serve)
      else if (this.mode === 'practice' && f.striker === 0) this.finish('Return', 0.27)
      if (this.phase !== 'flight') return
    }
    Object.assign(this.ball, sample(f.rebound, Math.min(after, f.rebound.duration)))
    if (after >= f.rebound.duration || Math.abs(this.ball.z) > 17.2) {
      this.emit('miss', this.receiver, 'Missed')
      if (this.mode === 'practice') {
        this.attempts++
        this.streak = 0
        this.finish('Missed', 0.3)
      } else {
        this.lost(this.receiver, after >= f.rebound.duration ? 'Double bounce' : 'Winner', false)
      }
    }
  }

  private finish(reason: string, delay: number) {
    this.phase = 'point'
    this.transition = this.time + delay
    this.clearReceiver()
    this.flight = undefined
    this.bounce = null
    for (const s of this.seats) {
      const p = this.players[s]
      Object.assign(this.motion[s], { x: p.x, z: p.z })
    }
    if (this.mode === 'practice') this.emit('point', 0, reason)
  }

  private lost(loser: number, reason: string, serve: boolean) {
    if (serve && this.faults === 0) {
      this.faults = 1
      this.emit('fault', this.server, reason)
      this.finish(reason, 0.82)
      return
    }
    if (serve) reason = 'Double fault'
    this.faults = 0
    const team = 1 - teamOf(loser)
    this.score[team]++
    const won = this.story ? this.score[team] === this.target : hasWon(this.score[team], this.score[1 - team])
    if (this.story) {
      this.totals[team]++
      if (won) {
        this.sets[team]++
        if (this.story === 7) reason = 'Set ' + (this.sets[0] + this.sets[1])
      }
    }
    const champion =
      this.flight && teamOf(this.flight.striker) === team
        ? this.flight.striker
        : this.seats.find((s) => teamOf(s) === team)!
    this.emit('point', champion, reason, 0, team)
    this.finish(reason, 1.38)
    for (const s of this.seats) {
      if (teamOf(s) !== team) continue
      this.motion[s].followUp = undefined
      Object.assign(this.players[s], { style: 'cheer', swing: -1, prep: 0, blendFrom: undefined })
    }
    if (won && (this.story !== 7 || this.sets[team] === 2)) {
      this.winner = team
      this.phase = 'over'
      this.emit('over', champion, 'Match won', 0, team)
    }
  }

  private tick(dt: number) {
    const seat = this.receiver
    const player = this.players[seat]
    const hand = this.leftHanded(seat) ? -1 : 1
    const previous =
      this.flight && player && player.swing >= 0 && !this.motion[seat].phone
        ? separation(seat, player, this.ball, hand)
        : undefined
    this.time += dt
    this.move(dt)
    if (this.phase === 'over') return
    if (this.phase === 'point') {
      if (this.time >= this.transition) this.ready()
      return
    }
    if (this.phase === 'ready') {
      if (this.time >= this.transition) this.startBall()
      return
    }
    if (seat >= 0 && !this.humans.has(seat) && this.time >= this.motion[seat].cpuAt) this.cpuStroke(seat)
    if (this.phase === 'toss') {
      if (Number.isFinite(this.contactTime)) {
        const progress = clamp((this.time - this.motion[seat].swingAt) / this.motion[seat].windup)
        this.ball.y = 2.4 - 1.3 * (1 - progress) ** 2
        if (progress >= 1 - EPS) this.strike()
      }
    } else if (this.flight) {
      this.travel(this.flight)
      if (player && this.motion[seat].phone) return this.assistedReturn(seat)
      if (!this.flight || !previous || player.swing < 0 || (this.flight.serve && !this.flight.bounced)) return
      if (contact(previous, separation(seat, player, this.ball, hand), !this.humans.has(seat))) this.strike()
    }
  }

  step(dt: number) {
    if (!Number.isFinite(dt) || dt <= 0) return
    const steps = Math.ceil(dt * 120)
    for (let i = 0; i < steps; i++) this.tick(dt / steps)
  }
}

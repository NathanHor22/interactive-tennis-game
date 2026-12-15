import type { Game, GameEvent } from './game'
import type { RacketPose } from '../server/protocol'

// Times outside the simulation use the display's monotonic clock in milliseconds.
export const HZ = 120
export const ROLLBACK_MS = 350
const HISTORY = (ROLLBACK_MS * HZ) / 1000
const CLIP_FRAMES = Math.round(HZ * 2.6) + 1
const WINDUP_FRAMES = Math.round(HZ * 0.13)
type Input = { seat: number; at: number } & ({ power: number } | { pose: RacketPose | null })
type Frame = { tick: number; before: Game; events: GameEvent[] }
type Highlight = { frames: Game[]; complete: boolean }

function outcome(e: GameEvent) {
  return e.type === 'point' || e.type === 'over' || e.type === 'miss' || e.type === 'fault'
}

/**
 * A ball (one value of Game.turn) can only be fed, struck, bounce and hit the
 * net once per seat, whatever timeline produced it. Game.turn only increases:
 * a hit is emitted just before its strike increments it, and no other event
 * shares a tick with a later increment. Walking a tick's events backwards
 * from the final turn therefore recovers the turn each impact belongs to.
 */
function impact(e: GameEvent) {
  return e.type === 'hit' || e.type === 'bounce' || e.type === 'net' || e.type === 'feed'
}

function balls(events: GameEvent[], turn: number) {
  const turns: number[] = []
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'hit') turn--
    turns[i] = turn
  }
  return turns
}

/**
 * The display simulates immediately. A delayed stroke can change the past, so
 * retain both the state BEFORE each tick and the original inputs of every seat.
 * All Game fields are data (including RNG, animation, AI and shot trajectories).
 * Snapshots stay plain data until a confirmed highlight goes to the renderer.
 */
export class Rollback {
  private frames: Frame[] = []
  private inputs = new Map<number, Input[]>()
  private tick = 0
  private dirty = Infinity
  private epoch = 0
  private last = 0
  private highlight?: Highlight
  // Impacts already shown, by ball. It outlives successive rewinds, so an
  // impact that one replay removes and a later one restores (or that a replay
  // moves past the present) never plays twice. Bounded by the history window.
  private shown = new Map<string, number>()

  constructor(
    private readonly game: Game,
    now: number,
  ) {
    this.reset(now)
  }

  // A new point after a disconnect, a roster change, a restart or a pause is
  // a hard boundary. Packets from the previous clock segment cannot cross it.
  reset(now: number) {
    this.frames.length = 0
    this.inputs.clear()
    this.shown.clear()
    this.highlight = undefined
    this.tick = 0
    this.dirty = Infinity
    this.epoch = this.last = now
  }

  get score() {
    return this.frames[0]?.before.score ?? this.game.score
  }
  get sets() {
    return this.frames[0]?.before.sets ?? this.game.sets
  }

  // Only game states retired from rollback can enter the highlight. Reuse
  // their independent snapshots without another structuredClone or simulation.
  private record(frame: Frame) {
    const g = frame.before
    if (g.phase !== 'flight' && !(g.phase === 'toss' && Number.isFinite(g.contactTime))) {
      this.highlight = undefined
      return
    }
    if (!this.highlight) {
      const matchPoint = (team: number) =>
        g.score[team] === g.target - 1 && (g.story !== 7 || g.sets[team] === 1)
      if (!matchPoint(0) && !matchPoint(1)) return
      this.highlight = { frames: [], complete: false }
    }
    const clip = this.highlight
    clip.frames.push(g)
    if (clip.frames.length > CLIP_FRAMES) clip.frames.shift()
    for (const event of frame.events) {
      // A return replaces the previous shot. Keep the last few ticks
      // before contact so that playback opens on the swing.
      if (event.type === 'hit' && clip.frames.length > WINDUP_FRAMES)
        clip.frames.splice(0, clip.frames.length - WINDUP_FRAMES)
      if (event.type !== 'over') continue
      // The renderer calls Game.leftHanded(). Restore methods only after
      // the deciding tick has cleared the correction window.
      const prototype = Object.getPrototypeOf(this.game)
      for (const sample of clip.frames) Object.setPrototypeOf(sample, prototype)
      clip.complete = true
    }
  }

  /** Chronological 120 Hz frames of the final swing and the ball's flight. */
  replayFrames(): Game[] {
    const clip = this.highlight
    return clip?.complete ? clip.frames.slice() : []
  }

  private tickAt(ms: number) {
    return Math.floor(((ms - this.epoch) * HZ) / 1000 + 1e-7)
  }

  swing(seat: number, power: number, at: number, now: number) {
    return Number.isFinite(power) && this.enqueue({ seat, power, at }, now)
  }

  pose(seat: number, pose: RacketPose | null, at: number, now: number) {
    return this.enqueue({ seat, pose, at }, now)
  }

  private enqueue(input: Input, now: number) {
    const { seat, at } = input
    if (
      !Number.isFinite(at) ||
      !Number.isFinite(now) ||
      at < this.epoch ||
      now - at > ROLLBACK_MS ||
      at - now > 150 ||
      !this.game.humans.has(seat) ||
      !this.game.seats.includes(seat)
    )
      return false
    // Small negative clock errors must never schedule a future swing.
    input.at = Math.min(at, now)
    const tick = this.tickAt(input.at)
    if (tick < (this.frames[0]?.tick ?? this.tick)) return false
    const batch = this.inputs.get(tick) ?? []
    batch.push(input)
    batch.sort((a, b) => a.at - b.at || a.seat - b.seat)
    this.inputs.set(tick, batch)
    if (tick < this.tick) this.dirty = Math.min(this.dirty, tick)
    return true
  }

  private step() {
    const tick = this.tick++
    const before = structuredClone(this.game)
    for (const input of this.inputs.get(tick) ?? []) {
      if ('pose' in input) this.game.track(input.seat, input.pose)
      else this.game.swing(input.seat, input.power)
    }
    this.game.step(1 / HZ)
    const events = this.game.drain()
    this.frames.push({ tick, before, events })
    const turns = balls(events, this.game.turn)
    // Feedback is immediate: the first timeline to reach an impact shows it.
    return events.filter((e, i) => {
      if (!impact(e)) return true
      const key = `${e.type}:${e.seat}:${turns[i]}`
      if (this.shown.has(key)) return false
      this.shown.set(key, turns[i])
      return true
    })
  }

  private replay(out: GameEvent[]) {
    const end = this.tick
    const replaced = this.frames.splice(this.dirty - this.frames[0].tick)
    // Consume the discarded snapshot in place. New snapshots will be independent.
    Object.assign(this.game, replaced[0].before)
    this.tick = this.dirty
    this.dirty = Infinity

    // Sounds, particles and haptics cannot be undone. Impacts are deduplicated
    // by ball in step(). Match swings by occurrence instead of tick so shifting
    // the same stroke by one step doesn't play it twice.
    const played = replaced.flatMap((f) => f.events).filter((e) => !outcome(e) && !impact(e))
    while (this.tick < end) {
      for (const e of this.step()) {
        if (outcome(e)) continue
        const index = played.findIndex((old) => old.type === e.type && old.seat === e.seat)
        if (index >= 0) played.splice(index, 1)
        else out.push(e)
      }
    }
  }

  advance(now: number) {
    const out: GameEvent[] = []
    if (!Number.isFinite(now) || now < this.last) return out
    // Avoid simulating seconds of play in a single render after a browser stall.
    if (now - this.last > 500) {
      for (const frame of this.frames) out.push(...frame.events.filter(outcome))
      this.reset(now - 100)
    }
    this.last = now
    if (this.dirty < this.tick) this.replay(out)
    const end = this.tickAt(now)
    while (this.tick < end) {
      for (const e of this.step()) if (!outcome(e)) out.push(e)
      if (this.frames.length > HISTORY) {
        const confirmed = this.frames.shift()!
        this.inputs.delete(confirmed.tick)
        if (this.game.story && !this.highlight?.complete) this.record(confirmed)
        for (const e of confirmed.events) if (outcome(e)) out.push(e)
        // No rewind can start before the oldest snapshot, so it cannot reach an older ball.
        const oldest = this.frames[0].before.turn
        for (const [key, turn] of this.shown) if (turn < oldest) this.shown.delete(key)
      }
    }
    return out
  }
}

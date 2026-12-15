import { COURT } from './game'

export interface Footwork {
  /** Smoothed speed, last local heading, and metres travelled in the simulation. */
  speed: number
  dx: number
  dz?: number
  stride?: number
}

// The simulation covers 8.1 m/s at a sprint. Two steps per 3.6 m gives a
// 222 ms step time. Phase follows distance so it also rewinds with the ball.
const STRIDE = 3.6
const STANCE = 0.075
const TAU = 2 * Math.PI
const unit = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => n * n * (3 - 2 * n)

export function runCycle({ speed, dx, dz = 0, stride = 0 }: Footwork) {
  const run = smooth(unit(speed))
  const length = Math.hypot(dx, dz) || 1
  const x = (dx / length) * COURT.scaleX
  const z = dz / length
  const phase = (stride / STRIDE) % 1
  // A retreat becomes a backpedal through a wide lateral shuffle. Avoid
  // flipping the pelvis across the net on shallow changes of direction.
  const forward = 1 - 2 * smooth(unit((-z - 0.1) / 0.46))
  const shuffle = 1 - forward * forward
  const heading = Math.atan2(x, forward * z) * forward
  const step = Math.sin(TAU * phase) * forward
  const weight = Math.cos(TAU * phase)
  const load = 4 * run * (1 - run)
  // Sink into the loaded foot, rise through flight, widen and sit back as
  // speed drops. Delaying the low point lets the knee absorb the landing.
  const rise = Math.sin(TAU * (phase - 0.025))
  const bob = run * (0.079 * rise * rise - 0.068 - 0.03 * shuffle) - 0.038 * load

  function foot(side: number) {
    const t = (phase + (side < 0 ? 0.5 : 0)) % 1
    const air = unit((t - STANCE) / (1 - 2 * STANCE))
    const arc = Math.sin(Math.PI * air)
    const bend = Math.cos(Math.PI * air) * forward
    // The ankle cancels root travel exactly across stance. After toe-off
    // the heel folds up behind the hip, the knee leads through, then the
    // shin unfolds and the foot sweeps back into a stationary landing.
    const swing = smooth(air) + (0.059 - 0.014 * bend) * Math.sin(TAU * air) * arc
    const travel = STRIDE * (swing - t) * run * (1 - 0.72 * shuffle * arc)
    const lift = (0.365 + 0.095 * bend - 0.11 * shuffle) * arc ** 1.45 * run
    const pitch = lift * (2.05 + 3.08 * bend - 1.45 * shuffle)
    return { x: x * travel, z: z * travel, lift, pitch }
  }
  return { run, step, weight, heading, bob, load, shuffle, foot }
}

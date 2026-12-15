import { COURT } from './game'

export interface Footwork {
  /** Smoothed speed, last local heading, and metres travelled in the simulation. */
  speed: number
  dx: number
  dz?: number
  stride?: number
}

// One stride is two footfalls. Phase follows distance so a replay, a pause,
// and a change in frame rate all leave the same shoe on the same spot.
const STRIDE = 3.1
const PLANT = 0.085

export function runCycle({ speed, dx, dz = 0, stride = 0 }: Footwork) {
  const run = Math.min(1, Math.max(0, speed))
  const length = Math.hypot(dx, dz) || 1
  const x = (dx / length) * COURT.scaleX
  const z = dz / length
  const phase = (stride / STRIDE) % 1
  const step = Math.sin(2 * Math.PI * phase)
  const weight = Math.cos(2 * Math.PI * phase)
  // Turn into a sprint along the baseline. Backpedal toward the baseline
  // with the toes and knees still pointing toward the net.
  const reverse = z < -0.16
  const heading = Math.atan2(reverse ? -x : x, Math.max(0.23, Math.abs(z)))

  function foot(side: number) {
    const t = (phase + (side < 0 ? 0.5 : 0)) % 1
    const air = Math.min(1, Math.max(0, (t - PLANT) / (1 - 2 * PLANT)))
    const arc = Math.sin(Math.PI * air)
    const bend = Math.cos(Math.PI * air) * (reverse ? -1 : 1)
    // During stance, subtract exactly the distance the root moved. In the
    // air, bring the heel through quickly enough to stay inside leg reach.
    const swing = air * air * (3 - 2 * air) + 0.044 * Math.sin(2 * Math.PI * air) * arc
    const travel = STRIDE * (swing - t) * run
    const lift = 0.36 * arc ** 1.25 * (1 + 0.3 * bend) * run
    return { x: x * travel, z: z * travel, lift, pitch: lift * (1.75 + 2.75 * bend) }
  }
  return { run, step, weight, heading, bob: run * (0.092 * step * step - 0.055), foot }
}

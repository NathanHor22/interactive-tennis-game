import type { RacketPose } from '../server/protocol'
import { DRIVE, strings, type StrokePose } from './strokes'

// A short rendering offset hides transport and frame delay. The simulation
// always sees the unmodified measurements.
const LEAD_MS = 45
const LEAD_MAX = 0.1
const LEAD_FADE = [30, 60]
// at: when the phone measured the pose; got: when it arrived (display clock).
export type Trace = { at: number; got: number; pose: RacketPose }
export type RacketFrame = { pose: RacketPose; path: ReturnType<typeof strings>[] }
export const TRAIL_SAMPLES = 6

// In a match the character chooses the stroke. Sample that very animation
// backwards from its current phase, so a rollback or a reversed phone motion
// can't leave a streak on the wrong side of the athlete.
export function strokeTrail(p: StrokePose) {
  const path: RacketFrame['path'] = []
  if (p.swing < 0.08 || p.swing > 0.78) return
  for (let i = 0; i < TRAIL_SAMPLES; i++) {
    const swing = Math.max(0, p.swing - 0.034 * i)
    path.push(strings({ ...p, swing }))
    if (!swing) break
  }
  return { path, power: Math.max(0, 1 - Math.abs(p.swing - DRIVE) * 2.5) }
}

export function lead(trace: readonly Trace[], now: number): RacketPose | undefined {
  if (trace.length < 2) return
  const a = trace.at(-3),
    b = trace.at(-2)!,
    c = trace.at(-1)!
  // A moving phone reports every ~16 ms. Silence after the last arrival means
  // it stopped, so the lead fades out instead of continuing the swing.
  const silent = now - c.got
  const latency = c.got - c.at
  if (silent >= LEAD_FADE[1] || silent < 0 || latency < 0) return
  const x = c.pose.sweep - b.pose.sweep
  const y = c.pose.lift - b.pose.lift
  const dt = c.at - b.at
  if (dt < 4 || dt > 50 || c.pose.power <= 0 || Math.hypot(x, y) < 0.006) return
  // With one segment we already know the direction. Limit that first
  // estimate to half the observed displacement. A turn always uses the
  // exact new position on its first frame, discarding the old direction.
  const sustained = a && b.pose.power > 0 && b.at - a.at <= 50
  if (sustained && (b.pose.sweep - a.pose.sweep) * x + (b.pose.lift - a.pose.lift) * y <= 0) return
  const fade = silent <= LEAD_FADE[0] ? 1 : 1 - (silent - LEAD_FADE[0]) / (LEAD_FADE[1] - LEAD_FADE[0])
  // Never extend the swing between samples just because a new frame was drawn.
  const ahead = Math.min(sustained ? LEAD_MS : dt * 0.5, latency + 10) * fade
  let dx = (x / dt) * ahead
  let dy = (y / dt) * ahead
  const length = Math.hypot(dx, dy)
  if (length > LEAD_MAX) {
    dx *= LEAD_MAX / length
    dy *= LEAD_MAX / length
  }
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  return { ...c.pose, sweep: clamp(c.pose.sweep + dx), lift: clamp(c.pose.lift + dy) }
}

function head(tracked: RacketPose) {
  return strings({ tracked, style: 'ready', prep: 0, swing: -1 })
}

// Draw from the latest delivered pose, even between 120 Hz simulation ticks.
// The brief streak follows the actual string bed back through this stroke.
// Points are in athlete space, so running can't leave a trail on a still racket.
export function racketFrame(trace: readonly Trace[], now: number): RacketFrame {
  const last = trace.at(-1)!
  const pose = lead(trace, now) ?? last.pose
  const path: RacketFrame['path'] = []
  if (!pose.power || now - last.got >= 60) return { pose, path }
  let dx = 0,
    dy = 0
  for (let i = trace.length - 1; i > 0 && path.length < TRAIL_SAMPLES; i--) {
    const end = trace[i],
      start = trace[i - 1]
    // The resting position is updated by a much slower heartbeat.
    const limit = i === trace.length - 1 && !start.pose.power ? 350 : 68
    if (!end.pose.power || last.at - start.at > limit || end.at < start.at) break
    const x = end.pose.sweep - start.pose.sweep,
      y = end.pose.lift - start.pose.lift
    if (Math.hypot(x, y) < 0.006 || x * dx + y * dy < 0) break
    if (!path.length) path.push(head(pose))
    path.push(head(start.pose))
    dx = x
    dy = y
  }
  return { pose, path }
}

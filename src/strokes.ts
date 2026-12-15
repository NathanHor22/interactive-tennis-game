import type { RacketPose } from '../server/protocol'

// Shared by the deterministic simulation and the animated skeleton.
export type Shot = 'forehand' | 'backhand' | 'centre' | 'serve' | 'volley'
export type Stroke = Shot | 'cheer' | 'ready'
export const DRIVE = 0.36
export interface StrokePose {
  /** -1 while idle, 0..1 during a stroke. */
  swing: number
  style: Stroke
  prep: number
  blendFrom?: number[]
  tracked?: RacketPose
}

// Each sample controls the torso and wrist in player coordinates. The last
// three numbers are the direction from the grip toward the string bed.
type Key = [phase: number, yaw: number, x: number, y: number, z: number, ax: number, ay: number, az: number]
const ready: Key = [1, 0, -0.12, 1.02, 0.369, -0.56, 0.744, 0.36]
const drive: Key = [0.36, 0.19, -0.458, 1.026, 0.301, -0.542, -0.026, 0.219]
const strokes: Record<Shot, Key[]> = {
  forehand: [
    [0, -0.86, -0.526, 1.1, -0.16, -0.46, 0.53, -0.68],
    [0.21, -0.42, -0.637, 0.958, 0.047, -0.93, -0.13, -0.32],
    drive,
    [0.54, 0.61, 0.08, 1.19, 0.531, 0.16, 0.26, 0.91],
    [0.7, 0.87, 0.302, 1.43, 0.391, 0.81, 0.55, 0.26],
    [0.84, 0.37, 0.145, 1.337, 0.43, 0.36, 0.89, 0.31],
    ready,
  ],
  backhand: [
    [0, 1.16, 0.363, 1.17, 0.204, 0.68, 0.61, -0.43],
    [0.21, 1.33, 0.392, 0.977, 0.286, 0.834, 0.19, -0.36],
    [0.36, 1.29, 0.459, 1.15, 0.356, 0.541, -0.15, 0.164],
    [0.53, 0.45, 0.086, 1.146, 0.512, 0.28, 0.179, 0.885],
    [0.75, -0.472, -0.525, 1.464, 0.213, -0.88, 0.588, 0.05],
    ready,
  ],
  // Compact block for a ball coming straight at the body. Present the
  // strings in front of the hips, then finish across the chest.
  centre: [
    [0, -0.47, -0.48, 1.18, 0.08, -0.81, 0.51, -0.24],
    // Carry the head above the wrist on the way across. Pointing the shaft
    // straight down the court here makes the face flip as it crosses centre.
    [0.2, -0.19, -0.484, 0.983, 0.26, -0.16, 0.46, 0.75],
    [0.28, 0.04, -0.43, 0.997, 0.334, 0.22, 0.298, 0.7],
    [DRIVE, 0.27, -0.377, 1.015, 0.397, 0.377, -0.015, 0.447],
    [0.56, 0.65, 0.147, 1.218, 0.488, 0.714, 0.237, 0.59],
    [0.75, 0.73, 0.277, 1.467, 0.371, 0.64, 0.7, 0.248],
    ready,
  ],
  volley: [
    [0, -0.31, -0.295, 1.15, 0.22, -0.802, 0.59, 0.06],
    drive,
    [0.63, 0.39, -0.167, 1.046, 0.549, -0.45, 0.352, 0.84],
    ready,
  ],
  serve: [
    [0, -0.625, -0.439, 1.54, -0.18, -0.033, 0.31, -0.98],
    [0.2, -0.265, -0.453, 1.693, 0.033, -0.22, 0.77, -0.597],
    [0.36, 0.075, -0.292, 1.84, 0.253, -0.088, 0.56, 0.147],
    [0.5, 0.445, -0.127, 1.63, 0.497, 0.024, 0.41, 0.87],
    [0.59, 0.554, 0.012, 1.394, 0.469, 0.531, 0.164, 0.649],
    [0.7, 0.687, 0.181, 1.109, 0.432, 0.707, -0.717, 0.04],
    // Lift the head outside the hip before returning across the chest.
    [0.84, 0.31, 0.03, 1.082, 0.42, 0.62, 0.56, 0.42],
    ready,
  ],
}

// Absolute targets in local metres. Turning the torso farther on a backhand
// lets the same right hand reach both sidelines. The wrist pulls in slightly
// at the limits of the arc to keep the target inside the two-link arm's reach.
function trackedKey({ sweep, lift }: RacketPose): Key {
  const side = sweep * sweep
  const yaw = 0.3 - 0.86 * sweep + 0.3 * side
  const x = -0.45 * sweep - 0.13 * (1 - side)
  const y = 1.072 + lift * (0.305 + 0.105 * lift)
  const z = 0.426 - 0.106 * side - 0.065 * lift * lift
  const azimuth = -1.25 * sweep - 0.215 * (1 - side)
  const pitch = 0.082 + 0.74 * lift
  const horizontal = Math.cos(pitch)
  return [0, yaw, x, y, z, horizontal * Math.sin(azimuth), Math.sin(pitch), horizontal * Math.cos(azimuth)]
}

export function strokeKey({ style, swing: phase, prep, blendFrom, tracked }: StrokePose) {
  if (tracked) return trackedKey(tracked)
  const keys = strokes[style === 'ready' || style === 'cheer' ? 'forehand' : style]
  let a = ready,
    b = keys[0],
    t = prep
  if (phase >= 0) {
    for (let i = 1; i < keys.length; i++) {
      a = keys[i - 1]
      b = keys[i]
      if (phase <= b[0]) break
    }
    t = Math.min(1, Math.max(0, (phase - a[0]) / (b[0] - a[0])))
    // Ease out of the backswing and recovery without stopping at contact.
    if (a[0] === 0) t *= t * (2 - t)
    if (b === ready) t = t * t * (3 - 2 * t)
  }
  // Blend a new backswing directly out of the preceding follow-through.
  // The renderer and collision solver must use the same interpolated pose.
  const blend = blendFrom && phase >= 0 ? Math.max(0, 1 - phase / 0.2) ** 2 : 0
  return a.map((v, i) => {
    const target = v + (b[i] - v) * t
    return blend && blendFrom ? target + (blendFrom[i] - target) * blend : target
  })
}

/** Centre of the racket strings in the same local coordinates as the rig. */
export function strings(pose: StrokePose) {
  const [, , x, y, z, ax, ay, az] = strokeKey(pose)
  const length = 0.585 / Math.hypot(ax, ay, az)
  return { x: x + length * ax, y: y + length * ay, z: z + length * az }
}

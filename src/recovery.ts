import type { RacketPose } from '../server/protocol'

// Remember the outward part of a phone gesture even if the hand pauses at
// full extension. Keep this state serializable for the display's rollback.
export const newPath = () => ({ x: 0, y: 0, returning: false })

export function pullingBack(path: ReturnType<typeof newPath>, from: RacketPose, to: RacketPose) {
  const dx = to.sweep - from.sweep
  const dy = to.lift - from.lift
  const distance = Math.hypot(dx, dy)
  const radius = Math.hypot(to.sweep, to.lift)
  const extent = Math.hypot(path.x, path.y)
  if (!to.power && radius < 0.055 && distance < 0.006) {
    Object.assign(path, newPath())
    return false
  }
  if (extent > 0) {
    // Project onto the original stroke so a curved return and a small
    // overshoot of neutral don't look like an opposite-side shot.
    const along = (dx * path.x + dy * path.y) / extent
    const position = (to.sweep * path.x + to.lift * path.y) / extent
    const margin = Math.min(0.12, 0.025 + extent * 0.16)
    if (position >= -margin && along < -0.35 * distance) {
      if (extent - position >= 0.024 || radius < 0.025) path.returning = true
      return true
    }
    // Hold through tiny changes of direction on the way back. A fresh
    // outward flick, or a deliberate sweep past centre, can start at once.
    if (path.returning && radius < margin) return true
  }
  if (to.power && distance >= 0.006 && dx * to.sweep + dy * to.lift > 0) {
    path.x = to.sweep
    path.y = to.lift
    path.returning = false
  }
  return false
}

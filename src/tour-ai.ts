export type Legend = 'vega' | 'sterling'

// These profiles belong to the far player. The display simulates both sides,
// so all decisions use samples from the game's rewindable random generator.
type Opponent = {
  reaction: number
  error: number
  pace: number
  width: number
  depth: number
  openCourt: number
}

const tour: Opponent[] = [
  // Leo plays down the middle. Mia introduces the two sidelines.
  { reaction: 0.39, error: 0.39, pace: 0.22, width: 0.65, depth: 7.4, openCourt: 0.5 },
  { reaction: 0.31, error: 0.29, pace: 0.39, width: 2.25, depth: 7.6, openCourt: 0.58 },
  // Kenji paints the corners. Sofia takes the next ball early from the net.
  { reaction: 0.25, error: 0.22, pace: 0.54, width: 3.28, depth: 8.95, openCourt: 0.85 },
  { reaction: 0.2, error: 0.17, pace: 0.64, width: 2.68, depth: 7.35, openCourt: 0.74 },
  // Viktor hits through the court. Leo now reads the player's favourite side.
  { reaction: 0.16, error: 0.13, pace: 0.87, width: 2.35, depth: 8.2, openCourt: 0.66 },
  { reaction: 0.11, error: 0.095, pace: 0.84, width: 3.1, depth: 8.2, openCourt: 0.82 },
]

const champions: Record<Legend, Opponent> = {
  vega: { reaction: 0.06, error: 0.045, pace: 0.86, width: 3.22, depth: 8.2, openCourt: 0.9 },
  sterling: { reaction: 0.08, error: 0.065, pace: 0.97, width: 2.96, depth: 8.1, openCourt: 0.78 },
}

export function opponent(stage: number, legend: Legend) {
  return stage === 7 ? champions[legend] : tour[stage - 1]
}

export function targetFor(stage: number) {
  return stage <= 2 ? 3 : stage <= 4 || stage === 7 ? 5 : 7
}

// The scorer chooses a legal diagonal. Vary the angle and depth within it.
export function tourServe(stage: number, legend: Legend, power: number, placement: number) {
  const attack = stage === 7 && legend === 'sterling'
  return {
    width: attack ? (placement < 0.5 ? 0.48 : 3.28) : 0.62 + 1.55 * power + 0.85 * placement,
    depth: 4.7 + 1.4 * power,
    duration: attack ? 0.78 : 1.35 - power * 0.47,
  }
}

export function tourReturn(
  stage: number,
  legend: Legend,
  power: number,
  fromZ: number,
  playerX: number,
  forehand: boolean,
  choice: number,
  placement: number,
) {
  const profile = opponent(stage, legend)
  const open = Math.abs(playerX) < 0.35 ? (placement < 0.5 ? -1 : 1) : -Math.sign(playerX)
  const side = choice < profile.openCourt ? open : -open
  const volley = Math.abs(fromZ) < 7.8
  const topspin = stage === 7 && legend === 'vega' && forehand
  // In the rematch Leo breaks the rhythm with an occasional short ball.
  const drop = stage === 6 && placement < 0.23
  const width = profile.width + (placement - 0.5) * (stage === 3 ? 0.26 : 0.8)
  const depth = drop ? 4.95 : profile.depth + (choice - 0.5) * 0.85
  const duration = 1.68 - 0.6 * power + 0.018 * (Math.abs(fromZ) - 10)
  return {
    x: side * width,
    z: depth,
    duration: drop ? 1.38 : volley ? duration - 0.14 : duration,
    spin: topspin ? 0.2 : 0,
  }
}

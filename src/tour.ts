/** Story progress lives on the display. A room or controller can be replaced between matches. */
export const SAVE_KEY = 'rally-rush.tour.v1'
export type Champion = 'vega' | 'sterling'
export const rivals = ['leo', 'mia', 'kenji', 'sofia', 'viktor', 'ace', 'vega', 'sterling']
export const rivalNames = ['Leo', 'Mia', 'Kenji', 'Sofia', 'Viktor', 'Leo', 'Vega', 'Sterling']
export const rivalColors = [
  '#28e5d1',
  '#ff7962',
  '#82a4ff',
  '#d48aff',
  '#ffbb36',
  '#ff7937',
  '#ff455d',
  '#ff64c9',
]

export const tour = [
  {
    place: 'Parkside',
    venue: 'Parkside Courts',
    surface: 'Hard',
    rank: 'Beginner',
    title: 'The first serve',
    rival: 4,
    line: 'Last one to Centre Court buys dinner. Deal?',
    tip: 'Swing as the ball comes close. A short flick is enough.',
    reward: 'Ice racket',
    points: 3,
  },
  {
    place: 'Beach Club',
    venue: 'Coral Beach Club',
    surface: 'Hard',
    rank: 'Easy',
    title: 'Wild card',
    rival: 5,
    line: 'Leo said you could rally. Let’s see how you handle the corners.',
    tip: 'Your player runs for you. Let them reach the ball before you swing.',
    reward: 'Aqua trail',
    points: 3,
  },
  {
    place: 'Tokyo',
    venue: 'Tokyo Rooftop',
    surface: 'Hard',
    rank: 'Intermediate',
    title: 'Above the city',
    rival: 6,
    line: 'I watched your qualifier. You always leave one corner open.',
    tip: 'Change your swing direction to send Kenji across the court.',
    reward: 'Midnight kit',
    points: 5,
  },
  {
    place: 'Melbourne',
    venue: 'Melbourne Arena',
    surface: 'Hard',
    rank: 'Intermediate+',
    title: 'Under pressure',
    rival: 7,
    line: 'Hear that crowd? They came for a fast match.',
    tip: 'Keep your swings compact. Sofia takes the ball early.',
    reward: 'Victory pose',
    points: 5,
  },
  {
    place: 'Dubai',
    venue: 'Dubai Nights',
    surface: 'Hard',
    rank: 'Advanced',
    title: 'After dark',
    rival: 8,
    line: 'That kid from your park is already in the semis. Can you keep up?',
    tip: 'Block the big serves with a quick flick just after the bounce.',
    reward: 'Solar trail',
    points: 7,
  },
  {
    place: 'London',
    venue: 'Crown Gardens',
    surface: 'Grass',
    rank: 'Expert',
    title: 'The reunion',
    rival: 9,
    line: 'Remember the park? One more win and we’re buying dinner on Centre Court.',
    tip: 'Leo remembers your favourite side. Mix up your returns.',
    reward: 'Silver cup',
    points: 7,
  },
  {
    place: 'Grand Final',
    venue: 'Centre Court',
    surface: 'Clay',
    rank: 'Legend',
    title: 'Match of a lifetime',
    rival: 10,
    line: 'Your friend saved you a seat in the stands. Make him wait.',
    tip: 'Vega is a lefty. Pull him wide and attack the other side.',
    reward: 'Vega unlocked',
    points: 5,
  },
] as const
export function chapter(level: number, legend: Champion) {
  const stage = tour[level - 1]
  return level === 7 && legend === 'sterling'
    ? {
        ...stage,
        rival: 11,
        surface: 'Hard',
        title: 'The power final',
        line: 'You’ve lifted that cup once. Let’s see you defend it.',
        tip: 'Sterling serves fast. Start with a short block, then change direction.',
        reward: 'Sterling unlocked',
      }
    : stage
}
export type Gear = {
  racket?: 'ice' | 'gold'
  outfit?: 'night'
  trail?: 'aqua' | 'solar'
  celebration?: boolean
  champion?: Champion
}
export type Progress = { stars: number[]; crowns: Champion[]; gear: Gear }
export type TourMatch = { level: number; legend: Champion; gear: Gear }
export function starCount(p: Progress) {
  return p.stars.reduce((a, b) => a + b, 0)
}
export function unlocked(p: Progress) {
  const next = p.stars.indexOf(0)
  return next < 0 ? 7 : next + 1
}
export function award(points: number[]) {
  return points[1] === 0 ? 3 : points[0] - points[1] >= 2 ? 2 : 1
}
export function complete(p: Progress, level: number, legend: Champion, points: number[]) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > unlocked(p) ||
    (level === 7 && legend === 'sterling' && !p.crowns.includes('vega'))
  )
    return
  const first = p.stars[level - 1] === 0
  const gold = starCount(p) === 21
  p.stars[level - 1] = Math.max(award(points), p.stars[level - 1])
  if (level === 7 && !p.crowns.includes(legend)) p.crowns.push(legend)
  if (first) {
    if (level === 1) p.gear.racket = 'ice'
    if (level === 2) p.gear.trail = 'aqua'
    if (level === 3) p.gear.outfit = 'night'
    if (level === 4) p.gear.celebration = true
    if (level === 5) p.gear.trail = 'solar'
  }
  if (!gold && starCount(p) === 21) p.gear.racket = 'gold'
}
export function readProgress(raw: string | null): Progress {
  const p: Progress = { stars: tour.map(() => 0), crowns: [], gear: {} }
  if (!raw) return p
  try {
    const saved = JSON.parse(raw)
    if (!Array.isArray(saved?.stars)) return p
    for (let i = 0; i < tour.length; i++) {
      const n = saved.stars[i]
      if (!Number.isInteger(n) || n < 1 || n > 3) break
      p.stars[i] = n
    }
    if (p.stars[6]) {
      p.crowns.push('vega')
      if (Array.isArray(saved.crowns) && saved.crowns.includes('sterling')) p.crowns.push('sterling')
    }
    const gear = saved.gear ?? {}
    if ((gear.racket === 'gold' && starCount(p) === 21) || (gear.racket === 'ice' && p.stars[0]))
      p.gear.racket = gear.racket
    if ((gear.trail === 'aqua' && p.stars[1]) || (gear.trail === 'solar' && p.stars[4]))
      p.gear.trail = gear.trail
    if (gear.outfit === 'night' && p.stars[2]) p.gear.outfit = 'night'
    if (gear.celebration === true && p.stars[3]) p.gear.celebration = true
    if (p.crowns.includes(gear.champion)) p.gear.champion = gear.champion
  } catch {
    /* Ignore unreadable saves. */
  }
  return p
}
export function loadProgress() {
  try {
    return readProgress(localStorage.getItem(SAVE_KEY))
  } catch {
    return readProgress(null)
  }
}
export function saveProgress(progress: Progress) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(progress))
    return true
  } catch {
    return false
  }
}
export function storyLineup(chars: number[], stage: TourMatch) {
  const ids = [...chars]
  ids[2] = chapter(stage.level, stage.legend).rival
  const hero = stage.gear.champion === 'vega' ? 10 : stage.gear.champion === 'sterling' ? 11 : undefined
  if (hero && hero !== ids[2]) ids[0] = hero
  return ids
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  award,
  chapter,
  complete,
  readProgress,
  starCount,
  storyLineup,
  tour,
  unlocked,
} from '../src/tour.ts'

test('seven wins unlock the alternate champion, replays keep best stars and can unlock gold', () => {
  const p = readProgress(null)
  complete(p, 7, 'sterling', [10, 0])
  assert.equal(starCount(p), 0)
  for (let i = 1; i <= 7; i++) {
    assert.equal(unlocked(p), i)
    if (i === 7) {
      complete(p, 7, 'sterling', [10, 0])
      assert.equal(p.stars[6], 0)
    }
    complete(p, i, 'vega', [tour[i - 1].points, i === 3 ? 2 : 0])
  }
  assert.deepEqual(p.crowns, ['vega'])
  assert.equal(starCount(p), 20)
  complete(p, 3, 'vega', [5, 4])
  assert.equal(starCount(p), 20)
  complete(p, 3, 'vega', [5, 0])
  complete(p, 7, 'sterling', [10, 8])
  assert.equal(starCount(p), 21)
  assert.equal(p.gear.racket, 'gold')
  assert.deepEqual(p.crowns, ['vega', 'sterling'])
  assert.deepEqual(readProgress(JSON.stringify(p)), p)
  assert.equal(award([10, 11]), 1) // a two-set win can have a negative total point differential
})
test('corrupt storage cannot skip matches, unlock gear or supply athlete names', () => {
  const fresh = readProgress(null)
  assert.deepEqual(readProgress('{'), fresh)
  assert.deepEqual(
    readProgress(
      JSON.stringify({ stars: [0, 3, 3, 3, 3, 3, 3], gear: { outfit: 'night', champion: 'vega' } }),
    ),
    fresh,
  )
  assert.deepEqual(readProgress(JSON.stringify({ stars: [2, 4, 3] })).stars, [2, 0, 0, 0, 0, 0, 0])
})
test('story players can face either legend without placing one mesh on both sides', () => {
  assert.equal(chapter(7, 'sterling').rival, 11)
  assert.equal(chapter(7, 'vega').rival, 10)
  const cast = [1, 2, 3, 0]
  assert.deepEqual(storyLineup(cast, { level: 7, legend: 'vega', gear: { champion: 'vega' } }), [1, 2, 10, 0])
  assert.deepEqual(
    storyLineup(cast, { level: 7, legend: 'sterling', gear: { champion: 'vega' } }),
    [10, 2, 11, 0],
  )
  assert.deepEqual(cast, [1, 2, 3, 0])
})

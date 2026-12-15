import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game, type GameEvent } from '../src/game'
import { HZ, Rollback } from '../src/rollback'

// Start a real deciding rally. Stage one plays out a winning return and
// the final leaves the left-handed champion's countershot unanswered.
function rally(story?: number, lag = 0, decider = true) {
  const game = new Game({ mode: 'singles', story, humans: new Set([0]), seed: 3 })
  game.score = story ? [game.target - 1, game.target - 1] : [2, 6]
  if (story === 7 && decider) game.sets = [1, 1]
  game.replayPoint()
  const net = new Rollback(game, 0)
  const events: GameEvent[] = []
  let scheduled = -1
  let at = Infinity
  let predicted = false
  for (let now = 0; now <= 10_000; now += 10) {
    const returning = story === 1 && game.phase === 'flight' && game.contactTime - game.time < 0.1
    if (game.receiver === 0 && game.turn !== scheduled && (game.awaitingServe || returning)) {
      scheduled = game.turn
      at = now
    }
    if (now >= at + lag) {
      assert.ok(net.swing(0, 0.8, at, now))
      at = Infinity
    }
    const tick = net.advance(now)
    events.push(...tick)
    if (tick.some((e) => e.type === 'point')) return { game, net, events, now, predicted }
    if (game.phase === 'over') predicted = true
    assert.equal(net.replayFrames().length, 0, 'a speculative frame escaped rollback')
  }
  throw Error('point did not finish')
}

test('a confirmed story highlight shows just the decisive shot, including the left-handed windup', () => {
  const { game, net, events, now, predicted } = rally(7)
  assert.equal(predicted, true)
  assert.equal(game.winner, 1)
  assert.equal(events.filter((e) => e.type === 'over').length, 1)
  const frames = net.replayFrames()
  assert.ok(frames.length > HZ)
  const start = frames[0]
  const last = frames.at(-1)!
  assert.ok(last.time - start.time <= 2.6 + 1e-8)
  assert.equal(start.turn, last.turn - 1)
  assert.equal(
    frames.findIndex((g) => g.turn === last.turn),
    Math.round(HZ * 0.13),
  )
  for (const [i, sample] of frames.entries()) {
    assert.ok(sample instanceof Game && sample.leftHanded(2))
    assert.equal(sample.ball.visible, true)
    assert.ok(Math.abs(sample.time - start.time - i / HZ) < 1e-8, 'missing or repeated frame')
  }
  // Playback doesn't advance the live game or emit another round of cues.
  const live = structuredClone(game)
  last.ball.z += 5
  assert.deepEqual(structuredClone(game), live)
  assert.deepEqual(net.advance(now + 200), [])
  assert.equal(net.replayFrames().at(-1)!.time, last.time)
  net.reset(now + 200)
  assert.equal(net.replayFrames().length, 0)
})

test('a 330 ms late winning return yields the same highlight after correction', () => {
  const onTime = rally(1)
  const delayed = rally(1, 330)
  assert.equal(delayed.game.winner, 0)
  assert.ok(delayed.net.replayFrames().length > HZ)
  assert.deepEqual(delayed.net.replayFrames(), onTime.net.replayFrames())
  assert.deepEqual(delayed.events, onTime.events)
})

test('ordinary singles and nondecisive championship sets have no match replay', () => {
  const ordinary = rally()
  assert.equal(ordinary.game.phase, 'over')
  assert.deepEqual(ordinary.net.replayFrames(), [])
  const opener = rally(7, 0, false)
  assert.deepEqual(opener.game.sets, [0, 1])
  assert.deepEqual(opener.net.replayFrames(), [])
})

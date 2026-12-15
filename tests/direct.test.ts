import test from 'node:test'
import assert from 'node:assert/strict'
import { Inbox, parseInput } from '../src/direct.ts'
import { lead, racketFrame, type Trace } from '../src/lead.ts'

const pose = { sweep: 0.2, lift: -0.1, twist: 0.3, power: 0.6 }

test('direct packets are validated, clamped and dated like relay packets', () => {
  const now = 1_000_000
  const packet = (msg: unknown) => parseInput(JSON.stringify(msg), now)
  assert.deepEqual(packet({ type: 'pose', seq: 5, at: now - 20, pose }), {
    type: 'pose',
    seq: 5,
    at: now - 20,
    pose,
  })
  assert.deepEqual(
    packet({ type: 'pose', seq: 6, at: now, pose: { sweep: 4, lift: -9, twist: 0, power: -1 } }),
    {
      type: 'pose',
      seq: 6,
      at: now,
      pose: { sweep: 1, lift: -1, twist: 0, power: 0 },
    },
  )
  assert.equal(packet({ type: 'pose', seq: 7, at: now, pose: null })?.type, 'pose')
  assert.deepEqual(packet({ type: 'swing', seq: 8, at: now, power: 3, turn: 2 }), {
    type: 'swing',
    seq: 8,
    at: now,
    power: 1,
    turn: 2,
  })
  // The seat comes from the channel, never from the packet.
  assert.equal(
    (packet({ type: 'pose', seq: 9, at: now, pose, seat: 3 }) as Record<string, unknown>).seat,
    undefined,
  )
  for (const bad of [
    { type: 'pose', seq: 1.5, at: now, pose },
    { type: 'pose', seq: -1, at: now, pose },
    { type: 'pose', seq: 1, at: now - 1300, pose },
    { type: 'pose', seq: 1, at: now + 300, pose },
    { type: 'pose', seq: 1, at: now, pose: { ...pose, lift: 'x' } },
    { type: 'pose', seq: 1, at: now, pose: { sweep: 0 } },
    { type: 'swing', seq: 1, at: now, power: null },
    { type: 'swing', seq: 1, at: now, power: 1, turn: -2 },
    { type: 'signal', seq: 1, at: now },
    { type: 'pose', seq: 1, at: now, pose, pad: 'x'.repeat(400) },
  ])
    assert.equal(packet(bad), undefined, JSON.stringify(bad).slice(0, 80))
  assert.equal(parseInput('{not json', now), undefined)
  assert.equal(parseInput(new ArrayBuffer(4), now), undefined)
})

test('the first copy of each input wins across both paths', () => {
  const inbox = new Inbox()
  const base = Date.now()
  assert.equal(inbox.accept(0, base + 2), 'fresh')
  assert.equal(inbox.accept(0, base + 2), undefined, 'relay copy of a direct packet')
  assert.equal(inbox.accept(0, base + 1), 'late', 'an older input missing from the faster path')
  assert.equal(inbox.accept(0, base + 1), undefined)
  assert.equal(inbox.accept(0, base + 3), 'fresh')
  // Seats are independent.
  assert.equal(inbox.accept(2, base + 2), 'fresh')
  // Far older packets belong to an abandoned stream.
  assert.equal(inbox.accept(0, base - 1000), undefined)
  for (let i = 4; i < 1200; i++) assert.equal(inbox.accept(0, base + i), 'fresh')
  assert.equal(inbox.accept(0, base + 3), undefined)
  // A different phone in the same seat starts its own sequence.
  inbox.reset(0)
  assert.equal(inbox.accept(0, 50), 'fresh')
})

test('the display lead starts on the first moving segment and never continues a stop or reversal', () => {
  const at = (t: number, sweep: number, power = 0.6, lift = 0): Trace => ({
    at: t,
    got: t + 40,
    pose: { sweep, lift, twist: 0, power },
  })
  const moving = [at(0, 0), at(16, 0.05), at(32, 0.1)]
  const ahead = lead(moving, 75)!
  assert.ok(ahead.sweep > 0.1 && ahead.sweep <= 0.2 + 1e-9, 'bounded lead in the stroke direction')
  assert.equal(ahead.twist, 0)
  // Very fast strokes are capped.
  assert.ok(lead([at(0, -0.6), at(16, -0.2), at(32, 0.2)], 75)!.sweep <= 0.3 + 1e-9)
  // Stop: power drops to zero on the newest sample.
  assert.equal(lead([at(0, 0), at(16, 0.05), at(32, 0.05, 0)], 75), undefined)
  // Reversal.
  assert.equal(lead([at(0, 0), at(16, 0.05), at(32, 0.02)], 75), undefined)
  // No further samples: the lead fades out, then disappears.
  const fading = lead(moving, 72 + 45)!
  assert.ok(fading.sweep < ahead.sweep && fading.sweep > 0.1)
  assert.equal(lead(moving, 72 + 60), undefined)
  // A gap in the stream.
  assert.equal(lead([at(0, 0), at(16, 0.05), at(90, 0.1)], 140), undefined)
  const first = lead(moving.slice(1), 75)!
  assert.ok(
    first.sweep > 0.1 && first.sweep <= 0.125,
    'first segment lead is at most half the measured travel',
  )
  assert.equal(lead(moving.slice(2), 75), undefined)
})

test('the first frame shows the newest forehand or backhand without changing the measured pose', () => {
  const sample = (at: number, sweep: number, power = 0.5): Trace => ({
    at,
    got: at + 1,
    pose: { sweep, lift: 0, twist: 0, power },
  })
  for (const sign of [-1, 1]) {
    const first = sample(0, 0, 0)
    const start = sample(16, sign * 0.05, 0.08)
    const turn = sample(24, -sign * 0.06)
    const trace = [first, start, turn]
    const original = structuredClone(trace)
    assert.deepEqual(racketFrame([start], 17).pose, start.pose)
    const onset = racketFrame([first, start], 17)
    assert.ok(onset.pose.sweep * sign >= 0.05)
    assert.equal(onset.path.length, 2)
    const reversed = racketFrame(trace, 25)
    assert.deepEqual(reversed.pose, turn.pose)
    assert.equal(reversed.path.length, 2, 'old direction has been cleared')
    assert.equal(racketFrame(trace, 90).path.length, 0, 'no stale streak')
    const stopped = sample(28, turn.pose.sweep, 0)
    assert.deepEqual(racketFrame([...trace, stopped], 29), { pose: stopped.pose, path: [] })
    assert.deepEqual(trace, original, 'animation must never mutate the sensor inputs')
  }
})

test('drawing extra frames cannot advance a held racket or manufacture a swing from a wrist roll', () => {
  const samples = [0, 1, 2].map((step) => ({
    at: step * 16,
    got: step * 16 + 1,
    pose: { sweep: step * 0.03, lift: 0, twist: 0, power: 0.4 },
  }))
  const first = racketFrame(samples, 33)
  assert.ok(first.path.length > 1)
  for (const now of [37, 41, 49, 57]) assert.deepEqual(racketFrame(samples, now), first)
  const twist = { at: 48, got: 49, pose: { ...samples[2].pose, twist: 0.9 } }
  assert.deepEqual(racketFrame([...samples, twist], 49), { pose: twist.pose, path: [] })
  assert.deepEqual(racketFrame(samples, 100), { pose: samples[2].pose, path: [] })
})

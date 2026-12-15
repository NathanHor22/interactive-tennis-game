// Run with node --import tsx --test art/check-poses.mjs from the project root.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createAthlete } from '../src/athletes.ts'
import { DRIVE, strings, strokeKey } from '../src/strokes.ts'

function loadLocalModels(t) {
  // Parse the actual binary assets while skipping the network transport.
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async function (url) {
    const bytes = await readFile(new URL('../public' + url, import.meta.url))
    return this.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
  })
}

test('all four exported athletes reach the same ball at the impact frame', async (t) => {
  loadLocalModels(t)
  for (let id = 0; id < 4; id++) {
    const player = await createAthlete(id)
    const hand = player.root.getObjectByName('HandR')
    assert.ok(hand?.isBone, 'missing racket attachment on player ' + id)
    for (const [style, x, y, z] of [
      ['forehand', -1, 1, 0.52],
      ['backhand', 1, 1, 0.52],
      ['centre', 0, 1, 0.844],
      ['serve', -0.38, 2.4, 0.4],
      ['volley', -1, 1, 0.52],
    ]) {
      for (let tick = -1; tick <= 100; tick++) {
        const pose = {
          style,
          time: 3 + tick / 200,
          speed: 0.67,
          dx: -0.5,
          swing: tick < 0 ? -1 : tick / 100,
          prep: tick < 0 ? 1 : 0,
        }
        player.update(pose)
        player.root.updateMatrixWorld()
        const centre = hand.localToWorld(new Vector3(-0.585, 0, 0))
        assert.ok(Number.isFinite(centre.lengthSq()), 'non-finite racket transform')
        if (tick >= 0) {
          assert.ok(centre.distanceTo(strings(pose)) < 0.001, 'collision and visible racket diverged')
        }
        if (tick === 36) {
          const error = centre.distanceTo(new Vector3(x, y, z))
          assert.ok(error < 0.01, 'player ' + id + ' ' + style + ' error ' + error + 'm')
        }
      }
    }
  }
})

test('the racket turns smoothly through a centre block and a serve recovery at 60 Hz', async (t) => {
  loadLocalModels(t)
  for (let id = 0; id < 4; id++) {
    const player = await createAthlete(id)
    const hand = player.root.getObjectByName('HandR')
    for (const [style, windup] of [
      ['centre', 0.1],
      ['serve', 0.155],
    ]) {
      const prep = style === 'centre' ? 1 - windup / 0.67 : 0
      const blendFrom = strokeKey({ style, swing: -1, prep })
      // Check both alignments of the 60 Hz display against 120 Hz simulation ticks.
      const rotations = []
      for (let tick = 0; tick <= Math.ceil((windup + 0.285) * 120); tick++) {
        const time = tick / 120
        const swing =
          time < windup ? (DRIVE * time) / windup : DRIVE + ((1 - DRIVE) * (time - windup)) / 0.285
        player.update({ style, time, speed: 0, dx: 0, prep: 0, swing, blendFrom })
        const current = hand.getWorldQuaternion(new Quaternion())
        rotations.push(current)
        if (tick < 2) continue
        const turn = current.angleTo(rotations[tick - 2])
        assert.ok(
          turn < Math.PI / 3,
          `${style} flipped ${Math.round((turn * 180) / Math.PI)}° at tick ${tick}`,
        )
      }
    }
  }
})

test('phone tracking holds the actual strings in place and follows the measured sweep, lift and twist', async (t) => {
  loadLocalModels(t)
  for (let id = 0; id < 4; id++) {
    const player = await createAthlete(id)
    const hand = player.root.getObjectByName('HandR')
    const head = player.root.getObjectByName('Head')
    const base = { style: 'ready', time: 0, speed: 0, dx: 0, swing: -1, prep: 0 }
    function sample(sweep, lift, twist, { power = 0, ...extra } = {}) {
      const pose = { ...base, ...extra, tracked: { sweep, lift, twist, power } }
      player.update(pose)
      player.root.updateMatrixWorld()
      const centre = hand.localToWorld(new Vector3(-0.585, 0, 0))
      const grip = hand.getWorldPosition(new Vector3())
      const face = head.localToWorld(new Vector3(0, 0.2, 0))
      const rotation = hand.getWorldQuaternion(new Quaternion())
      assert.ok(centre.distanceTo(strings(pose)) < 0.001, 'tracked racket pose diverged from collision')
      assert.ok(grip.distanceTo(face) > 0.31 && centre.distanceTo(face) > 0.53, 'racket too close to face')
      return { centre, rotation }
    }
    const neutral = sample(0, 0, 0)
    assert.ok(neutral.centre.distanceTo(new Vector3(-0.25, 1.12, 1)) < 0.01)
    assert.ok(sample(1, 0, 0).centre.x < -0.99)
    assert.ok(sample(-1, 0, 0).centre.x > 0.99)
    assert.ok(sample(0, -1, 0).centre.y < 0.55)
    assert.ok(sample(0, 1, 0).centre.y > 1.9)
    const turned = sample(0, 0, 1)
    assert.ok(turned.centre.distanceTo(neutral.centre) < 0.001)
    assert.ok(Math.abs(turned.rotation.angleTo(neutral.rotation) - Math.PI / 2) < 0.001)

    for (const lift of [-1, -0.5, -0.1, 0, 0.5, 1]) {
      for (const twist of [-1, 0, 1]) {
        let last
        for (let i = -24; i <= 24; i++) {
          const sweep = i / 24
          const held = sample(sweep, lift, twist)
          const running = sample(sweep, lift, twist, {
            style: i % 2 ? 'serve' : 'cheer',
            time: 40 + i / 10,
            speed: 1,
            dx: i % 2 ? -1 : 1,
            power: 1,
            swing: 0.36,
            prep: 1,
          })
          assert.ok(held.centre.distanceTo(running.centre) < 0.001, 'auto-run moved the racket')
          assert.ok(held.rotation.angleTo(running.rotation) < 0.001, 'auto-animation rotated the racket')
          if (last) {
            assert.ok(last.centre.x > held.centre.x, 'sweep reversed')
            assert.ok(last.rotation.angleTo(held.rotation) < 0.08, 'racket face flipped')
          }
          last = held
        }
      }
    }
  }
})

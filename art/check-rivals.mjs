// node --import tsx --test art/check-rivals.mjs
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createAthlete } from '../src/athletes.ts'
import { strings } from '../src/strokes.ts'
import { rivals } from '../src/tour.ts'

test('the eight tournament rivals use their own mesh and reach contact with the shared racket rig', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async function (url) {
    const bytes = await readFile(new URL('../public' + url, import.meta.url))
    return this.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
  })
  for (const [index, key] of rivals.entries()) {
    const player = await createAthlete(index + 4)
    const hand = player.root.getObjectByName('HandR')
    assert.ok(hand?.isBone, key)
    const meshes = []
    player.root.traverse((o) => {
      if (o.isSkinnedMesh) meshes.push(o)
    })
    assert.equal(meshes.length, 1)
    const [mesh] = meshes
    assert.ok(mesh.name.toLowerCase().startsWith(key), 'wrong mesh for ' + key)
    const { color, position, skinWeight, skinIndex } = mesh.geometry.attributes
    assert.equal(color.count, position.count)
    let frameVertices = 0
    for (let i = 0; i < position.count; i++) {
      if (position.getX(i) >= -0.6) continue
      assert.equal(mesh.skeleton.bones[skinIndex.getX(i)], hand)
      assert.equal(skinWeight.getX(i), 1)
      frameVertices++
    }
    assert.ok(frameVertices > 600, 'missing racket on ' + key)
    for (const style of ['serve', 'volley', 'centre', 'forehand', 'backhand']) {
      const pose = { style, speed: 1, time: 4.5, dx: 0.9, dz: 0.3, prep: 0, swing: 0.36 }
      player.update(pose)
      player.root.updateMatrixWorld()
      const sweetSpot = hand.localToWorld(new Vector3(-0.585, 0, 0))
      assert.ok(sweetSpot.distanceTo(strings(pose)) < 0.001, key + ' ' + style)
    }
  }
})

test('tournament portraits have a transparent margin above the character and on both sides', async () => {
  for (const key of rivals) {
    const bytes = await readFile(new URL('../public/rivals/' + key + '.png', import.meta.url))
    const { data, info } = await sharp(bytes)
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width, height } = info
    assert.equal(width, height)
    assert.ok(data[width * Math.floor(height / 2) + Math.floor(width / 2)] > 245, key)
    assert.ok(
      data.subarray(0, width * 3).every((a) => a === 0),
      'hair cropped on ' + key,
    )
    for (let y = 0; y < height; y++) {
      assert.equal(data[y * width], 0, key)
      assert.equal(data[y * width + width - 1], 0, key)
    }
  }
})

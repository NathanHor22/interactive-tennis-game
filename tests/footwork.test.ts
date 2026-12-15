import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createAthlete } from '../src/athletes'
import { COURT } from '../src/game'
import { DRIVE, strings } from '../src/strokes'

test('the running rig plants each foot, lifts the opposite knee and keeps the racket on target', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url: string) => {
    const bytes = await readFile(new URL('../public' + url, import.meta.url))
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  })
  const player = await createAthlete(0)
  const bone = (name: string) => player.root.getObjectByName(name)!
  const position = (name: string) => bone(name).getWorldPosition(new Vector3())
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.6, 0.8],
    [-0.8, -0.6],
  ]) {
    const run = { speed: 1, dx, dz, prep: 0, swing: -1, style: 'ready' } as const
    let planted: Vector3 | undefined
    const highKnees = new Set<string>()
    const highHeels = new Set<string>()
    for (let i = 0; i <= 80; i++) {
      const stride = i * 0.04
      const pose = { ...run, stride, time: stride / 8.1 }
      player.update(pose)
      player.root.updateMatrixWorld()
      const left = position('FootL').add(new Vector3(stride * dx * COURT.scaleX, 0, stride * dz))
      planted ??= left
      if (stride <= 0.2) assert.ok(left.distanceTo(planted) < 0.001, 'foot slid during push-off')
      assert.ok(position('CalfL').distanceTo(position('CalfR')) > 0.16, 'knees crossed')
      for (const side of ['L', 'R']) {
        const shoe = bone('Foot' + side)
        const heel = shoe.localToWorld(new Vector3(0, -0.125, -0.09))
        const toe = shoe.localToWorld(new Vector3(0, -0.125, 0.19))
        assert.ok(Math.min(heel.y, toe.y) >= 0, 'shoe passed through the court')
        if (heel.y > 0.35 && heel.y > toe.y + 0.12) highHeels.add(side)
        if (position('Calf' + side).y > 0.66) highKnees.add(side)
      }
      const shot = { ...pose, style: 'centre' as const, swing: DRIVE }
      player.update(shot)
      const head = bone('HandR').localToWorld(new Vector3(-0.585, 0, 0))
      assert.ok(head.distanceTo(strings(shot)) < 0.001, 'footwork displaced the strike')
    }
    assert.equal(highKnees.size, 2)
    assert.equal(highHeels.size, 2)
  }
})

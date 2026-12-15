import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test, type TestContext } from 'node:test'
import { SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createAthlete } from '../src/athletes'
import { COURT } from '../src/game'
import { runCycle } from '../src/locomotion'

const run = { time: 0, speed: 1, dx: 0, dz: 1, style: 'ready', prep: 0, swing: -1 } as const

function localModels(t: TestContext) {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url: string) => {
    const bytes = await readFile(new URL('../public' + url, import.meta.url))
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  })
}

test('the shuffle into a backpedal keeps both feet clear of each other and plants both soles', async (t) => {
  localModels(t)
  const player = await createAthlete(1)
  const bone = (name: string) => player.root.getObjectByName(name)!
  const position = (name: string) => bone(name).getWorldPosition(new Vector3())
  for (const direction of [-1, 1]) {
    let previous = 0
    for (let degree = 0; degree <= 180; degree++) {
      const dx = direction * Math.sin((Math.PI * degree) / 180)
      const dz = Math.cos((Math.PI * degree) / 180)
      const { heading } = runCycle({ speed: 1, dx, dz })
      assert.ok(Math.abs(heading - previous) < 0.18, 'abrupt hip reversal')
      previous = heading
      if (degree % 5 !== 0) continue
      for (const speed of [0.55, 1]) {
        for (let tick = 0; tick <= 36; tick++) {
          player.update({ ...run, speed, dx, dz, stride: tick / 10 })
          player.root.updateMatrixWorld()
          assert.ok(position('CalfL').distanceTo(position('CalfR')) > 0.16, 'knees crossed')
          assert.ok(position('FootL').distanceTo(position('FootR')) > 0.16, 'shoes crossed')
          for (const side of ['L', 'R']) {
            const foot = bone('Foot' + side)
            for (const z of [-0.09, 0.19]) {
              assert.ok(foot.localToWorld(new Vector3(0, -0.125, z)).y >= 0, 'shoe below ground')
            }
          }
        }
      }
      for (const [side, contact] of [
        ['R', 1.8],
        ['L', 3.6],
      ] as const) {
        let planted: Vector3 | undefined
        for (const offset of [-0.2, -0.1, 0, 0.1, 0.2]) {
          player.update({ ...run, dx, dz, stride: contact + offset })
          const foot = position('Foot' + side).add(new Vector3(dx * COURT.scaleX * offset, 0, dz * offset))
          planted ??= foot
          assert.ok(foot.distanceTo(planted) < 0.001, 'sliding foot')
        }
      }
    }
  }
})

test('arms counter the sprinting legs, and replaying distance restores the same pose', async (t) => {
  localModels(t)
  const player = await createAthlete(0)
  const pose = (stride: number) => {
    player.update({ ...run, stride, time: stride / 8.1 })
    player.root.updateMatrixWorld()
    const at = (name: string) => player.root.getObjectByName(name)!.getWorldPosition(new Vector3())
    return { arms: at('HandL').z - at('HandR').z, legs: at('FootL').z - at('FootR').z, waist: at('Hips') }
  }
  const first = pose(0.9)
  const second = pose(2.7)
  assert.ok(first.arms > 0.4 && first.legs < -0.5)
  assert.ok(second.arms < -0.4 && second.legs > 0.5)
  assert.ok(first.waist.y - pose(3.6).waist.y > 0.055, 'missing landing compression')
  assert.deepEqual(pose(0.9), first)
})

test('equipment and the fist pump are isolated to the chosen athlete and can be reset', async (t) => {
  localModels(t)
  const player = await createAthlete(0)
  const other = await createAthlete(0)
  const mesh = player.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh
  const template = (other.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh).geometry
  const original = template.attributes.color.array.slice()
  const cheer = () => {
    player.update({ ...run, speed: 0, style: 'cheer', time: 0.23 })
    return player.root.getObjectByName('FootL')!.getWorldPosition(new Vector3())
  }
  const plain = cheer()
  player.setGear({ racket: 'ice', outfit: 'night', celebration: true })
  assert.ok(cheer().y > plain.y + 0.1)
  const ice = mesh.geometry.attributes.color.array.slice()
  assert.notDeepEqual(ice, original)
  player.setGear({ racket: 'gold', outfit: 'night' })
  assert.notDeepEqual(mesh.geometry.attributes.color.array, ice)
  assert.deepEqual(template.attributes.color.array, original)
  player.setGear()
  assert.equal(mesh.geometry, template)
  assert.deepEqual(cheer(), plain)
})

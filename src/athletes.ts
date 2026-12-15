import { Bone, Euler, Group, MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'

import { DRIVE, strokeKey, type StrokePose } from './strokes'
import { runCycle, type Footwork } from './locomotion'

export interface AthletePose extends StrokePose, Footwork {
  /** Absolute time in seconds. */
  time: number
}
export interface Athlete {
  root: Group
  update(pose: AthletePose): void
}

const loader = new GLTFLoader()
const models = new Map<number, Promise<Group>>()
const modelsById = ['kai', 'nia', 'ravi', 'mei']
const { clamp } = MathUtils
const down = new Vector3(0, -1, 0)
const up = new Vector3(0, 1, 0)
const forward = new Vector3(0, 0, 1)
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z)
const rotate = (pitch: number, yaw: number, roll: number) =>
  new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'))

type Bones = Record<string, Bone>
// Analytic two-link solve. Pole is the preferred bending direction so elbows
// stay outside the torso and knees always point towards the planted feet.
function limb(
  upper: Bone,
  lower: Bone,
  end: Bone,
  start: Vector3,
  target: Vector3,
  pole: Vector3,
  parentQ: Quaternion,
  tipQ: Quaternion,
) {
  const axis = target.clone().sub(start)
  const a = lower.position.length(),
    b = end.position.length()
  const distance = clamp(axis.length(), Math.abs(a - b) + 0.003, a + b - 0.0001)
  axis.normalize()
  const along = (distance * distance + a * a - b * b) / (2 * distance)
  const height = Math.sqrt(Math.max(0, a * a - along * along))
  pole.addScaledVector(axis, -axis.dot(pole)).normalize()
  const upperDir = axis.clone().multiplyScalar(along).addScaledVector(pole, height).normalize()
  const lowerDir = axis
    .multiplyScalar(distance - along)
    .addScaledVector(pole, -height)
    .normalize()
  const upQ = new Quaternion().setFromUnitVectors(down, upperDir)
  const lowQ = new Quaternion().setFromUnitVectors(down, lowerDir)
  upper.quaternion.copy(parentQ).invert().multiply(upQ)
  lower.quaternion.copy(upQ).invert().multiply(lowQ)
  end.quaternion.copy(lowQ).invert().multiply(tipQ)
}

// Racket bind pose points down local -X and its strings face local +Z.
function grip(direction: Vector3, twist?: number) {
  const x = direction.clone().negate()
  // A tracked racket passes straight through +Z. Keep its face continuous
  // across that heading by projecting world up onto the shaft's normal plane.
  const y = twist === undefined ? forward.clone().cross(x) : up.clone().projectOnPlane(x)
  if (y.lengthSq() < 0.001) y.set(0, 1, 0)
  y.normalize()
  if (twist !== undefined) y.applyAxisAngle(direction, (twist * Math.PI) / 2)
  const z = x.clone().cross(y)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
}

function posePlayer(b: Bones, id: number, p: AthletePose) {
  const tracked = p.tracked
  const style = tracked ? 'ready' : p.style
  const t = p.time
  const celebrate = style === 'cheer'
  const stroke = style === 'backhand' || style === 'serve' || style === 'volley' ? style : 'forehand'
  const swing = celebrate || tracked ? -1 : p.swing
  const prep = celebrate || tracked ? 0 : clamp(p.prep, 0, 1)
  const dx = clamp(p.dx, -1, 1)
  const { run, step, weight, heading, bob, foot } = runCycle(p)
  const idle = tracked ? 0 : Math.sin(t * 3 + id)
  const jump = celebrate ? Math.max(0, Math.sin(t * 8)) : 0
  const contact = swing < 0 ? 0 : Math.max(0, 1 - Math.abs(swing - DRIVE) * 2.35)
  // Settle the shoulders for the shot without freezing the runner's feet.
  const drive = tracked || swing >= 0 || celebrate ? 0 : run * (1 - prep)
  const raise = style === 'serve' ? Math.max(prep, contact) : 0
  const [, yaw, hx, hy, hz, ax, ay, az] = strokeKey(p)
  const lean = tracked ? 0.08 - 0.15 * tracked.lift : 0.1 + drive * 0.16 + prep * 0.055 - raise * 0.17
  const waist =
    0.842 + 0.006 * idle + bob * (tracked ? 0.3 : 1 - contact) + 0.135 * jump - 0.019 * prep + 0.055 * raise
  const turn = heading * run
  const sway = 0.037 * weight * drive
  const hips = rotate(0, 0.24 * yaw + 0.81 * turn + run * step * 0.11, -0.076 * weight * run)
  const chest = rotate(lean, yaw + drive * (0.42 * heading - 0.16 * step), -dx * 0.2 * drive)
  b.Hips.position.set(0.016 * idle * (1 - contact) + sway * Math.cos(turn), waist, -sway * Math.sin(turn))
  b.Hips.quaternion.copy(hips)
  b.Chest.quaternion.copy(hips).invert().multiply(chest)
  b.Head.quaternion
    .copy(chest)
    .invert()
    .multiply(
      rotate(celebrate ? -0.29 : lean * 0.25 - raise * 0.32, yaw * 0.3 + 0.13 * dx * run, 0.029 * idle),
    )
  // Avoid blinking at contact. Eyes, brows and mouth pivot independently so
  // their poses work on each face shape without changing the head silhouette.
  const blink = (t + id * 0.83) % (3.6 + 0.16 * id)
  b.Eyes.scale.y = 1 - 0.91 * Math.max(0, 1 - Math.abs(blink - 1.6) / 0.079) * (1 - Math.max(contact, prep))
  b.Brows.position.y = 0.241 + 0.004 * idle + 0.012 * jump - 0.005 * prep
  b.Smile.scale.y = celebrate ? 1.27 : 0.97 - 0.32 * prep
  if (b.Puff) b.Puff.rotation.x = 0.029 * idle + 0.13 * step * run - 0.16 * jump
  const shoulders = b.Hips.position.clone().add(b.Chest.position.clone().applyQuaternion(hips))

  for (const s of [-1, 1]) {
    const side = s < 0 ? 'R' : 'L'
    const start = b.Hips.position.clone().add(b['Thigh' + side].position.clone().applyQuaternion(hips))
    const shoe = foot(s)
    const stance = s * (0.218 - 0.068 * run + 0.021 * prep)
    const ankle = vec(
      stance * Math.cos(turn) + shoe.x,
      0.129 + shoe.lift + 0.121 * jump,
      s * (0.088 + 0.07 * yaw) * (1 - run) - stance * Math.sin(turn) + shoe.z,
    )
    const facing = turn + s * (0.32 - 0.16 * run)
    limb(
      b['Thigh' + side],
      b['Calf' + side],
      b['Foot' + side],
      start,
      ankle,
      vec(Math.sin(facing), 0, Math.cos(facing)),
      hips,
      rotate(shoe.pitch, turn + s * 0.154, 0),
    )
  }
  const wrist = vec(hx, hy, hz)
  const dir = vec(ax, ay, az).normalize()
  const support = vec(0.23 + 0.125 * prep, 0.994 + 0.04 * idle, 0.338)
  if (tracked) {
    // Counterbalance with the torso so the free arm doesn't cut through it.
    support
      .set(0.32, 0.075 + 0.08 * tracked.sweep, 0.27)
      .applyQuaternion(chest)
      .add(shoulders)
  } else if (stroke === 'serve') {
    support.lerp(vec(0.268, 1.79, 0.226), swing < 0 ? prep : Math.max(0, 1 - swing * 2.8))
  } else if (stroke === 'backhand') {
    support.lerp(
      wrist.clone().addScaledVector(dir, 0.117),
      swing < 0 ? prep : clamp((0.59 - swing) * 4.5, 0, 1),
    )
  } else {
    support.x += 0.104 * contact
    support.z -= 0.243 * contact
    support.y += 0.139 * contact
  }
  if (!tracked && swing < 0 && !celebrate) {
    wrist.y += 0.02 * idle + 0.073 * drive * step
    wrist.z -= 0.12 * drive * (step + 0.35)
    support.z += 0.25 * drive * (step - 0.45)
    support.y += 0.099 * drive * (1 + step)
    dir.x += 0.056 * idle
    dir.normalize()
  }
  if (celebrate) {
    wrist.set(-0.485, 1.73 + 0.252 * jump, 0.19)
    support.set(0.379, 1.739 + 0.22 * jump, 0.195)
    dir.set(-0.47, 0.842, 0.165).normalize()
  }
  for (const side of ['R', 'L']) {
    const r = side === 'R'
    const start = shoulders.clone().add(b['Upper' + side].position.clone().applyQuaternion(chest))
    const pole = vec(r ? -1 : 1, -0.65, -1).applyQuaternion(chest)
    limb(
      b['Upper' + side],
      b['Lower' + side],
      b['Hand' + side],
      start,
      r ? wrist : support,
      pole,
      chest,
      r ? grip(dir, tracked?.twist) : rotate(-0.53, 0, -0.413),
    )
  }
}

export async function createAthlete(id: number): Promise<Athlete> {
  if (!Number.isInteger(id) || !modelsById[id]) throw new RangeError('Unknown tennis player')
  let source = models.get(id)
  if (!source) {
    source = loader.loadAsync('/models/' + modelsById[id] + '.glb').then((gltf) => gltf.scene)
    models.set(id, source)
    source.catch(() => models.delete(id))
  }
  const root = clone(await source) as Group
  const bones: Bones = {}
  root.traverse((obj) => {
    if (obj instanceof Bone) bones[obj.name] = obj
    if (obj instanceof SkinnedMesh) {
      obj.castShadow = true
      // Dynamic racket swings reach beyond the source pose bounding sphere.
      obj.frustumCulled = false
    }
  })
  const update = (pose: AthletePose) => posePlayer(bones, id, pose)
  update({ time: 0, speed: 0, dx: 0, swing: -1, style: 'ready', prep: 0 })
  return { root, update }
}

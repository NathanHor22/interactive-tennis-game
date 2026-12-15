import { Bone, Color, Euler, Group, MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'

import { DRIVE, strokeKey, type StrokePose } from './strokes'
import { runCycle, type Footwork } from './locomotion'
import type { Gear } from './tour'

export interface AthletePose extends StrokePose, Footwork {
  /** Absolute time in seconds. */
  time: number
}
export interface Athlete {
  root: Group
  update(pose: AthletePose): void
  setGear(gear?: Gear): void
}

const loader = new GLTFLoader()
const models = new Map<number, Promise<Group>>()
const modelsById = [
  'kai',
  'nia',
  'ravi',
  'mei',
  'leo',
  'mia',
  'kenji',
  'sofia',
  'viktor',
  'ace',
  'vega',
  'sterling',
]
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

function posePlayer(b: Bones, id: number, p: AthletePose, gear: Gear) {
  const tracked = p.tracked
  const style = tracked ? 'ready' : p.style
  const t = p.time
  const celebrate = style === 'cheer'
  const stroke = style === 'backhand' || style === 'serve' || style === 'volley' ? style : 'forehand'
  const swing = celebrate || tracked ? -1 : p.swing
  const prep = celebrate || tracked ? 0 : clamp(p.prep, 0, 1)
  const dx = clamp(p.dx, -1, 1)
  const { run, step, weight, heading, bob, load, shuffle, foot } = runCycle(p)
  const idle = tracked ? 0 : Math.sin(t * 3 + id)
  const fistPump = celebrate && gear.celebration
  const leap = celebrate ? Math.sin(t * (fistPump ? 6.6 : 8)) : 0
  const jump = Math.max(0, leap) ** 1.35 * (fistPump ? 1.42 : 1)
  const contact = swing < 0 ? 0 : Math.max(0, 1 - Math.abs(swing - DRIVE) * 2.35)
  // Settle the shoulders for the shot without freezing the runner's feet.
  const drive = tracked || swing >= 0 || celebrate ? 0 : run * (1 - prep)
  const raise = style === 'serve' ? Math.max(prep, contact) : 0
  const [, yaw, hx, hy, hz, ax, ay, az] = strokeKey(p)
  const lean = tracked
    ? 0.08 - 0.15 * tracked.lift
    : 0.1 + drive * (0.155 + 0.052 * (p.dz ?? 0)) + prep * 0.055 - raise * 0.17
  const waist =
    0.842 +
    0.006 * idle +
    bob * (tracked ? 0.3 : 1 - contact) +
    0.135 * jump -
    0.019 * prep +
    0.055 * raise +
    (fistPump ? Math.min(0, leap) * 0.075 : 0)
  const turn = heading * run
  const sway = 0.041 * weight * drive
  const hips = rotate(0, 0.24 * yaw + 0.87 * turn + run * step * 0.125, 0.064 * weight * run)
  const chest = rotate(
    lean,
    yaw + drive * (0.57 * heading - 0.17 * step) + (fistPump ? -0.25 * leap : 0),
    drive * (-dx * 0.113 - 0.053 * weight),
  )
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
    const stance = s * (0.218 - 0.086 * run + 0.021 * prep + 0.047 * load + 0.139 * run * shuffle)
    const ankle = vec(
      stance * Math.cos(turn) + shoe.x,
      0.129 + shoe.lift + (fistPump && s > 0 ? 0.239 : 0.121) * jump,
      s * (0.088 + 0.07 * yaw) * (1 - run) - stance * Math.sin(turn) + shoe.z,
    )
    const facing = turn + s * (0.32 - 0.19 * run + 0.11 * shuffle * run)
    limb(
      b['Thigh' + side],
      b['Calf' + side],
      b['Foot' + side],
      start,
      ankle,
      vec(Math.sin(facing), 0, Math.cos(facing)),
      hips,
      rotate(shoe.pitch, turn + s * (0.19 - 0.098 * run), 0),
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
    // Carry the racket clear of the knees. The free arm travels farther
    // than the playing hand and comes across the chest on the upstroke.
    // All pump targets travel with the chest as the athlete turns to run.
    const pump = (x: number, y: number, z: number) => vec(x, y, z).applyQuaternion(chest).add(shoulders)
    wrist.y += 0.02 * idle
    wrist.lerp(pump(-0.34 - 0.052 * step, 0.103 - 0.108 * step, 0.168 - 0.218 * step), drive)
    support.lerp(pump(0.29 - 0.093 * step, 0.14 + 0.169 * step, 0.145 + 0.267 * step), drive)
    dir.x += 0.056 * idle
    dir.lerp(vec(-0.76, 0.25 - 0.32 * step, 0.56).applyQuaternion(chest), drive).normalize()
  }
  if (celebrate) {
    if (fistPump) {
      wrist.set(-0.52, 1.16 + 0.164 * jump, 0.118)
      support.set(0.268, 1.48 + 0.332 * leap + 0.123 * jump, 0.29 - 0.06 * leap)
      dir.set(-0.89, 0.08 - 0.22 * leap, 0.31).normalize()
    } else {
      wrist.set(-0.485, 1.73 + 0.252 * jump, 0.19)
      support.set(0.379, 1.739 + 0.22 * jump, 0.195)
      dir.set(-0.47, 0.842, 0.165).normalize()
    }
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

// Each Blender model is a single skinned mesh. Repaint only weighted
// clothing and frame vertices on a private copy. Leave the pale strings,
// graphite bumper, skin and the original shared geometry untouched.
function wardrobe(mesh: SkinnedMesh) {
  const original = mesh.geometry
  const { position, skinIndex, color } = original.attributes
  const joints = mesh.skeleton.bones
  const joint = (i: number) => joints[skinIndex.getX(i)].name
  let skin = -1
  let jersey = -1
  const sample = new Color()
  for (let i = 0; i < color.count && (skin === -1 || jersey === -1); i++) {
    if (joint(i) === 'HandL') skin = sample.fromBufferAttribute(color, i).getHex()
    if (jersey === -1 && joint(i) === 'Chest' && position.getY(i) < 1.2 && Math.abs(position.getX(i)) < 0.06)
      jersey = sample.fromBufferAttribute(color, i).getHex()
  }
  return ({ racket, outfit }: Gear) => {
    if (!racket && !outfit) {
      if (mesh.geometry !== original) mesh.geometry.dispose()
      mesh.geometry = original
      return
    }
    if (mesh.geometry === original) mesh.geometry = original.clone()
    const target = mesh.geometry.attributes.color
    const rim = racket === 'gold' ? [0x9a4308, 0xffac0c, 0xffef6a] : [0x074ed5, 0x14dcff, 0xb9ffff]
    for (let i = 0; i < color.count; i++) {
      const bone = joint(i)
      sample.fromBufferAttribute(color, i)
      const light = Math.max(sample.r, sample.g, sample.b)
      if (racket && bone === 'HandR' && position.getX(i) < -0.28) {
        if (light > 0.04 && Math.min(sample.r, sample.g, sample.b) < 0.6)
          sample.setHex(rim[light < 0.2 ? 0 : Math.min(sample.r, sample.g, sample.b) > 0.06 ? 2 : 1])
      } else if (outfit && (bone === 'Chest' || bone === 'Hips' || bone.startsWith('Upper'))) {
        const swatch = sample.getHex()
        if (swatch !== skin && position.getY(i) > 0.923)
          sample.setHex(swatch === jersey ? 0x252260 : light < 0.36 ? 0x5236bc : 0x70fff3)
      }
      target.setXYZ(i, sample.r, sample.g, sample.b)
    }
    target.needsUpdate = true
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
  const outfits: ReturnType<typeof wardrobe>[] = []
  root.traverse((obj) => {
    if (obj instanceof Bone) bones[obj.name] = obj
    if (obj instanceof SkinnedMesh) {
      outfits.push(wardrobe(obj))
      obj.castShadow = true
      // Dynamic racket swings reach beyond the source pose bounding sphere.
      obj.frustumCulled = false
    }
  })
  let gear: Gear = {}
  const setGear = (value: Gear = {}) => {
    if (value.racket !== gear.racket || value.outfit !== gear.outfit)
      for (const dress of outfits) dress(value)
    gear = { ...value }
  }
  const update = (pose: AthletePose) => posePlayer(bones, id, pose, gear)
  update({ time: 0, speed: 0, dx: 0, swing: -1, style: 'ready', prep: 0 })
  return { root, update, setGear }
}

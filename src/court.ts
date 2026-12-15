import * as T from 'three'
import { makePodium } from './ceremony'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createAthlete, type Athlete } from './athletes'
import { COURT, type Game, type GameEvent } from './game'
import { colors } from './ui'
import { venueFor, type Venue } from './venues'
import { stands, disposeStadium } from './stands'
import type { Gear } from './tour'
import { TRAIL_SAMPLES, strokeTrail, type RacketFrame } from './lead'

const X = COURT.scaleX
const yellow = 0xe4ff38
const white = 0xfffffa
const navy = 0x092656
const TAU = Math.PI * 2
type XYZ = { x: number; y: number; z: number }
const vec = (p: XYZ) => new T.Vector3(p.x * X, p.y, p.z)
function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
function plane(
  g: T.Object3D,
  mat: T.Material,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  flat = true,
) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat)
  mesh.position.set(x, y, z)
  if (flat) mesh.rotation.x = -Math.PI / 2
  g.add(mesh)
  return mesh
}
function ring(radius: number, line: number, color: number) {
  const m = new T.Mesh(
    new T.RingGeometry(radius - line, radius, 64),
    new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true }),
  )
  m.rotation.x = -Math.PI / 2
  return m
}

function buildStadium(scene: T.Group, v: Venue) {
  // Batch static, flat-coloured meshes by surface type.
  const batches = new Map<number, T.BufferGeometry[]>()
  function box(color: number, w: number, h: number, d: number, x: number, y: number, z: number) {
    const list = batches.get(color) ?? []
    list.push(new T.BoxGeometry(w, h, d).translate(x, y, z))
    batches.set(color, list)
  }
  let seating: T.MeshBasicMaterial | undefined
  const crowd = v.stage ? stands(scene, v) : undefined
  if (!v.stage) {
    const tex = new T.TextureLoader().load('/stands.webp')
    tex.colorSpace = T.SRGBColorSpace
    seating = new T.MeshBasicMaterial({ map: tex, color: 0xbed6f3 })
    const wall = plane(scene, seating, 40, 14, 0, 8.18, -18.8, false)
    wall.rotation.x = -0.08
  }
  const floor = paint(1536, 1536, (c) => {
    const g = c.createLinearGradient(200, 0, 950, 1510)
    g.addColorStop(0, v.edge)
    g.addColorStop(1, v.shadow)
    c.fillStyle = g
    c.fillRect(0, 0, 1536, 1536)
    const a = c.createLinearGradient(0, 230, 260, 1350)
    a.addColorStop(0, v.far)
    a.addColorStop(0.41, v.far)
    a.addColorStop(1, v.near)
    c.fillStyle = a
    c.fillRect(
      (20 - COURT.doubles * X) * 38.4,
      (20 - COURT.baseline) * 38.4,
      2 * COURT.doubles * X * 38.4,
      2 * COURT.baseline * 38.4,
    )
    if (v.stage === 6) {
      c.fillStyle = '#153b2724'
      for (let i = 0; i < 1536; i += 128) c.fillRect(0, i, 1536, 64)
    }
    if (v.stage === 7 && !v.night) {
      c.lineWidth = 3
      for (let i = 0; i < 1300; i++) {
        c.strokeStyle = i % 2 ? '#ffce9625' : '#71251018'
        const x = 430 + Math.random() * 680,
          y = (i % 4 < 2 ? 1200 : 260) + Math.random() * 116
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x + Math.random() * 45, y + Math.random() * 9)
        c.stroke()
      }
    }
    const pixels = c.getImageData(0, 0, 1536, 1536)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const value = (Math.random() - 0.5) * (v.stage === 6 || v.stage === 7 ? 26 : 13)
      for (let k = 0; k < 3; k++) pixels.data[i + k] += value
    }
    c.putImageData(pixels, 0, 0)
    c.fillStyle = '#08285428'
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(420, 0)
    c.lineTo(115, 1536)
    c.lineTo(0, 1536)
    c.fill()
    c.fillStyle = '#f5ffffc2'
    c.font = "italic 900 52px 'Barlow Condensed',sans-serif"
    c.textAlign = 'center'
    for (const side of [-1, 1]) {
      c.save()
      c.translate(768 + side * 332, 780)
      c.rotate((side * Math.PI) / 2)
      c.fillText(v.stage ? v.name : 'RALLY RUSH', 0, 0, 460)
      c.restore()
    }
  })
  plane(scene, new T.MeshBasicMaterial({ map: floor }), 40, 40, 0, 0, 0)
  plane(
    scene,
    new T.ShadowMaterial({ color: 0x001440, opacity: 0.32, depthWrite: false }),
    28,
    35,
    0,
    0.026,
    0,
  ).receiveShadow = true
  const line = 0.074
  for (const sign of [-1, 1]) {
    box(white, 2 * COURT.doubles * X + line, 0.012, line, 0, 0.01, COURT.baseline * sign)
    box(white, 2 * COURT.singles * X, 0.012, line, 0, 0.01, COURT.service * sign)
    box(white, line, 0.012, 0.22, 0, 0.01, (COURT.baseline - 0.11) * sign)
    for (const edge of [COURT.singles, COURT.doubles])
      box(white, line, 0.012, 23.77, sign * edge * X, 0.01, 0)
  }
  box(white, line, 0.012, 12.8, 0, 0.01, 0)
  const banner = paint(3072, 192, (c) => {
    c.fillStyle = v.wall
    c.fillRect(0, 0, 3072, 192)
    for (let i = 0; i < 12; i++) {
      c.fillStyle = ['#19c6bb', '#2b83f2', '#bbec36', '#ff8257'][i % 4]
      const x = 80 + Math.floor(i / 4) * 1040 + (i % 4) * 48
      c.beginPath()
      c.moveTo(x, 192)
      c.lineTo(x + 93, 0)
      c.lineTo(x + 133, 0)
      c.lineTo(x + 40, 192)
      c.fill()
    }
    c.fillStyle = '#f3f8ff'
    c.font = "italic 900 90px 'Barlow Condensed',sans-serif"
    c.textAlign = 'center'
    c.fillText('RALLY RUSH', 774, 128)
    c.fillText('RALLY RUSH', 2700, 128)
    c.fillStyle = v.accent
    c.fillText(v.name, 1754, 128, 810)
  })
  const mat = new T.MeshBasicMaterial({ map: banner })
  plane(scene, mat, 28, 1.9, 0, 0.95, -17.6, false)
  box(0x9cc2ec, 40, 0.11, 0.18, 0, 1.91, -17.6)
  for (const side of [-1, 1]) {
    const fence = plane(scene, mat, 40, 1.9, side * 14, 0.95, 1, false)
    fence.rotation.y = (-side * Math.PI) / 2
    if (seating) plane(scene, seating, 39, 14, side * 14.25, 8.18, 0, false).rotation.y = fence.rotation.y
    box(0x9cc2ec, 0.15, 0.11, 40, side * 14, 1.91, 1)
    // Painted benches beside the court
    for (const z of [-4, 4]) {
      box(0x112b4d, 1, 0.16, 3.35, side * 11.38, 0.59, z)
      box(0x153566, 0.13, 0.68, 3.3, side * 11.86, 1, z)
      box(0x94c7f4, 0.15, 0.05, 3.3, side * 11.86, 1.35, z)
      for (const dz of [-1.2, 1.2]) box(0xace4f4, 0.74, 0.58, 0.15, side * 11.38, 0.28, z + dz)
      for (let i = -1; i < 2; i++) box(0x226ab0, 0.92, 0.08, 1, side * 11.38, 0.71, z + i * 1.06)
    }
  }
  // Woven, slightly sagging net with tape, tension strap and posts.
  const netTex = paint(32, 32, (c) => {
    c.fillStyle = '#071d36'
    c.fillRect(0, 0, 4, 32)
    c.fillRect(0, 0, 32, 4)
  })
  netTex.wrapS = netTex.wrapT = T.RepeatWrapping
  netTex.repeat.set(160, 12)
  const hw = COURT.doubles * X + 0.75
  const mesh = new T.PlaneGeometry(hw * 2, 1, 48, 1)
  const pos = mesh.attributes.position
  const tape: T.Vector3[] = []
  for (let i = 0; i < 49; i++) {
    const x = pos.getX(i),
      y = 0.914 + 0.17 * (x / hw) ** 2
    pos.setY(i, y)
    pos.setY(i + 49, 0.045)
    tape.push(new T.Vector3(x, y, 0))
  }
  scene.add(
    new T.Mesh(
      mesh,
      new T.MeshBasicMaterial({ map: netTex, side: T.DoubleSide, transparent: true, depthWrite: false }),
    ),
  )
  scene.add(
    new T.Mesh(
      new T.TubeGeometry(new T.CatmullRomCurve3(tape), 48, 0.048, 6),
      new T.MeshBasicMaterial({ color: white }),
    ),
  )
  box(white, 0.064, 0.91, 0.05, 0, 0.46, 0.01)
  for (const side of [-1, 1]) {
    box(navy, 0.18, 1.25, 0.21, side * hw, 0.625, 0)
    box(0xa9e1ea, 0.23, 0.06, 0.24, side * hw, 1.235, 0)
    box(navy, 0.32, 0.12, 0.34, side * hw, 0.06, 0)
  }
  for (const [color, list] of batches) {
    const merged = mergeGeometries(list)
    scene.add(new T.Mesh(merged, new T.MeshBasicMaterial({ color })))
    list.forEach((geo) => geo.dispose())
  }
  return crowd
}

function ballMachine() {
  const g = new T.Group()
  g.position.set(0, 0, -11.8)
  function part(color: number, w: number, h: number, d: number, y: number, z = 0) {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color }))
    m.position.set(0, y, z)
    g.add(m)
  }
  part(navy, 0.88, 0.18, 0.84, 0.13)
  part(0x6cbce5, 0.48, 0.88, 0.45, 0.6)
  part(white, 1, 0.82, 0.84, 1.18)
  part(0x1b5495, 0.92, 0.68, 0.1, 1.18, 0.4)
  part(navy, 1.29, 0.36, 1.07, 1.74)
  const out = new T.Mesh(
    new T.CylinderGeometry(0.25, 0.22, 0.17, 24),
    new T.MeshBasicMaterial({ color: 0x061831 }),
  )
  out.rotation.x = Math.PI / 2
  out.position.set(0, 1.2, 0.5)
  g.add(out)
  for (let i = -2; i <= 2; i++) {
    const ball = new T.Mesh(new T.SphereGeometry(0.13, 10, 8), new T.MeshStandardMaterial({ color: yellow }))
    ball.position.set(0.228 * i, 1.92 + 0.08 * (i % 2), 0.12)
    g.add(ball)
  }
  return g
}

// The camera looks over the near player's shoulder. A depth-tested outline
// keeps the racket readable where the athlete's body hides the real mesh.
function occludedRacket() {
  const material = new T.MeshBasicMaterial({
    color: 0xc7faff,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    depthFunc: T.GreaterDepth,
  })
  const rim = new T.TorusGeometry(0.194, 0.017, 6, 32).scale(1, 0.143 / 0.194, 1).translate(-0.585, 0, 0)
  const grip = new T.CylinderGeometry(0.014, 0.014, 0.32, 6).rotateZ(Math.PI / 2).translate(-0.24, 0, 0)
  const guide = new T.Mesh(mergeGeometries([rim, grip]), material)
  guide.visible = false
  return guide
}

// One reusable strip per player. The bright line through the middle and
// the feathered edges follow measured positions in the player's own space.
function racketTrail(parent: T.Group, tint: string) {
  const geo = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 3 * 3), 3).setUsage(T.DynamicDrawUsage)
  const col = new T.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 3 * 4), 4).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position', pos)
  geo.setAttribute('color', col)
  const indices = []
  for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
    for (const j of [3 * i, 3 * i + 1]) indices.push(j, j + 1, j + 3, j + 3, j + 1, j + 4)
  }
  geo.setIndex(indices)
  const color = new T.Color(tint).lerp(new T.Color(white), 0.35)
  const mat = new T.MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  })
  mat.forceSinglePass = true
  const ribbon = new T.Mesh(geo, mat)
  ribbon.frustumCulled = false
  ribbon.visible = false
  parent.add(ribbon)
  return (frame?: { path: RacketFrame['path']; power: number }) => {
    ribbon.visible = !!frame && frame.path.length >= 2
    if (!frame || !ribbon.visible) return
    const { path, power } = frame
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        a = path[Math.max(0, i - 1)],
        b = path[Math.min(i + 1, path.length - 1)]
      const nx = a.y - b.y,
        ny = b.x - a.x
      const strength = 1 - i / (path.length - 1)
      const radius = ((0.065 + 0.085 * power) * strength) / Math.max(0.001, Math.hypot(nx, ny))
      for (let k = -1; k <= 1; k++) {
        const index = i * 3 + 1 + k
        pos.setXYZ(index, p.x + k * radius * nx, p.y + k * radius * ny, p.z)
        col.setXYZW(index, color.r, color.g, color.b, k === 0 ? strength * 0.88 : strength * 0.08)
      }
    }
    geo.setDrawRange(0, 12 * (path.length - 1))
    pos.needsUpdate = col.needsUpdate = true
  }
}

export class Court {
  private cut = new T.PerspectiveCamera(38, 1, 0.08, 130)
  private podium?: ReturnType<typeof makePodium>
  private scene = new T.Scene()
  private stadium = new T.Group()
  private venue = ''
  private spectators?: ReturnType<typeof stands>
  private sun = new T.DirectionalLight(0xfff1d5, 2.18)
  private dressing = new T.Scene()
  private camera = new T.PerspectiveCamera(28, 1, 0.1, 24)
  private featured?: Athlete
  private cam = new T.PerspectiveCamera(36, 16 / 9, 0.2, 120)
  private gl: T.WebGLRenderer
  private machine = ballMachine()
  private ring = ring(0.85, 0.07, white)
  private target = ring(0.37, 0.043, yellow)
  private ball = new T.Mesh(
    new T.SphereGeometry(0.158, 22, 14),
    new T.MeshStandardMaterial({ color: yellow, emissive: 0x8a9c01 }),
  )
  private trail: T.Mesh[] = []
  private shadow: T.Mesh
  private players: Athlete[] = []
  private guides: T.Mesh[] = []
  private sweeps: ReturnType<typeof racketTrail>[] = []
  private blobs: T.Mesh[] = []
  private chars: number[] = []
  private particles: { v: T.Vector3; m: T.Mesh }[] = []
  private burst = -1
  private force = 0
  private origin = new T.Vector3()
  private hitRing = ring(0.68, 0.05, yellow)
  private projectPos = new T.Vector3()
  private w = 0
  private h = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = (this.gl = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    }))
    gl.setClearColor(0x65bffe)
    gl.shadowMap.enabled = true
    gl.shadowMap.type = T.PCFShadowMap
    const sun = this.sun
    sun.position.set(12, 19, 6)
    sun.castShadow = true
    sun.shadow.mapSize.set(1536, 1536)
    Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, far: 60 })
    sun.shadow.normalBias = 0.018
    sun.shadow.camera.updateProjectionMatrix()
    const rim = new T.DirectionalLight(0xbde7ff, 1.5)
    rim.position.set(-3, 6, -7)
    this.scene.add(sun, rim, new T.HemisphereLight(0xf4fbff, 0xc7d8ff, 1.65))
    const key = new T.DirectionalLight(0xffedda, 2.21)
    key.position.set(3, 6, 4)
    this.dressing.add(key, rim.clone(), new T.HemisphereLight(0xf6f9ff, 0xdbdeff, 1.95))
    this.scene.add(this.machine, this.ring, this.target, this.ball, this.hitRing)
    this.hitRing.rotation.x = -0.44
    this.hitRing.visible = false
    const spot = paint(96, 96, (c) => {
      const grad = c.createRadialGradient(48, 48, 0, 48, 48, 48)
      grad.addColorStop(0, 'rgba(0,7,45,.6)')
      grad.addColorStop(0.65, 'rgba(2,15,54,.32)')
      grad.addColorStop(1, 'rgba(0,7,40,0)')
      c.fillStyle = grad
      c.fillRect(0, 0, 96, 96)
    })
    const mat = new T.MeshBasicMaterial({ map: spot, transparent: true, depthWrite: false })
    for (let i = 0; i < 4; i++) this.blobs.push(plane(this.scene, mat, 1.65, 0.9, 0, 0.032, 0))
    this.shadow = plane(this.scene, mat, 0.62, 0.42, 0, 0.033, 0)
    plane(this.machine, mat, 2.4, 1.5, -0.12, 0.03, -0.13)
    for (let i = 0; i < 9; i++) {
      const m = new T.Mesh(
        new T.SphereGeometry(0.151 - i * 0.012, 9, 6),
        new T.MeshBasicMaterial({
          color: yellow,
          transparent: true,
          opacity: 0.44 - i * 0.045,
          depthWrite: false,
        }),
      )
      m.visible = false
      this.scene.add(m)
      this.trail.push(m)
    }
    for (let i = 0; i < 20; i++) {
      const m = new T.Mesh(
        new T.OctahedronGeometry(0.06),
        new T.MeshBasicMaterial({ color: i % 3 ? yellow : white }),
      )
      m.visible = false
      this.scene.add(m)
      this.particles.push({ m, v: new T.Vector3() })
    }
  }
  private loading = new Map<number, Promise<void>>()
  async load(ids = [0, 1, 2, 3]) {
    await Promise.all(
      ids.map((id) => {
        if (this.players[id]) return
        const existing = this.loading.get(id)
        if (existing) return existing
        const pending = createAthlete(id)
          .then((p) => {
            this.players[id] = p
            p.root.visible = false
            this.scene.add(p.root)
            this.sweeps[id] = racketTrail(p.root, colors[id])
            const guide = occludedRacket()
            p.root.getObjectByName('HandR')!.add(guide)
            this.guides[id] = guide
          })
          .finally(() => this.loading.delete(id))
        this.loading.set(id, pending)
        return pending
      }),
    )
  }
  showcase(id: number, t: number, swing: number, frame?: RacketFrame, gear?: Gear) {
    const tracked = frame?.pose
    const player = this.players[id]
    if (this.featured !== player) {
      if (this.featured) this.scene.add(this.featured.root)
      this.dressing.add(player.root)
      this.featured = player
    }
    this.resize()
    this.camera.aspect = this.w / this.h
    this.camera.position.set(0, 1.13, Math.max(4.9, (tracked ? 5.62 : 4.93) / this.camera.aspect))
    this.camera.lookAt(tracked ? 0 : -0.1, 1, 0)
    this.camera.updateProjectionMatrix()
    player.root.visible = true
    player.setGear(gear)
    player.root.scale.x = id === 10 ? -1 : 1
    this.guides[id].visible = false
    this.sweeps[id](frame && !this.reduced ? { path: frame.path, power: frame.pose.power } : undefined)
    player.root.rotation.y = tracked ? -0.08 : -0.29 + (this.reduced ? 0 : 0.1 * Math.sin(t))
    player.root.position.set(0, 0, 0)
    player.update({
      time: t,
      speed: 0,
      dx: 0,
      swing,
      style: swing === -1 ? 'ready' : 'forehand',
      prep: 0,
      tracked,
    })
    this.gl.setClearColor(0, 0)
    this.gl.render(this.dressing, this.camera)
  }
  bind(game: Game, chars: number[], gear?: Gear) {
    if (this.featured) {
      this.scene.add(this.featured.root)
      this.featured = undefined
    }
    const venue = venueFor(game.story ?? 0, game.legend)
    const key = venue.name + venue.near
    if (this.venue !== key) {
      disposeStadium(this.stadium)
      this.spectators = buildStadium(this.stadium, venue)
      this.scene.add(this.stadium)
      this.venue = key
      this.sun.color.set(venue.night ? 0xe3eaff : 0xfff1d5)
      this.sun.position.set(venue.night ? -11 : 12, venue.stage === 7 ? 14 : 19, 6)
    }
    this.gl.setClearColor(venue.night ? 0x081741 : 0x65bffe, 1)
    this.chars = chars
    this.players.forEach((p) => (p.root.visible = false))
    for (const seat of game.seats) this.players[chars[seat]].setGear(seat === 0 ? gear : undefined)
    for (const dot of this.trail)
      (dot.material as T.MeshBasicMaterial).color.set(
        gear?.trail === 'solar' ? 0xff9922 : gear?.trail === 'aqua' ? 0x40fcff : yellow,
      )
    this.blobs.forEach((b) => (b.visible = false))
    this.machine.visible = game.mode === 'practice'
    this.ball.visible = false
    this.burst = -1
  }
  resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h || (this.w === w && this.h === h)) return
    this.w = w
    this.h = h
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 1.65, 2150 / w))
    this.gl.setSize(w, h, false)
    const aspect = w / h
    this.cam.aspect = aspect
    this.cam.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.max(0.326, 0.431 / aspect)))
    this.cam.position.set(0, 13, 30)
    this.cam.rotation.x = -T.MathUtils.degToRad(24.95)
    this.cam.updateProjectionMatrix()
    this.cam.updateMatrixWorld()
  }
  project(x: number, y: number, z: number) {
    const a = this.projectPos.set(x * X, y, z).project(this.cam)
    return { x: (1 + a.x) * 0.5 * this.w, y: (1 - a.y) * 0.5 * this.h }
  }
  impact(event: GameEvent, game: Game) {
    if (this.reduced) return
    this.origin.copy(vec(event))
    for (const dot of this.trail) dot.position.copy(this.origin)
    this.burst = game.time
    this.force = event.power
    this.particles.forEach(({ v }, i) =>
      v.set(Math.cos(i * 2.4), Math.sin(i * 2.4), Math.sin(i * 12)).multiplyScalar(3 + Math.random() * 5),
    )
  }
  draw(game: Game, shot?: { kind: 'intro' | 'replay' | 'cup'; progress: number }) {
    this.resize()
    const { receiver, time, ball } = game
    const clock = shot && shot.kind !== 'replay' ? shot.progress * 4.5 : time
    if (this.podium) this.podium.group.visible = false
    this.spectators?.(
      this.reduced ? 0 : clock,
      !this.reduced && (game.phase === 'point' || game.phase === 'over'),
    )
    for (const seat of game.seats) {
      const id = this.chars[seat],
        p = game.players[seat],
        a = this.players[id]
      a.root.visible = true
      a.root.position.set(p.x * X, 0, p.z)
      a.root.scale.x = game.leftHanded(seat) ? -1 : 1
      a.root.rotation.y = seat < 2 ? Math.PI : 0
      this.guides[id].visible = seat < 2 && game.humans.has(seat) && p.swing >= 0
      this.sweeps[id](this.reduced ? undefined : strokeTrail(p))
      a.update({ ...p, dx: p.dx * a.root.scale.x, time: clock })
      const shadow = this.blobs[seat]
      shadow.visible = true
      shadow.position.set(p.x * X - 0.12, 0.032, p.z + 0.05)
    }
    this.ring.visible = receiver !== -1 && !shot
    if (receiver !== -1) {
      const p = game.players[receiver]
      this.ring.position.set(p.x * X, 0.04, p.z)
      this.ring.material.color.set(colors[this.chars[receiver]])
    }
    this.target.visible = !!game.bounce && !shot
    if (game.bounce) this.target.position.set(game.bounce.x * X, 0.033, game.bounce.z)
    const reset = !this.ball.visible
    this.ball.visible = this.shadow.visible = ball.visible
    if (ball.visible) {
      this.ball.position.set(ball.x * X, ball.y, ball.z)
      this.shadow.position.set(ball.x * X, 0.032, ball.z)
    }
    let prior = this.ball.position
    for (const t of this.trail) {
      t.visible = ball.visible && !this.reduced
      if (reset) t.position.copy(prior)
      else t.position.lerp(prior, 0.46)
      prior = t.position
    }
    const age = time - this.burst,
      burst = this.burst >= 0 && age >= 0 && age < 0.24
    this.hitRing.visible = burst
    if (burst) {
      this.hitRing.position.copy(this.origin)
      this.hitRing.scale.setScalar(0.49 + (4.7 + 1.7 * this.force) * age)
      this.hitRing.material.color.set(age < 0.05 ? white : yellow)
      this.hitRing.material.opacity = 1 - age / 0.24
    }
    for (const { v, m } of this.particles) {
      m.visible = burst
      if (burst) {
        // Separate the sparks from the ball on the very first impact frame.
        m.position.copy(this.origin).addScaledVector(v, 0.048 + age * (0.83 + 0.28 * this.force))
        m.scale.setScalar((1.35 + this.force * 0.52) * (1 - age / 0.24))
      }
    }
    if (!shot) {
      this.gl.render(this.scene, this.cam)
      return
    }
    // The match camera and touch projection stay fixed. Cutaways have a
    // separate lens and only touch draw transforms, never the physics poses.
    const t = shot.progress,
      cam = this.cut
    cam.aspect = this.w / this.h
    cam.fov = cam.aspect < 1 ? 55 : 38
    if (shot.kind === 'cup') {
      if (!this.podium) {
        this.podium = makePodium()
        this.scene.add(this.podium.group)
      }
      this.podium.group.visible = true
      this.podium.animate(clock)
      const player = this.players[this.chars[0]]
      player.root.position.set(-0.74, 0, -10.9)
      player.root.rotation.y = 0.14
      player.update({ ...game.players[0], speed: 0, style: 'cheer', swing: -1, time: clock })
      this.blobs[0].position.set(-0.84, 0.032, -10.9)
      this.blobs[2].visible = false
      this.players[this.chars[2]].root.visible = false
      this.ball.visible = this.shadow.visible = false
      for (const piece of this.trail) piece.visible = false
      cam.position.set(1.25 - 1.6 * t, 1.29, -10.7 + Math.max(5.15 - 1.02 * t, 2.95 / cam.aspect))
      cam.lookAt(0, 0.89, -10.72)
    } else if (shot.kind === 'replay') {
      cam.position.set(7.25 - 10 * t, 9, 24 + Math.max(0, 1.1 - cam.aspect) * 22)
      cam.lookAt(ball.x * 0.35, 1.1, ball.z * 0.28)
    } else if (t < 0.34) {
      const k = t / 0.34
      cam.position.set(-9 + 8 * k, 8 - 3 * k, 17 - 10 * k)
      cam.lookAt(0, 1.35, -5 - k * 4)
    } else {
      const k = (t - 0.34) / 0.66
      const opponent = game.players[2]
      cam.position.set(
        opponent.x * X + 1.45 - 1.9 * k,
        1.46,
        opponent.z + Math.max(4.5 - 1.08 * k, 2 / cam.aspect),
      )
      cam.lookAt(opponent.x * X, 1.03, opponent.z)
    }
    cam.updateProjectionMatrix()
    this.gl.render(this.scene, cam)
  }
}

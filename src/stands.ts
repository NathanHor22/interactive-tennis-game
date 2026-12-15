import * as T from 'three'
import { drawSkyline } from './skyline'
import type { Venue } from './venues'

// Decoration is independent of collision geometry. Each shape is batched into
// one instanced draw per family, even with a full house on Centre Court.
export function stands(parent: T.Group, v: Venue) {
  const canvas = document.createElement('canvas')
  canvas.width = 3072
  canvas.height = 1024
  drawSkyline(canvas.getContext('2d')!, v.stage, v.stage === 7 && v.night)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  const screen = new T.PlaneGeometry(1, 1, 72, 1)
  const pos = screen.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i) * 2.25
    pos.setXYZ(i, 35 * Math.sin(a), pos.getY(i) * 11.9 + 2.45, 1 - 35 * Math.cos(a))
  }
  const sky = new T.Mesh(screen, new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide }))
  parent.add(sky)
  const white = 0xf1f8ff,
    steel = 0x8193b8,
    navy = 0x14244b
  const box = new T.BoxGeometry(),
    orb = new T.IcosahedronGeometry(0.5, 1),
    trunk = new T.CylinderGeometry(0.43, 0.53, 1, 7),
    parasol = new T.ConeGeometry(0.5, 1, 10),
    leaf = new T.OctahedronGeometry(0.5)
  const shapes: T.BufferGeometry[] = [box, orb, trunk, parasol, leaf]
  let seed = v.stage + 85
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  type Batch = { matrix: T.Matrix4; color: T.Color }[]
  const fixed: Batch[] = shapes.map(() => [])
  const blocks = Array.from({ length: 6 }, () => new T.Group())
  parent.add(...blocks)
  const people = blocks.map(() => shapes.map(() => [] as Batch))
  const mat = new T.MeshLambertMaterial({ flatShading: true })
  const m = new T.Object3D()
  const put = (
    g: T.BufferGeometry,
    c: T.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    roll = 0,
    batch = fixed,
    pitch = 0,
  ) => {
    m.position.set(x, y, z)
    m.scale.set(w, h, d)
    m.rotation.set(pitch, yaw, roll, 'YXZ')
    m.updateMatrix()
    batch[shapes.indexOf(g)].push({ color: new T.Color(c), matrix: m.matrix.clone() })
  }
  const stage = v.stage,
    accent = v.accent
  const trim = v.night ? accent : 0xd1e6f7
  // The close parks have spectator benches, shade structures and floodlights.
  if (stage <= 3) {
    for (const side of [-1, 1]) {
      for (let j = 0; j < 6; j++) {
        const x = side * (15.8 + rand() * 2.6),
          z = -18 + j * 4.8
        const h = 2.8 + rand() * 2.3
        if (stage === 1) {
          put(trunk, 0x745042, x, h / 2, z, 0.4, h, 0.4)
          for (let b = 0; b < 6; b++)
            put(
              orb,
              [0x279166, 0x459148, 0x76b038][b % 3],
              x + rand() * 2 - 1,
              h + rand() * 2,
              z + rand() * 2 - 1,
              2.6,
              3,
              2.5,
            )
        } else if (stage === 2) {
          put(trunk, 0xb27c55, x, h / 2, z, 0.34, h, 0.34)
          for (let j = 0; j < 8; j++) {
            const a = (j * Math.PI) / 4
            put(
              leaf,
              j % 2 ? 0x56b464 : 0x168e6d,
              x + Math.sin(a) * 1.36,
              h,
              z + Math.cos(a) * 1.36,
              1.35,
              0.45,
              3.7,
              a,
              0,
              fixed,
              0.18,
            )
          }
        } else {
          put(box, steel, x, 3, z, 0.075, 6, 0.075)
          put(box, 0xed47a4, x, 5.9, z - 2.4, 0.1, 0.06, 4.8)
        }
      }
      for (const z of [-6, 6]) {
        if (stage === 2) {
          put(trunk, white, side * 12.55, 1.66, z, 0.074, 3.32, 0.074)
          put(parasol, z < 0 ? 0xff4b37 : 0xffb42a, side * 12.55, 3.5, z, 3.6, 0.83, 3.6)
          put(parasol, white, side * 12.55, 3.7, z, 2.24, 0.56, 2.24)
        }
      }
    }
  }
  // End seats and both sidelines use local axes pointed at the playing area.
  const crowdColors = [0x5cb4fb, 0x343b95, 0xff8651, white, 0x3bd097, 0x8ac0ee, 0xf6cf4c, 0xcc3d5e]
  const skin = [0xffc595, 0xaf6448, 0x814838, 0xd78a60, 0xedb383]
  const hair = [0x20192b, 0x543026, 0xbe682e, 0x171929, 0xe3ac4f]
  const rows = [0, 1, 1, 2, 5, 4, 4, 7][stage]
  for (const side of [0, -1, 1]) {
    const yaw = (-side * Math.PI) / 2
    const item = (
      g: T.BufferGeometry,
      c: T.ColorRepresentation,
      u: number,
      y: number,
      d: number,
      w: number,
      h: number,
      depth: number,
      batch = fixed,
      roll = 0,
      pitch = 0,
    ) =>
      put(
        g,
        c,
        side ? side * (14 + d) : u,
        y,
        side ? side * u : -17.6 - d,
        w,
        h,
        depth,
        yaw,
        roll,
        batch,
        pitch,
      )
    const length = side ? 40 : 29
    const rowCount = stage <= 3 && side === 0 ? 0 : rows
    const base = stage >= 4 ? 1.69 : 1.39
    for (let row = 0; row < rowCount; row++) {
      const d = 0.87 + row * 0.85
      const floor = base + row * 0.48
      item(box, v.wall, 0, floor / 2, d, length, floor, 0.88)
      item(box, steel, 0, floor, d - 0.4, length, 0.048, 0.09)
      for (let i = 0; i < length * 1.32; i++) {
        const u = -length / 2 + 0.38 + i * 0.75
        if (Math.abs(u) < 0.75 || Math.abs(Math.abs(u) - 9) < 0.5) {
          item(box, 0xc5cfe1, u, floor + 0.07, d, 0.74, 0.13, 0.9)
          continue
        }
        item(box, row % 2 ? 0x2e5184 : v.wall, u, floor + 0.43, d + 0.12, 0.64, 0.76, 0.28)
        if (rand() > (stage < 4 ? 0.44 : stage === 7 ? 0.985 : 0.86)) continue
        const group = people[Math.floor(rand() * blocks.length)]
        const face = skin[Math.floor(rand() * skin.length)]
        const cut = hair[Math.floor(rand() * hair.length)]
        const jersey = rand() < 0.18 ? accent : crowdColors[Math.floor(rand() * crowdColors.length)]
        const height = floor + 1.02 + rand() * 0.16
        item(trunk, jersey, u, height - 0.45, d - 0.12, 0.47, 0.61, 0.36, group)
        item(orb, face, u, height, d - 0.14, 0.324, 0.37, 0.326, group)
        item(orb, cut, u, height + 0.106, d - 0.09, 0.357, 0.26, 0.34, group)
        if (!side) {
          for (const s of [-1, 1])
            item(box, navy, u + s * 0.056, height, d - 0.287, 0.029, 0.039, 0.022, group)
          item(box, 0x7c3842, u, height - 0.065, d - 0.287, 0.067, 0.023, 0.019, group)
        }
        if (rand() < 0.27) item(box, jersey, u, height + 0.12, d - 0.27, 0.34, 0.061, 0.36, group)
        const up = rand() < (stage >= 4 ? 0.2 : 0.07)
        for (const s of [-1, 1]) {
          item(
            trunk,
            jersey,
            u + s * 0.239,
            height - (up ? 0.18 : 0.395),
            d - 0.18,
            0.136,
            0.39,
            0.155,
            group,
            (up ? -1 : 1) * s * 0.4,
          )
          item(
            orb,
            face,
            u + s * (up ? 0.316 : 0.16),
            height - (up ? -0.073 : 0.55),
            d - 0.31,
            0.12,
            0.16,
            0.12,
            group,
          )
        }
      }
    }
    if (rowCount) {
      const top = base + rowCount * 0.48
      const back = 0.82 + rowCount * 0.85
      item(box, v.wall, 0, top - 0.38, back, length, 1.2, 0.44)
      item(box, trim, 0, top + 0.3, back, length, 0.13, 0.44)
      for (let j = -2; j <= 2; j++) {
        item(box, steel, (j * length) / 5, top + 1, back, 0.075, 2.2, 0.075)
        item(box, j % 2 ? accent : v.wall, (j * length) / 5 + 0.55, top + 1.7, back, 1.1, 0.68, 0.041)
      }
      if (stage >= 4 && side) {
        const h = top + 2.32
        for (let s = -2; s <= 2; s++) item(box, steel, (s * length) / 5, h - 1.25, back, 0.15, 3.1, 0.15)
        item(box, stage === 6 ? 0x3b2856 : navy, 0, h, back - 1.78, length, 0.2, 4.4)
        for (let i = 0; i < length; i++)
          item(box, i % 3 ? trim : 0xf5faff, i - length / 2 + 0.51, h + 0.19, back - 1.78, 0.93, 0.18, 4.5)
        item(box, trim, 0, h - 0.14, back - 4, length, 0.14, 0.1)
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = side * (stage > 3 ? 11.5 : 12.35)
    const z = stage > 3 ? -22 : -19.5
    const height = stage === 7 ? 7.6 : stage > 3 ? 6.7 : 5.65
    put(box, steel, x, height / 2, z, 0.14, height, 0.14)
    put(box, navy, x, height, z, 2.42, 1.05, 0.29)
    for (let j = -2; j <= 2; j++)
      for (let i = 0; i < 2; i++)
        put(
          box,
          v.night ? 0xffe9b1 : white,
          x + j * 0.45,
          height + 0.44 * i - 0.22,
          z + 0.16,
          0.396,
          0.36,
          0.1,
        )
  }
  function addBatches(batch: Batch[], group: T.Group) {
    batch.forEach((list, i) => {
      if (!list.length) return
      const mesh = new T.InstancedMesh(shapes[i], mat, list.length)
      list.forEach(({ color, matrix }, j) => {
        mesh.setMatrixAt(j, matrix)
        mesh.setColorAt(j, color)
      })
      group.add(mesh)
    })
  }
  addBatches(fixed, parent)
  people.forEach((batch, i) => addBatches(batch, blocks[i]))
  return (t: number, cheer: boolean) => {
    blocks.forEach((group, i) => {
      const wave = Math.max(0, Math.sin(13 * t + i * 1.44))
      group.position.y = cheer ? 0.08 + wave * 0.24 : 0.017 * Math.sin(t * 2 + i * 2.27)
      group.position.x = 0.026 * Math.sin(t * 3 + i * 0.86)
    })
  }
}

export function disposeStadium(group: T.Group) {
  group.removeFromParent()
  const mats = new Set<T.Material>(),
    geos = new Set<T.BufferGeometry>(),
    textures = new Set<T.Texture>()
  group.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    geos.add(o.geometry)
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      mats.add(mat)
      if (mat.map) textures.add(mat.map)
    }
    if (o instanceof T.InstancedMesh) o.dispose()
  })
  textures.forEach((t) => t.dispose())
  geos.forEach((g) => g.dispose())
  mats.forEach((m) => m.dispose())
  group.clear()
}

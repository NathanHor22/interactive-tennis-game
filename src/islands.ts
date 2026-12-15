import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// A fixed orthographic lens keeps the HTML activation targets exactly over
// the courts, including after changing the size of the display.
export function mountMap(root: HTMLElement, stops: number[][]) {
  const canvas = document.createElement('canvas')
  let gl: T.WebGLRenderer
  try {
    gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  } catch {
    return
  }
  canvas.setAttribute('aria-hidden', 'true')
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-50, 50, 38, -38, 0.1, 300)
  cam.position.set(0, 112, 84)
  cam.lookAt(0, 0, 0)
  const light = new T.DirectionalLight(0xfff4dd, 2.45)
  light.position.set(-40, 85, 25)
  scene.add(light, new T.HemisphereLight(0xfffaff, 0x92acf6, 1.8))
  const models: T.BufferGeometry[] = []
  const matrix = new T.Matrix4(),
    q = new T.Quaternion()
  const stone = 0x466582,
    cream = 0xfff6cb,
    blue = 0x1e6ec1,
    teal = 0x02b399,
    white = 0xffffff,
    ink = 0x152952
  const crowns = [0x5bd466, 0xffd371, 0x8195d0, 0x4bc8b7, 0xee9b54, 0x47b566, 0xbaa1dc]
  const decks = [0x109a8c, 0x039ed8, 0x8750d9, 0x1178e6, 0x4137ab, 0x40a043, 0xde6236]
  let x = 0,
    z = 0
  function shape(
    g: T.BufferGeometry,
    c: number,
    a: number,
    b: number,
    d: number,
    yaw = 0,
    pitch = 0,
    roll = 0,
  ) {
    matrix.makeRotationFromQuaternion(q.setFromEuler(new T.Euler(pitch, yaw, roll, 'YXZ')))
    matrix.setPosition(x + a, b, z + d)
    g.applyMatrix4(matrix)
    const geo = g.index ? g.toNonIndexed() : g
    geo.computeVertexNormals()
    const color = new T.Color(c),
      arr = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < arr.length; i += 3) color.toArray(arr, i)
    geo.setAttribute('color', new T.BufferAttribute(arr, 3))
    geo.deleteAttribute('uv')
    models.push(geo)
  }
  function box(c: number, a: number, b: number, d: number, w: number, h: number, l: number, yaw = 0) {
    shape(new T.BoxGeometry(w, h, l), c, a, b, d, yaw)
  }
  function drum(c: number, top: number, base: number, h: number, b: number, depth = 0.72) {
    shape(new T.CylinderGeometry(top, base, h, 12).scale(1, 1, depth), c, 0, b, 0, 0.08)
  }
  function tree(a: number, d: number, h: number, palm = false) {
    box(0x895842, a, 1 + h / 2, d, 0.36, h, 0.36)
    if (palm)
      for (let j = 0; j < 6; j++) {
        const angle = j * 1.047
        shape(
          new T.OctahedronGeometry(1).scale(0.7, 0.4, 1.9),
          j % 2 ? 0x029f75 : 0x82ce53,
          a + Math.sin(angle) * 1.19,
          h + 1,
          d + Math.cos(angle) * 1.19,
          angle,
          0.38,
        )
      }
    else
      shape(new T.IcosahedronGeometry(1, 0).scale(1.16, 1.76, 1.16), a > 0 ? 0x009b75 : 0x7ddd36, a, h + 1, d)
  }
  for (let i = 0; i < 7; i++) {
    x = stops[i][0] - 50
    z = (stops[i][1] - 50) * 0.95
    drum(0x0a95ac, 12.1, 12.2, 0.38, -1.55)
    drum(0x7fffea, 11.7, 11.6, 0.18, -1.26)
    drum(0x5580a5, 10.8, 9.7, 2.2, -0.15)
    drum(crowns[i], 10.7, 10.9, 0.65, 1)
    if (i < 2) {
      for (let j = 0; j < 8; j++)
        tree((j % 2 ? 1 : -1) * (6 + (j % 3)), -4 + j * 0.95, 2 + ((j * 7) % 5) * 0.5, i === 1)
      if (i === 0) {
        box(cream, 0, 2.9, -4.6, 7, 3.2, 2.8)
        shape(new T.CylinderGeometry(0, 3, 2, 4).scale(2, 1, 1), 0xff6950, 0, 5.3, -4.5, Math.PI / 4)
        for (let j = -1; j <= 1; j++) box(ink, 2.4 * j, 3, -3.17, 1, 1.6, 0.2)
      } else {
        for (const side of [-1, 1]) {
          box(white, side * 4, 2.5, -4, 0.16, 3, 0.16)
          shape(new T.ConeGeometry(2, 1.1, 8), side > 0 ? 0xff5342 : 0xffad00, side * 4, 4, -4)
        }
      }
    } else {
      if (i === 2 || i === 4) {
        for (let j = 0; j < 7; j++) {
          const h = 2 + ((j * 7 + i) % 6)
          box(j % 2 ? stone : ink, j * 2 - 6, 1.2 + h / 2, -4, 1.8, h, 1.8)
          for (let l = 2; l < h + 1; l++)
            box(i === 2 ? 0xfc6bb5 : 0xffc46a, j * 2 - 6, l, -3.08, 1.4, 0.24, 0.12)
        }
        shape(new T.CylinderGeometry(0.16, 1.38, 10, 4), i === 2 ? 0xff5c42 : cream, 3.5, 6.1, -4)
        box(white, 3.5, 8.2, -4, 1.7, 0.7, 1.7)
      }
      if (i === 5) for (let j = 0; j < 9; j++) tree((j - 4) * 1.8, -4, 2.3 + (j % 2))
      for (const s of [-1, 1]) {
        for (let j = 0; j < 3; j++)
          box(
            j === 2 ? cream : j === 1 ? blue : ink,
            (5.7 + j * 0.85) * s,
            1.7 + j * 0.55,
            0,
            1,
            1.2 + j,
            6.5,
          )
        if (i === 3 || i === 6) {
          for (const d of [-2.5, 2.5]) {
            box(ink, 7 * s, 4.4, d, 0.24, 6, 0.24)
            box(white, 7 * s, 7.4, d, 2, 1.3, 0.35)
          }
          box(i === 6 ? 0xffc732 : white, 6.5 * s, 5.1, 0, 3.3, 0.55, 8)
        }
      }
      if (i === 6) {
        shape(new T.CylinderGeometry(2.1, 0.52, 3.1, 12), 0xffbc12, 0, 6, -4)
        box(0xffc33d, 0, 3.7, -4, 0.66, 2.3, 0.66)
        for (const s of [-1, 1]) shape(new T.TorusGeometry(1.18, 0.28, 6, 16), 0xffcc37, 1.64 * s, 6.2, -4)
      }
    }
    const yaw = (i % 2 ? 1 : -1) * 0.27
    function court(c: number, u: number, v: number, h: number, w: number, d: number) {
      box(c, u * Math.cos(yaw) + v * Math.sin(yaw), h, v * Math.cos(yaw) - u * Math.sin(yaw), w, 0.1, d, yaw)
    }
    court(ink, 0, 0, 1.4, 10.8, 6.7)
    court(decks[i], 0, 0, 1.52, 10.5, 6.5)
    for (const j of [-1, 1]) {
      court(white, 4.5 * j, 0, 1.61, 0.14, 5.3)
      court(white, 0, 2.6 * j, 1.61, 9, 0.14)
      court(white, 0, 1.95 * j, 1.61, 9, 0.1)
      court(white, 2.3 * j, 0, 1.61, 0.1, 3.9)
    }
    court(white, 0, 0, 1.61, 4.6, 0.11)
    box(ink, 0, 1.98, 0, 0.15, 0.87, 6.4, yaw)
    court(white, 0, 0, 2.44, 0.21, 6.45)
  }
  const geometry = mergeGeometries(models)
  models.forEach((g) => g.dispose())
  const material = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82 })
  scene.add(new T.Mesh(geometry, material))
  root.prepend(canvas)
  root.classList.add('rendered')
  const resize = () => {
    if (!root.isConnected) {
      observer.disconnect()
      geometry.dispose()
      material.dispose()
      gl.dispose()
      gl.forceContextLoss()
      return
    }
    gl.setPixelRatio(Math.min(2, devicePixelRatio))
    gl.setSize(root.clientWidth, root.clientHeight, false)
    gl.render(scene, cam)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(root)
  resize()
}

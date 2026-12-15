import * as T from 'three'

// Cup presentation takes place on the far baseline, in the same lights
// and stadium as the final. No tracked object is moved in the simulation.
export function makePodium() {
  const group = new T.Group()
  const gold = new T.MeshStandardMaterial({
    color: 0xffbc37,
    emissive: 0x592100,
    metalness: 0.5,
    roughness: 0.19,
    side: T.DoubleSide,
  })
  const rim = new T.MeshStandardMaterial({ color: 0xffea82, metalness: 0.22, roughness: 0.15 })
  const base = new T.MeshStandardMaterial({ color: 0x132653, roughness: 0.35 })
  function part(geo: T.BufferGeometry, mat: T.Material, y: number) {
    const obj = new T.Mesh(geo, mat)
    obj.position.y = y
    obj.castShadow = true
    group.add(obj)
    return obj
  }
  part(new T.CylinderGeometry(0.34, 0.47, 0.72, 8), base, 0.36).rotation.y = Math.PI / 8
  part(new T.CylinderGeometry(0.39, 0.39, 0.055, 8), rim, 0.742)
  part(new T.CylinderGeometry(0.33, 0.33, 0.1, 16), base, 0.82)
  const profile = [
    [0, 0.86],
    [0.275, 0.86],
    [0.275, 0.92],
    [0.12, 0.985],
    [0.08, 1.04],
    [0.08, 1.14],
    [0.153, 1.18],
    [0.236, 1.235],
    [0.3, 1.32],
    [0.34, 1.42],
    [0.346, 1.62],
    [0.38, 1.68],
    [0.34, 1.69],
    [0.3, 1.55],
    [0.21, 1.36],
    [0, 1.29],
  ]
  part(
    new T.LatheGeometry(
      profile.map(([x, y]) => new T.Vector2(x, y)),
      40,
    ),
    gold,
    0,
  )
  for (const [rad, height] of [
    [0.36, 1.68],
    [0.33, 1.44],
    [0.105, 1.07],
    [0.28, 0.907],
  ]) {
    part(new T.TorusGeometry(rad, 0.017, 8, 36), rim, height).rotation.x = -Math.PI / 2
  }
  for (const side of [-1, 1]) {
    const curve = new T.CatmullRomCurve3(
      [
        [0.306, 1.55],
        [0.5, 1.65],
        [0.54, 1.5],
        [0.46, 1.38],
        [0.26, 1.29],
      ].map(([x, y]) => new T.Vector3(side * x, y, 0)),
    )
    part(new T.TubeGeometry(curve, 20, 0.029, 7), gold, 0)
  }
  const plaque = document.createElement('canvas')
  plaque.width = 256
  plaque.height = 128
  const c = plaque.getContext('2d')!
  c.fillStyle = '#ffde76'
  c.fillRect(0, 0, 256, 128)
  c.fillStyle = '#1a2144'
  c.textAlign = 'center'
  c.font = "italic 900 44px 'Barlow Condensed',sans-serif"
  c.fillText('RALLY RUSH', 128, 57)
  c.font = 'bold 30px Barlow,sans-serif'
  c.fillText('CHAMPION', 128, 102)
  const map = new T.CanvasTexture(plaque)
  map.colorSpace = T.SRGBColorSpace
  const plate = part(new T.PlaneGeometry(0.278, 0.139), new T.MeshBasicMaterial({ map }), 0.44)
  plate.rotation.x = -0.164
  plate.position.z = 0.368
  const particles = new T.InstancedMesh(
    new T.PlaneGeometry(0.041, 0.082),
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    220,
  )
  particles.frustumCulled = false
  const confetti = new T.Object3D()
  for (let i = 0; i < particles.count; i++)
    particles.setColorAt(i, new T.Color([0xffff65, 0xf76c5e, 0x5effe0, 0xffb936, 0xffffff][i % 5]))
  group.add(particles)
  group.position.set(0.77, 0, -10.4)
  group.visible = false
  return {
    group,
    animate(t: number) {
      for (let i = 0; i < particles.count; i++) {
        const wind = i * 13.123 + t * (1.5 + (i % 4))
        const age = (i * 0.371 + t * (0.43 + (i % 6) * 0.055)) % 1
        confetti.position.set(
          -0.8 + Math.sin(i * 1.23) * 3.6 + 0.3 * Math.sin(wind),
          4.6 - 5.2 * age ** 1.3,
          Math.cos(i * 2.41) * 2.2,
        )
        confetti.rotation.set(wind, i + wind * 0.43, wind * 0.8)
        confetti.updateMatrix()
        particles.setMatrixAt(i, confetti.matrix)
      }
      particles.instanceMatrix.needsUpdate = true
    },
  }
}

// The film is rendered off-line at a fixed time step. All coordinates below
// use a 1920 x 1080 stage. The wordmark itself is the studio's transparent PNG.
export async function studio(canvas, src) {
  const logo = new Image()
  logo.src = src
  await logo.decode()
  const ctx = canvas.getContext('2d', { alpha: false })
  const pi = Math.PI
  const clamp = (x) => Math.max(0, Math.min(1, x))
  const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
  const at = (t, a, b) => ease((t - a) / (b - a))
  let seed = 337
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const motes = Array.from({ length: 122 }, () => [random() * 1920, random() * 1110, random(), random()])
  const sparks = Array.from({ length: 24 }, () => [random() * pi, 60 + random() * 200, random()])
  const letters = [
    [0, 243],
    [294, 277],
    [622, 278],
    [951, 313],
    [1314, 278],
    [1643, 243],
    [1937, 243],
  ]
  const plate = document.createElement('canvas')
  plate.width = 2340
  plate.height = 670
  const ink = plate.getContext('2d')
  const scale = 0.495
  const left = 960 - 1090 * scale,
    top = 527 - 173.5 * scale
  const p1 = [left + 34.8 * scale, top + 311.6 * scale],
    p2 = [left + 207.7 * scale, top + 34.8 * scale]
  function light(x, y, w, h, rgb, alpha) {
    if (alpha <= 0) return
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(w, h)
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    g.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')')
    g.addColorStop(0.29, 'rgba(' + rgb + ',' + alpha * 0.48 + ')')
    g.addColorStop(1, 'rgba(' + rgb + ',0)')
    ctx.fillStyle = g
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  function flare(x, y, alpha, size) {
    light(x, y, 185 * size, 3 * size, '173,226,255', alpha * 0.57)
    light(x, y, 45 * size, 45 * size, '116,206,255', alpha * 0.7)
    light(x, y, 10 * size, 63 * size, '233,250,255', alpha * 0.8)
    light(x, y, 19 * size, 16 * size, '255,255,255', alpha)
  }
  function backdrop(t) {
    ctx.fillStyle = '#020512'
    ctx.fillRect(0, 0, 1920, 1080)
    light(1100 + 140 * Math.sin(0.8 * t), 615, 1300, 805, '13,53,124', 0.47)
    light(554, 690, 875, 550, '9,92,169', 0.21)
    const impact = at(t, 0.22, 0.55) * (1 - at(t, 0.56, 1.44))
    light(360, 627, 536, 330, '214,65,15', impact * 0.22)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    // Wide translucent folds and a sharp edge on each travelling ribbon.
    for (let i = 0; i < 3; i++) {
      const color = ['32,143,255', '88,83,239', '30,101,247'][i]
      function height(x, f) {
        const u = x / 1920
        return (
          788 +
          Math.sin(4.9 * u - 0.54 * t + i * 0.86) * 88 +
          Math.cos(7 * u + t * 0.44) * 19 +
          (u - 0.46) * [310, -335, 80][i] +
          f * (112 * Math.sin(5.3 * u - 0.37 * t + 1.9 * i) + 54)
        )
      }
      const edge = ctx.createLinearGradient(0, 0, 1920, 0)
      for (const [x, a] of [
        [0, 0.2],
        [0.16, 0.55],
        [0.35, 0.04],
        [0.63, 0.03],
        [0.86, 0.5],
        [1, 0.22],
      ])
        edge.addColorStop(x, 'rgba(' + color + ',' + a + ')')
      ctx.strokeStyle = edge
      for (let n = 0; n < 46; n++) {
        const f = n / 45
        ctx.globalAlpha = (n === 0 ? 0.7 : n % 8 === 0 ? 0.22 : 0.066) * (1 - f) ** 1.3
        ctx.lineWidth = n === 0 ? 2 : 1
        ctx.beginPath()
        for (let x = 0; x <= 1920; x += 12) ctx.lineTo(x, height(x, f))
        ctx.stroke()
      }
      const wash = ctx.createLinearGradient(0, 585, 0, 1010)
      wash.addColorStop(0, 'rgba(' + color + ',0)')
      wash.addColorStop(0.54, 'rgba(' + color + ',.074)')
      wash.addColorStop(1, 'rgba(' + color + ',0)')
      ctx.globalAlpha = 1
      ctx.fillStyle = wash
      ctx.beginPath()
      for (let x = 0; x <= 1920; x += 12) ctx.lineTo(x, height(x, 0))
      ctx.lineTo(1920, 1080)
      ctx.lineTo(0, 1080)
      ctx.fill()
    }
    for (const [x, y, v, j] of motes) {
      const a = (0.46 + 0.4 * Math.sin(22 * j + t * 1.7)) * (0.14 + v * 0.32)
      const px = x + t * 11 * v,
        py = y - 27 * t * v
      light(px, py, 3 + v * 4, 3 + v * 4, v > 0.84 ? '255,149,84' : '75,159,255', a * 0.55)
      ctx.fillStyle = 'rgba(155,213,255,' + a + ')'
      ctx.beginPath()
      ctx.arc(px, py, 0.53 + v * 1.38, 0, 2 * pi)
      ctx.fill()
    }
    ctx.restore()
  }
  function wordmark(t) {
    ink.clearRect(0, 0, plate.width, plate.height)
    ink.save()
    ink.translate(80, 180)
    // The two orange dots in the S are the landing targets. Reveal those
    // portions separately while preserving the exact source silhouette.
    for (let i = 0; i < letters.length; i++) {
      const [x, w] = letters[i]
      const elapsed = t - 0.43 - i * 0.071
      if (elapsed <= 0) continue
      const k = 1 - Math.exp(-7.9 * elapsed) * (Math.cos(14.9 * elapsed) + 0.27 * Math.sin(14.9 * elapsed))
      ink.save()
      ink.globalAlpha = at(elapsed, 0, 0.195)
      ink.translate(x + w / 2, 173.5 + 142 * (1 - k))
      ink.scale(0.76 + 0.24 * k, 0.41 + 0.59 * k)
      ink.translate(-x - w / 2, -173.5)
      if (i === 0) {
        ink.beginPath()
        ink.rect(0, 0, w, 347)
        ink.rect(170, 0, 73, 76)
        ink.rect(0, 274, 74, 73)
        ink.clip('evenodd')
      }
      ink.drawImage(logo, x, 0, w, 347, x, 0, w, 347)
      ink.restore()
    }
    if (t >= 0.46) ink.drawImage(logo, 0, 274, 74, 73, 0, 274, 74, 73)
    if (t >= 0.92) ink.drawImage(logo, 170, 0, 73, 76, 170, 0, 73, 76)
    ink.globalCompositeOperation = 'source-atop'
    const surface = ink.createLinearGradient(0, 0, 44, 348)
    for (const [p, c] of [
      [0, '#ffffff10'],
      [0.41, '#ffffff05'],
      [0.5, '#fff3'],
      [0.51, '#4372b416'],
      [0.98, '#3c76b62b'],
      [1, '#eefbff24'],
    ])
      surface.addColorStop(p, c)
    ink.fillStyle = surface
    ink.fillRect(-80, -180, 2340, 670)
    const x = (t - 1.406) * 4450
    const shine = ink.createLinearGradient(x - 220, 30, x + 177, 187)
    for (const [p, c] of [
      [0, '#bcefff00'],
      [0.23, '#b1dcff77'],
      [0.39, '#fff'],
      [0.51, '#ffffffde'],
      [0.58, '#ffffff20'],
      [0.68, '#c4e9ff88'],
      [1, '#fafaff00'],
    ])
      shine.addColorStop(p, c)
    ink.fillStyle = shine
    ink.fillRect(-80, -180, 2340, 670)
    ink.restore()
    const dx = left - 80 * scale,
      dy = top - 180 * scale
    const w = plate.width * scale,
      h = plate.height * scale
    ctx.save()
    ctx.shadowBlur = 28
    ctx.shadowColor = '#00051edd'
    ctx.shadowOffsetY = 19
    ctx.drawImage(plate, dx, dy + 4, w, h)
    ctx.restore()
    ctx.save()
    ctx.filter = 'brightness(55%)'
    ctx.drawImage(plate, dx, dy + 4, w, h)
    ctx.restore()
    ctx.drawImage(plate, dx, dy, w, h)
    if (x > -120 && x < 2460) {
      const edgeGlow = at(x, -80, 140) * (1 - at(x, 2100, 2420))
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      light(left + x * scale, 525, 122, 218, '104,177,255', edgeGlow * 0.22)
      for (const [sx, sy] of [
        [109, 32],
        [822, 11],
        [1107, 7],
        [1580, 110],
        [2135, 8],
      ]) {
        const pulse = 1 - ease(Math.abs(x - sx) / 245)
        flare(left + sx * scale, top + sy * scale, pulse, sx === 1107 ? 1.38 : 0.75)
      }
      ctx.restore()
    }
  }
  function title(txt, y, size, tracking, alpha) {
    ctx.save()
    ctx.font = '500 ' + size + 'px Arial,sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.globalAlpha = alpha
    ctx.fillStyle = '#d5eaff'
    ctx.shadowColor = '#4988ffab'
    ctx.shadowBlur = 16
    const widths = Array.from(txt, (l) => ctx.measureText(l).width)
    let x = 960 - (widths.reduce((a, b) => a + b, 0) + (txt.length - 1) * tracking) / 2
    for (let i = 0; i < txt.length; i++) {
      ctx.fillText(txt[i], x + widths[i] / 2, y)
      x += widths[i] + tracking
    }
    ctx.restore()
  }
  function flight(t) {
    if (t < 0.46) {
      const u = clamp(t / 0.46)
      return [-130 + (p1[0] + 130) * u, 125 + (p1[1] - 125) * u * u, 78 - 59 * u]
    }
    const u = clamp((t - 0.46) / 0.46)
    return [
      p1[0] + (p2[0] - p1[0]) * u,
      p1[1] + (p2[1] - p1[1]) * u - 484 * u * (1 - u),
      17.4 + 8 * Math.sin(pi * u),
    ]
  }
  function ball(t) {
    if (t >= 1.125) return
    const [x, y, r] = flight(t)
    const alpha = 1 - at(t, 0.94, 1.125)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let k = 1; k <= 21; k++) {
      const [px, py, pr] = flight(t - k * 0.004)
      light(px, py, pr * 0.9, pr * 0.95, '255,108,21', alpha * 0.096 * (1 - k / 22))
    }
    light(x, y, r * 3.6, r * 3.6, '255,101,7', alpha * 0.47)
    ctx.restore()
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(x, y)
    const squash = 1 - ease(Math.abs(t - 0.46) / 0.048)
    ctx.scale(r * (1 + 0.2 * squash), r * (1 - 0.2 * squash))
    const fill = ctx.createRadialGradient(-0.37, -0.42, 0.02, 0, 0, 1)
    for (const [p, c] of [
      [0, '#fff0a5'],
      [0.18, '#ffb44f'],
      [0.54, '#ff7927'],
      [0.86, '#ce4512'],
      [1, '#ffac60'],
    ])
      fill.addColorStop(p, c)
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(0, 0, 1, 0, 2 * pi)
    ctx.fill()
    ctx.clip()
    ctx.rotate(8 * t)
    // Project the two felt seams from a rotating unit sphere.
    ctx.strokeStyle = '#fff3c8'
    ctx.lineWidth = 0.069
    ctx.lineCap = 'round'
    ctx.beginPath()
    let drawing = false
    for (let i = 0; i <= 240; i++) {
      const a = (i * pi) / 120,
        lat = 0.82 * Math.cos(2 * a)
      const u = Math.sin(lat),
        v = Math.cos(lat) * Math.cos(a),
        w = Math.cos(lat) * Math.sin(a)
      const spin = t * 5.8
      const px = u * Math.cos(spin) + w * Math.sin(spin),
        pz = w * Math.cos(spin) - u * Math.sin(spin)
      if (pz > 0) {
        if (drawing) ctx.lineTo(px, v)
        else ctx.moveTo(px, v)
      }
      drawing = pz > 0
    }
    ctx.stroke()
    ctx.restore()
  }
  function landing(point, t) {
    if (t < 0 || t > 0.58) return
    const [x, y] = point,
      u = t / 0.58
    const a = (1 - u) ** 2
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    light(x, y, 300, 9, '255,125,45', a * 0.84)
    light(x, y, 130, 100, '255,92,8', a * 0.6)
    ctx.lineWidth = 2.3 - u * 2
    ctx.strokeStyle = 'rgba(255,187,95,' + a * 0.85 + ')'
    ctx.beginPath()
    ctx.ellipse(x, y + 14, 13 + 165 * u, 2 + 21 * u, 0, 0, 2 * pi)
    ctx.stroke()
    for (const [angle, speed, z] of sparks) {
      const px = x + Math.cos(angle) * speed * u,
        py = y - Math.sin(angle) * speed * u + 78 * u * u
      light(px, py, 4 + z * 3, 4 + z * 3, '255,173,66', a)
    }
    ctx.restore()
  }
  return function draw(t) {
    ctx.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0)
    backdrop(t)
    ctx.save()
    const s = 1 + 0.021 * (1 - at(t, 0.2, 2.8)) + 0.008 * at(t, 2.85, 3.5)
    ctx.translate(960, 540)
    ctx.scale(s, s)
    ctx.translate(-960, -540)
    const show = at(t, 0.88, 1.44)
    const glow = at(t, 0.51, 1.29)
    light(960, 603, 806, 218, '32,120,247', glow * 0.18)
    light(960, 797, 588, 27, '35,119,239', glow * 0.23)
    wordmark(t)
    landing(p1, t - 0.46)
    landing(p2, t - 0.92)
    ball(t)
    title('A', 362 + 10 * (1 - show), 33, 0, show * 0.83)
    title('PRODUCTION', 700 + (1 - show) * 16, 34, 16 + 12 * (1 - show), show * 0.94)
    ctx.restore()
    if (t < 0.16 || t > 3.03) {
      ctx.fillStyle = 'rgba(2,5,18,' + (1 - at(t, 0, 0.16) + at(t, 3.03, 3.5)) + ')'
      ctx.fillRect(0, 0, 1920, 1080)
    }
  }
}

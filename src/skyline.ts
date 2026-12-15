// The venue mural is painted once per environment. The lower half stays in
// view during play. The upper sky fills the frame on the approach to court.
type Paint = string | CanvasGradient
const TAU = 2 * Math.PI
const W = 1536,
  H = 512

const skies = [
  ['#0072cc', '#47bdff', '#d5f8ff', '#ffeeb5'],
  ['#105bcc', '#29bffd', '#a5fffc', '#fffbd6'],
  ['#151566', '#6138bf', '#ff81aa', '#ffca88'],
  ['#0047c2', '#129afb', '#90deff', '#fffbdd'],
  ['#060e37', '#162674', '#6643aa', '#f79475'],
  ['#2352a6', '#7fb9ee', '#d1f1ff', '#ffedc7'],
  ['#2b2c97', '#be498f', '#ff995a', '#ffef9b'],
  ['#080934', '#272077', '#6057d2', '#ef79bc'],
]

export function drawSkyline(c: CanvasRenderingContext2D, stage: number, sterling: boolean) {
  c.save()
  c.setTransform(c.canvas.width / W, 0, 0, c.canvas.height / H, 0, 0)
  const final = stage === 7
  const night = stage === 5 || (final && sterling)
  const sunset = stage === 3 || (final && !sterling)
  // Fixed seed so a resize, flyover or replay always reveals the same skyline.
  let state = 8937 + stage
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const pick = (items: string[]) => items[Math.floor(random() * items.length)]
  function wash(y: number, end: number, ...colors: string[]) {
    const g = c.createLinearGradient(0, y, 0, end)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function rect(fill: Paint, x: number, y: number, w: number, h: number) {
    c.fillStyle = fill
    c.fillRect(x, y, w, h)
  }
  function ellipse(fill: Paint, x: number, y: number, rx: number, ry = rx) {
    c.fillStyle = fill
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, TAU)
    c.fill()
  }
  function path(points: number[]) {
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
  }
  function poly(fill: Paint, ...points: number[]) {
    path(points)
    c.fillStyle = fill
    c.fill()
  }
  function stroke(color: Paint, width: number, ...points: number[]) {
    path(points)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  function glow(x: number, y: number, radius: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    ellipse(g, x, y, radius)
  }
  function glint(x: number, y: number, r: number, color = '#fffcea') {
    poly(
      color,
      x - r,
      y,
      x - r * 0.14,
      y - r * 0.14,
      x,
      y - r * 1.45,
      x + r * 0.14,
      y - r * 0.14,
      x + r,
      y,
      x + r * 0.14,
      y + r * 0.14,
      x,
      y + r * 1.45,
      x - r * 0.14,
      y + r * 0.14,
    )
  }
  function flag(x: number, y: number, size: number, color: string) {
    rect('#eff7ff', x, y - size, size * 0.037, size)
    ellipse('#ffda62', x + size * 0.018, y - size, size * 0.045)
    const top = y - size * 0.97
    poly(
      color,
      x,
      top,
      x + 0.24 * size,
      top - 0.025 * size,
      x + 0.5 * size,
      top + 0.06 * size,
      x + 0.69 * size,
      top + 0.015 * size,
      x + 0.63 * size,
      top + 0.19 * size,
      x + 0.69 * size,
      top + 0.34 * size,
      x + 0.46 * size,
      top + 0.4 * size,
      x + 0.2 * size,
      top + 0.31 * size,
      x,
      top + 0.35 * size,
    )
    poly(
      '#ffffff5c',
      x,
      top,
      x + 0.24 * size,
      top - 0.025 * size,
      x + 0.43 * size,
      top + 0.05 * size,
      x + 0.23 * size,
      top + 0.13 * size,
      x,
      top + 0.12 * size,
    )
  }

  const palette = skies[final && sterling ? 7 : stage - 1] ?? skies[0]
  rect(wash(0, 425, ...palette), 0, 0, W, H)
  if (night || sunset) {
    for (let i = 0; i < 360; i++) {
      const x = random() * W,
        y = random() * (night ? 327 : 170)
      if (i % 22 === 0) glint(x, y, random() * 3 + 1.5)
      else ellipse('#ffffffaa', x, y, 0.35 + random() * 0.8)
    }
  }
  function sun(x: number, y: number, r: number) {
    glow(x, y, r * 4, sunset ? '#ffb443cc' : '#fffde4af')
    glow(x, y, r * 2, '#fff59ce6')
    ellipse(wash(y - r, y + r, '#fffef2', sunset ? '#ffe072' : '#fffec4'), x, y, r)
  }
  if (stage === 3) sun(605, 292, 63)
  else if (night) {
    const x = stage === 5 ? 1050 : 690
    glow(x, 181, 125, '#b0c6ff80')
    c.fillStyle = '#fff7d1'
    c.beginPath()
    c.arc(x, 181, 34, -Math.PI / 2, 0, true)
    c.bezierCurveTo(x + 4, 193, x - 14, 170, x, 147)
    c.fill()
  } else if (final) sun(738, 361, 78)
  else sun(stage === 6 ? 682 : stage === 4 ? 775 : 1003, 189, 53)

  // Cloud banks have a warm upper edge, blue undersides and thin wind streaks.
  for (let i = 0; i < 22; i++) {
    const x = random() * W,
      y = 54 + random() * 287
    const w = 64 + random() * 169,
      h = w * (night || sunset ? 0.088 : 0.236)
    const fill = night
      ? wash(y - h, y, '#a895ff35', '#5657af16')
      : sunset
        ? wash(y - h, y, '#ffd592cd', '#b2509586')
        : wash(y - h, y, '#ffffff', '#f4fdff', '#b4dcff')
    c.save()
    c.globalAlpha = 0.38 + 0.42 * random()
    for (let j = 0; j < 7; j++) {
      const t = (j - 3) / 3
      const r = h * (0.23 + 0.7 * (1 - Math.abs(t))) * (0.7 + 0.56 * random())
      ellipse(fill, x + w * t * 0.39, y - r * 0.32, w * (0.11 + 0.08 * random()), r * 0.67)
    }
    ellipse(fill, x, y, w * 0.59, h * 0.21)
    ellipse(night ? '#ae91fa38' : '#fff9ebae', x + w * 0.22, y + h * 0.33, w * 0.32, h * 0.044)
    c.restore()
  }
  if (!night && !final) {
    for (let j = 0; j < 11; j++) {
      const x = 484 + j * 17,
        y = 248 + Math.sin(j * 0.62) * 11 + random() * 20
      stroke('#1d497589', 1.55, x - 5, y - 2, x, y + 1, x + 4, y - 3)
    }
  }

  function hills(fill: Paint, y: number, h: number, phase: number) {
    const points = [0, H]
    for (let x = 0; x <= W; x += 8)
      points.push(
        x,
        y +
          h *
            (0.53 * Math.sin(x / 115 + phase) +
              0.32 * Math.sin(x / 67) +
              0.15 * Math.sin(x / 23) +
              0.1 * random()),
      )
    poly(fill, ...points, W, H)
  }
  // Buildings share an atmospheric fade. Foreground glazing and roof forms
  // change between the daytime and illuminated waterfronts.
  function towers(y: number, height: number, near: boolean, face: string, side: string) {
    const lit = night || sunset
    const lights =
      stage === 3
        ? ['#ff83ae', '#53f8ff', '#fff597']
        : stage === 5
          ? ['#fff3bc', '#fbb757', '#73dfff']
          : ['#fff2ae', '#ff967f', '#83eaff']
    for (let x = -12; x < W;) {
      const w = (near ? 24 : 12) + random() * (near ? 42 : 23)
      const h = height * (0.18 + 0.82 * random()) * (0.76 + 0.24 * Math.sin(x * 0.017))
      const t = y - h,
        left = x + 0.68 * w
      rect(wash(t, y, face, side), x, t, w, h)
      rect(side, left, t, 0.32 * w, h)
      if (random() < 0.67) {
        rect(side, x + 0.15 * w, t - 7, 0.48 * w, 7)
        if (random() < 0.33) {
          rect(side, x + 0.4 * w, t - 21, 1.4, 18)
          if (lit && near) ellipse('#ffa2a2', x + 0.4 * w + 0.7, t - 21, 1.65)
        }
      }
      if (near) {
        const stripe = random() < 0.4
        for (let v = t + 5; v < y - 2; v += 7) {
          if (stripe) rect(lit && random() < 0.34 ? pick(lights) : '#b4eaff52', x + 2, v, w * 0.6, 1.5)
          else
            for (let u = x + 3; u < x + w - 4; u += 6)
              if (random() < 0.64) rect(lit ? pick(lights) : '#d3faffad', u, v, 3.2, 2.2)
        }
        if (lit) {
          const beam = pick(lights)
          rect(beam, x + 1, t, w * 0.7, 2)
          if (random() < 0.37) {
            const g = c.createLinearGradient(left - 12, 0, left + 12, 0)
            g.addColorStop(0, beam + '00')
            g.addColorStop(0.5, beam + '99')
            g.addColorStop(1, beam + '00')
            rect(g, left - 12, t, 24, h)
            rect(beam, left, t, 1.7, h)
          }
        } else {
          rect('#ebfdffab', x + 1, t, w, 2)
          rect('#e1f6ff44', x + 2, t, 3.2, h)
        }
      }
      x += w + random() * 12 - 7
    }
  }
  function crown(x: number, y: number, r: number, near: boolean) {
    const leaves = near
      ? ['#115f59', '#168854', '#42ac4f', '#83d444', '#c4ed64']
      : ['#247775', '#258c79', '#3eaa7c', '#74c777', '#a8de82']
    ellipse(leaves[0], x, y + r * 0.23, r, r * 0.78)
    for (let j = 0; j < 18; j++) {
      const t = (TAU * j) / 18,
        d = 0.58 + 0.31 * random()
      const px = x + r * Math.sin(t) * d,
        py = y + r * Math.cos(t) * d * 0.89
      const radius = r * (0.29 + 0.16 * random())
      const level = py > y + 0.35 * r ? 0 : py > y ? 1 : 2
      ellipse(leaves[level], px, py, radius, radius * 0.84)
      ellipse(leaves[level + 1], px + radius * 0.12, py - 0.32 * radius, radius * 0.8, radius * 0.46)
      if (level === 2)
        ellipse(leaves[4], px + radius * 0.29, py - 0.65 * radius, radius * 0.41, radius * 0.16)
    }
    for (let j = 0; j < 40; j++) {
      const px = x + (random() - 0.5) * r * 1.65,
        py = y - 0.61 * r + random() * r
      ellipse(leaves[py < y ? 3 : 2], px, py, 0.084 * r, 0.032 * r)
    }
  }
  function tree(x: number, size: number) {
    const y = H - size
    poly('#674537', x - size * 0.093, H, x - 3, y, x + 8, y, x + size * 0.06, H)
    stroke('#b77b41', size * 0.03, x + 4, H, x, y + 0.5 * size, x + size * 0.31, y + size * 0.17)
    stroke('#674537', size * 0.05, x, y + size * 0.59, x - size * 0.36, y + 0.18 * size)
    for (const s of [-1, 1]) crown(x + s * size * 0.29, y + size * 0.18, size * 0.38, true)
    crown(x, y - size * 0.07, size * 0.43, true)
  }
  function palm(x: number, size: number, lean: number) {
    c.save()
    c.translate(x, H)
    c.scale(size, size)
    const fx = (t: number) => lean * t * (1.6 - 0.6 * t)
    for (let i = 0; i < 16; i++) {
      const a = i / 16,
        b = (i + 1) / 16,
        r = 0.058 - 0.031 * a
      poly(
        night ? '#27163e' : i % 2 ? '#764033' : '#904b34',
        fx(a) - r,
        -a,
        fx(a) + r,
        -a,
        fx(b) + r,
        -b - 0.008,
        fx(b) - r,
        -b - 0.008,
      )
      stroke(night ? '#99516d' : '#efa458', r * 0.58, fx(a) + r * 0.76, -a, fx(b) + r * 0.71, -b)
    }
    c.translate(lean, -1)
    for (const side of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        const w = side * [0.38, 0.66, 0.63, 0.5, 0.29][j] * (0.94 + 0.15 * random()),
          h = [0.05, 0.17, 0.23, 0.34, 0.39][j]
        const drop = [0.41, 0.19, -0.02, -0.17, -0.31][j] + 0.12 * random()
        const fy = (t: number) => drop * t * t - 3.4 * h * t * (1 - t)
        const shade = (
          night
            ? ['#191842', '#1c2053', '#282962', '#35397e', '#53438a']
            : ['#055858', '#078069', '#07965c', '#3cb647', '#65cb46']
        )[j]
        for (let i = 0; i < 13; i++) {
          const t = i / 13,
            u = (i + 1) / 13
          const length = (0.032 + 0.192 * Math.sin(Math.PI * t)) * (0.65 + random() * 0.4)
          poly(
            shade,
            w * t,
            fy(t) - 0.012,
            w * u,
            fy(u) - 0.012,
            w * u,
            fy(u) + length * 0.4,
            w * t,
            fy(t) + length * 0.36,
          )
          poly(
            shade,
            w * t,
            fy(t),
            w * u,
            fy(u),
            w * u + side * 0.061,
            fy(u) + length,
            w * t + side * 0.053,
            fy(t) + length * 0.57,
          )
          stroke(night ? '#bd86b3' : j > 2 ? '#c3ee5a' : '#59be55', 0.012, w * t, fy(t), w * u, fy(u))
        }
      }
      ellipse(night ? '#1a1037' : '#995b29', 0.045 * side, 0.046, 0.046, 0.056)
    }
    c.restore()
  }
  function boat(x: number, y: number, h: number, color: string) {
    ellipse('#087dac96', x, y + 3, h * 0.57, 3)
    rect('#284677', x, y - h, 1.8, h)
    poly('#fffefb', x - 2, y - h, x - 2, y - 10, x - h * 0.55, y - 10)
    poly(color, x + 3, y - h * 0.87, x + 0.41 * h, y - 10, x + 3, y - 10)
    poly('#235083', x - h * 0.5, y - 7, x + h * 0.46, y - 7, x + h * 0.32, y + 1, x - h * 0.39, y + 1)
    rect('#fffbd1', x - h * 0.52, y - 7, h, 2.7)
  }
  function clock(x: number, y: number, r: number) {
    ellipse('#ffc958', x, y, r + 2)
    ellipse('#17344b', x, y, r)
    ellipse('#fff8d7', x, y, r * 0.85)
    for (let j = 0; j < 12; j++)
      ellipse(
        '#234063',
        x + 0.7 * r * Math.cos((TAU * j) / 12),
        y + 0.7 * r * Math.sin((TAU * j) / 12),
        r * 0.077,
      )
    stroke('#163547', r * 0.12, x - r * 0.29, y - r * 0.31, x, y, x + r * 0.48, y - r * 0.18)
  }
  function wheel(x: number, y: number, r: number) {
    stroke('#5c739b', 4, x - r * 0.37, y + r, x, y, x + r * 0.37, y + r)
    for (let i = 0; i < 30; i++) {
      const a = (i * TAU) / 30,
        b = ((i + 1) * TAU) / 30
      const px = x + Math.cos(a) * r,
        py = y + Math.sin(a) * r
      stroke('#e8f5ff', 3, px, py, x + r * Math.cos(b), y + r * Math.sin(b))
      stroke('#ecfaffce', 1, px, py, x, y)
      ellipse('#5e80aa', px, py, 4, 2.8)
    }
    ellipse('#d6eaff', x, y, 6)
  }
  function club(x: number, y: number, width: number, brick: boolean) {
    const stone = brick ? '#ae5949' : '#ffdd9b',
      shade = brick ? '#74383c' : '#d87945'
    const tile = brick ? '#30445d' : '#fa5434'
    const left = x - width / 2,
      right = x + width / 2
    rect(stone, left, y, width, H - y)
    rect(shade, right - 33, y, 33, H - y)
    if (brick) {
      for (const s of [-1, 1]) {
        const cx = x + s * 0.34 * width
        rect('#995249', cx - 11, y - 90, 22, 56)
        rect('#e6bf8d', cx - 15, y - 90, 30, 5)
      }
    }
    poly(tile, left - 14, y, left + 32, y - 60, right - 49, y - 60, right + 16, y)
    for (let u = left + 44; u < right - 45; u += 12) stroke('#ffffff33', 1.5, u, y - 60, u - 15, y)
    rect(shade, left, y + 3, width, 11)
    rect('#fffbd1', left - 14, y - 3, width + 30, 8)
    const n = Math.floor(width / 42)
    for (let j = 0; j < n; j++) {
      const u = left + ((j + 0.5) * width) / n
      rect('#faf0c7', u - 13, y + 25, 26, 47)
      rect('#18436a', u - 10, y + 28, 20, 40)
      rect('#639abc', u - 9, y + 29, 17, 16)
      rect('#faf0c7', u - 1, y + 25, 2, 44)
      rect('#faf0c7', u - 11, y + 45, 22, 3)
    }
    rect(stone, x - 47, y - 15, 94, H - y + 15)
    poly(stone, x - 49, y - 14, x, y - 76, x + 49, y - 14)
    stroke(tile, 14, x - 61, y - 9, x, y - 78, x + 61, y - 9)
    stroke('#fffbd1', 5, x - 61, y - 4, x, y - 72, x + 61, y - 4)
    clock(x, y - 22, 17)
    flag(x, y - 80, 51, brick ? '#683fa1' : '#f22c45')
    rect(shade, x - 41, y + 22, 82, 65)
    rect('#fff1c7', x - 32, y + 27, 64, 66)
    for (const offset of [-27, 2]) {
      rect('#144569', x + offset, y + 28, 25, 61)
      rect('#4894ba', x + offset + 2, y + 34, 21, 21)
    }
    for (let i = 0; i < 9; i++) {
      const u = x - 54 + i * 12
      const fabric = i % 2 ? '#fff6cf' : brick ? '#09554d' : '#ec473a'
      rect(fabric, u, y + 14, 12.2, 15)
      ellipse(fabric, u + 6, y + 29, 6, 4)
    }
  }

  if (stage === 1 || stage === 6) {
    const london = stage === 6
    hills('#87c1bb', 358, 80, 0.42)
    towers(468, london ? 157 : 209, true, london ? '#84a5c0' : '#70b3ca', london ? '#617fa3' : '#548eae')
    if (london) {
      wheel(1032, 363, 91)
      const x = 455
      rect('#c48451', x - 28, 296, 56, 165)
      for (let i = 0; i < 6; i++) rect('#f1c883', x - 27 + 9 * i, 308, 4, 143)
      rect('#63434a', x - 27, 279, 54, 57)
      clock(x, 307, 21)
      rect('#eabd7c', x - 32, 276, 64, 6)
      rect('#eabd7c', x - 32, 332, 64, 6)
      poly('#355361', x - 28, 276, x - 13, 242, x - 12, 228, x, 193, x + 12, 228, x + 13, 242, x + 28, 276)
      rect('#e9b66b', x - 15, 230, 30, 14)
      rect('#fdd26e', x - 1, 175, 2, 33)
    }
    for (let i = -10; i < W + 52; i += 40) crown(i, 437 + Math.sin(i / 105) * 16, 38 + random() * 35, false)
    if (london) {
      for (let j = 0; j < 6; j++) club(62 + 287 * j, 394 + 26 * Math.sin(j * 2.5), 271, true)
      // Trimmed ivy spilling unevenly over the garden wall.
      rect('#084c43', 0, 473, W, 52)
      for (let i = 0; i < W; i += 9) {
        const y = 465 + 11 * Math.cos(i / 38)
        ellipse(pick(['#0a6043', '#10704a', '#257b38']), i, y + 15, 21, 28)
        ellipse('#4d9d40', i + 7, y - 5, 10, 5)
        if (random() > 0.45) ellipse(pick(['#f7b2ff', '#b367fe', '#fff0be']), i, y - 2, 4)
      }
    } else {
      rect('#88c445', 0, 458, W, 54)
      club(973, 403, 291, false)
    }
    for (const [x, size] of [
      [43, 201],
      [202, 128],
      [318, 164],
      [london ? 770 : 515, london ? 100 : 138],
      [1261, 151],
      [1378, 114],
      [1512, 199],
    ])
      tree(x, size)
    for (let i = -10; i < W + 25; i += 32) crown(i, H + 18, 28 + random() * 31, true)
  } else if (stage === 2) {
    hills(wash(280, 390, '#5ba6bb', '#448e9a'), 357, 78, -1.1)
    hills('#239583', 373, 56, -0.61)
    rect(wash(362, H, '#037db7', '#0ed4db', '#6af6d8', '#a2fff5'), 0, 362, W, 150)
    rect('#d6fdff', 0, 362, W, 3)
    for (let i = 0; i < 470; i++) {
      const y = random() * 145
      ellipse(i % 4 ? '#ffffff8c' : '#0282af57', random() * W, 367 + y, 3 + random() * 21, 0.42 + 0.006 * y)
    }
    for (let j = 0; j < 55; j++) glint(1003 + (random() - 0.5) * 235, 366 + random() * 122, random() * 4 + 1)
    boat(388, 404, 97, '#ff5e47')
    boat(636, 384, 46, '#ffb61a')
    boat(948, 413, 103, '#ea4a7d')
    boat(1098, 377, 41, '#ffad36')
    hills('#fffbe8', 459, 17, 4)
    hills(wash(445, H, '#ffdc7e', '#fff0bd'), 467, 17, 4)
    for (const [x, size, lean] of [
      [58, 242, 0.5],
      [295, 166, -0.22],
      [524, 210, -0.28],
      [1235, 208, -0.35],
      [1423, 238, 0.17],
    ])
      palm(x, size, lean)
  } else if (stage === 3) {
    // Snow cap over the bay, then stacked layers of violet neon rooftops.
    poly(
      wash(225, 414, '#6467af', '#a476ac'),
      136,
      413,
      369,
      334,
      452,
      282,
      514,
      225,
      559,
      228,
      645,
      301,
      741,
      350,
      914,
      414,
    )
    poly(
      '#ffdec6',
      417,
      304,
      514,
      225,
      559,
      228,
      650,
      306,
      562,
      262,
      578,
      291,
      536,
      256,
      498,
      302,
      511,
      263,
      462,
      297,
      489,
      265,
    )
    hills('#8765a8', 382, 34, 2.5)
    towers(453, 137, false, '#836bad', '#684692')
    const x = 1004
    glow(x, 304, 126, '#ff584978')
    for (const side of [-1, 1]) {
      const edge = (v: number) => x + side * (3 + v * v * 74)
      for (let i = 0; i < 11; i++) {
        const a = i / 11,
          b = (i + 1) / 11,
          y = 204 + 240 * a,
          t = 204 + 240 * b
        stroke('#ec3437', 7, edge(a), y, edge(b), t)
        stroke('#ffce68', 2.3, edge(a), y, edge(b), t)
        stroke('#fff0a1', 2, edge(a), y, 2 * x - edge(b), t)
        stroke('#d83844', 3, edge(a), y, 2 * x - edge(a), y)
      }
    }
    for (let i = 0; i < 9; i++) rect(i % 2 ? '#ff6b45' : '#ffeed8', x - 2, 140 + i * 8, 4, 8)
    for (const [y, w] of [
      [232, 23],
      [307, 63],
    ]) {
      rect('#e73a39', x - w / 2, y, w, 19)
      rect('#351d68', x - w / 2, y + 5, w, 8)
      for (let j = 3; j < w; j += 6) rect('#ffe967', x - w / 2 + j, y + 6, 3, 5)
      rect('#fff2a7', x - w / 2 - 4, y, w + 8, 3)
    }
    glint(x, 140, 7)
    towers(512, 216, true, '#463789', '#271750')
  } else if (stage === 4) {
    hills('#78bfcc', 371, 68, 2.1)
    towers(430, 172, false, '#63b4e7', '#6083bf')
    wheel(461, 358, 88)
    // Gilded crown and asymmetrical glass spine of the tallest tower.
    rect(wash(210, 414, '#206293', '#72b3d7'), 952, 225, 63, 189)
    rect('#194677', 991, 225, 24, 189)
    for (let u = 957; u < 1015; u += 7) rect('#a7e6fd91', u, 225, 1.5, 189)
    for (let i = 0; i < 7; i++) rect(i % 2 ? '#ffd37a' : '#c38342', 952, 212 + i * 4, 63, 3.5)
    rect('#ed5154', 1005, 199, 6, 96)
    rect('#f0f7ff', 1012, 180, 3, 219)
    towers(483, 193, true, '#3790c3', '#285791')
    // Repeating shell roofs span the park. Several blue facets per bay
    // suggest a tensioned translucent canopy catching the afternoon light.
    for (let j = -1; j < 9; j++) {
      const x = 70 + j * 188,
        y = 432 + 15 * Math.cos(j * 1.2)
      const colors = ['#9ae9ff', '#fcffff', '#e1f8ff', '#b0e9ff', '#8fceff', '#518dce']
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 6,
          b = ((k + 1) * Math.PI) / 6
        const ax = x - Math.cos(a) * 107,
          ay = y - Math.sin(a) * 68
        const bx = x - Math.cos(b) * 107,
          by = y - Math.sin(b) * 68
        poly(colors[k], ax, ay, bx, by, x + 23, y + 5)
        stroke('#feffff', 3, ax, ay, bx, by)
        stroke('#f4fdff', 1.3, ax, ay, x + 23, y + 5)
      }
      rect('#16487a', x - 106, y, 212, H - y)
      rect('#4ca6eb', x - 106, y, 212, 5)
      for (let p = -100; p < 100; p += 15) rect('#8ee9ff', x + p, y + 10, 8, 7)
      if (j % 2) flag(x, y - 70, 42, '#0b53d0')
    }
  } else if (stage === 5) {
    towers(454, 204, false, '#55519b', '#302863')
    // Paired towers and gold sky bridge to the west, sail over the water
    // to the east. Each facade picks up a different rim from the city.
    for (const x of [316, 1244]) {
      for (const dx of [0, 84]) {
        rect('#1c2159', x + dx, 272, 37, 207)
        rect('#ffc770', x + dx, 272, 3, 207)
        rect('#d49156', x + dx + 29, 272, 8, 207)
        for (let i = 0; i < 20; i++) rect('#fff191', x + dx + 4, 280 + 7 * i, 26, 2)
      }
      rect('#d48a4b', x, 269, 121, 14)
      rect('#fff6c4', x, 268, 121, 3)
    }
    const x = 602
    glow(x, 249, 153, '#27d0ff55')
    for (let i = 0; i < 10; i++) {
      const w = 7 + 11 * i,
        u = x - w * 0.49 - (i % 3) * 3,
        y = 166 + i * 25
      rect(wash(y, 480, '#4c83bb', '#161c54'), u, y, w, 488 - y)
      rect('#1b3266', u + w * 0.48, y, w * 0.52, 488 - y)
      rect('#ebebff', u, y, 2, 37)
      rect('#ffbf50', u + w - 2, y, 2, 37)
      rect('#91fcff', u - 1, y, w + 2, 2)
      for (let k = 1; k < 5; k++) {
        rect('#fff7c5', u + 2, y + 5 * k, w * 0.37, 1)
        rect('#4fd4fa', u + w * 0.57, y + 5 * k, w * 0.34, 1)
      }
    }
    stroke('#a9f3ff', 2, x - 1, 115, x - 1, 190)
    glow(x, 115, 16, '#ff8798')
    glint(x, 115, 6)
    const sail: number[] = []
    for (let j = 0; j <= 18; j++) {
      const t = j / 18,
        y = 251 + t * 171
      const dx = 78 * Math.sin(1.98 * t)
      sail.push(1016 + dx, y)
      rect('#82caff', 1016, y, dx, 9.8)
      rect('#ffe9b8', 1016, y + 7, dx, 1.7)
    }
    stroke('#ece5ff', 7, 1014, 424, 1014, 230)
    stroke('#ccecff', 4, ...sail)
    rect('#fff5b5', 1000, 282, 37, 4)
    towers(470, 187, true, '#223373', '#100f3c')
    rect(wash(464, H, '#3737a0', '#141751'), 0, 464, W, 48)
    for (let i = 0; i < 520; i++) {
      const px = random() * W,
        py = 464 + random() * 48
      rect(Math.sin(px * 0.072) < 0 ? '#efb67799' : '#9aefff99', px, py, random() * 8 + 1, 1.4)
    }
    for (const [px, size] of [
      [94, 192],
      [282, 119],
      [1345, 165],
      [1478, 208],
    ])
      palm(px, size, -0.2)
  } else if (final) {
    // Static pyrotechnics avoid sudden flashes behind gameplay. Golden trails
    // trace the arcs from the previous shells, with sparks at the leading edge.
    function bloom(x: number, y: number, radius: number, color: string) {
      glow(x, y, radius * 1.3, color + '51')
      c.save()
      c.lineCap = 'round'
      for (let i = 0; i < 59; i++) {
        const phase = ((i + 0.33 * random()) * TAU) / 59
        const r = radius * (0.43 + random() * 0.57)
        const dx = Math.sin(phase) * r,
          dy = Math.cos(phase) * r
        for (let j = 2; j < 9; j++) {
          const t = j / 9
          const px = x + dx * t,
            py = y + dy * t + 15 * t * t
          stroke(j < 5 ? color + '77' : color, j * 0.22, px, py, px + dx * 0.085, py + dy * 0.085 + 2.2 * t)
        }
        if (i % 4 === 0) glint(x + dx, y + dy + 15, random() * 4 + 1)
        else ellipse('#fffacd', x + dx, y + dy + 15, random() * 1.75 + 0.4)
      }
      c.restore()
      glow(x, y, 29, '#fff0b5da')
    }
    bloom(352, 252, 117, night ? '#fd88f6' : '#ffe4ac')
    bloom(1111, 268, 121, night ? '#50ffff' : '#fff9ac')
    bloom(542, 321, 60, '#fff396')
    bloom(1338, 154, 108, '#ffba7b')
    bloom(890, 126, 83, '#ffc8d6')
    hills(night ? '#343b93' : '#c05770', 415, 52, 0.81)
    towers(495, 149, true, night ? '#2d2f81' : '#9e3c6a', night ? '#171343' : '#53245b')
    for (const side of [-1, 1]) {
      c.save()
      c.translate(side === 1 ? 0 : W, 0)
      c.scale(side, 1)
      const roof = (x: number) => 326 + Math.sin(x / 367) * 135
      for (let j = 0; j < 12; j++) {
        const u = 58 * j,
          v = u + 58,
          y = roof(u),
          z = roof(v)
        poly(night ? '#201750' : '#492055', u, y, v, z, v, H, u, H)
        poly(night ? '#745ac6' : '#ac4b73', u, y + 1, v, z + 1, v - 18, z + 25, u, y + 25)
        stroke('#ffc567', 5, u, y, v, z)
        stroke('#fff3ab', 1.4, u, y - 2, v, z - 2)
        if (j % 2 === 0) flag(u + 6, y, 67 - 2 * j, j % 4 ? '#ffb52b' : night ? '#f634bb' : '#ee2444')
        for (let k = 0; k < 5; k++) {
          const px = u + k * 11 + 4,
            py = roof(px) + 15
          glow(px, py, 11, '#ffb944d9')
          ellipse('#fffacf', px, py, 2.5)
        }
      }
      c.restore()
    }
  }
  c.restore()
}

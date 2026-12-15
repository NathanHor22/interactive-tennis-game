import { COURT, type Game, type GameEvent } from './game'
import { runCycle } from './locomotion'
import { strings } from './strokes'
import { colors, names } from './ui'
import { strokeTrail } from './lead'
import { rivals, type Gear } from './tour'
import { venueFor } from './venues'
import { drawSkyline } from './skyline'

const portraits = [
  [270, 111, 250],
  [652, 161, 286],
  [1034, 151, 258],
  [1403, 147, 251],
]
const tau = Math.PI * 2,
  navy = '#08254a',
  lime = '#e4ff38',
  white = '#f8ffff'
const pitch = (24.95 * Math.PI) / 180,
  cos = Math.cos(pitch),
  sin = Math.sin(pitch)
type Ctx = CanvasRenderingContext2D
type Point = { x: number; y: number }

function oval(c: Ctx, x: number, y: number, rx: number, ry = rx) {
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, tau)
}
function line(c: Ctx, a: Point, b: Point) {
  c.beginPath()
  c.moveTo(a.x, a.y)
  c.lineTo(b.x, b.y)
  c.stroke()
}
function gradient(c: Ctx, y0: number, y1: number, top: string, bottom: string) {
  const g = c.createLinearGradient(0, y0, 0, y1)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  return g
}

/** Same simulation and camera as the 3D court. Cache the stadium at display resolution. */
export class FlatCourt {
  private c: Ctx
  private venue = venueFor(0, 'vega')
  private gear?: Gear
  private floor = document.createElement('canvas')
  private stands = new Image()
  private roster = new Image()
  private faces = new Map<number, HTMLImageElement>()
  private chars: number[] = []
  private w = 0
  private h = 0
  private focal = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  private flash?: Point & { time: number; size: number }
  private path: (Point & { time: number })[] = []

  constructor(readonly canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d', { alpha: false })!
    this.stands.onload = () => {
      this.w = 0
    }
    this.stands.src = '/stands.webp'
    this.roster.src = '/roster.webp'
    this.resize()
  }

  bind(game: Game, chars: number[], gear?: Gear) {
    this.venue = venueFor(game.story ?? 0, game.legend)
    this.gear = gear
    this.w = 0
    this.chars = chars
    for (const id of chars)
      if (id >= 4 && !this.faces.has(id)) {
        const img = new Image()
        img.src = '/rivals/' + rivals[id - 4] + '.png'
        this.faces.set(id, img)
      }
    this.flash = undefined
    this.path.length = 0
  }

  private resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h || (w === this.w && h === this.h)) return
    this.w = w
    this.h = h
    this.focal = Math.min(h / 0.652, w / 0.862)
    const ratio = Math.min(devicePixelRatio, 1.65, 2150 / w)
    this.canvas.width = this.floor.width = Math.round(w * ratio)
    this.canvas.height = this.floor.height = Math.round(h * ratio)
    const background = this.floor.getContext('2d', { alpha: false })!
    background.scale(ratio, ratio)
    this.paintStage(background)
    this.c.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.path.length = 0
    this.flash = undefined
  }

  private scale(z: number, y = 0) {
    return this.focal / ((30 - z) * cos + (13 - y) * sin)
  }

  project(x: number, y: number, z: number): Point {
    const s = this.scale(z, y)
    return { x: this.w / 2 + x * COURT.scaleX * s, y: this.h / 2 + ((13 - y) * cos - (30 - z) * sin) * s }
  }

  private paintStage(c: Ctx) {
    const { w, h } = this
    const ground = (x: number, z: number) => this.project(x, 0, z)
    const { doubles: d, singles: s, service, baseline: b } = COURT
    const back = ground(0, -17.6).y,
      top = this.project(0, 1.9, -17.6).y
    c.fillStyle = gradient(c, 0, top, '#5ababf', '#104576')
    c.fillRect(0, 0, w, h)
    const v = this.venue
    if (v.stage) {
      const scenery = document.createElement('canvas')
      scenery.width = 1536
      scenery.height = 512
      drawSkyline(scenery.getContext('2d')!, v.stage, v.stage === 7 && v.night)
      c.drawImage(scenery, 0, 120, 1536, 330, 0, 0, w, top)
    } else if (this.stands.naturalWidth) {
      const tile = Math.ceil(top * 3.9)
      for (let x = Math.round((w - tile) / 2) - Math.ceil(w / tile) * tile; x < w; x += tile)
        c.drawImage(this.stands, x, top - tile * 0.4, tile, tile * 0.4 + 1)
    }
    c.fillStyle = v.wall
    c.fillRect(0, top, w, back - top + 1)
    c.fillStyle = '#c7eaff'
    c.fillRect(0, top, w, 2)
    const ad = back - top
    c.textAlign = 'center'
    c.font = 'italic 900 ' + ad * 0.52 + 'px "Barlow Condensed",sans-serif'
    for (let i = -3; i <= 3; i++) {
      const center = w / 2 + i * 9 * ad
      c.fillStyle = i % 2 ? white : v.accent
      c.fillText(i % 2 ? 'RALLY RUSH' : v.name, center, back - 0.3 * ad, 6 * ad)
      c.save()
      c.translate(center + 4 * ad, top)
      c.transform(1, 0, -0.52, 1, 0, 0)
      ;['#1dd2ba', '#2580fa', '#c5ed37', '#ff8257'].forEach((color, j) => {
        c.fillStyle = color
        c.fillRect(j * ad * 0.28, 0, ad * 0.21, ad)
      })
      c.restore()
    }
    c.fillStyle = gradient(c, back, h, v.edge, v.shadow)
    c.fillRect(0, back, w, h - back)
    const polygon = (...points: Point[]) => {
      c.beginPath()
      for (const p of points) c.lineTo(p.x, p.y)
      c.closePath()
      c.fill()
    }
    c.fillStyle = '#0837682c'
    polygon({ x: 0, y: back }, { x: w * 0.24, y: back }, { x: 0, y: h * 0.94 })
    polygon({ x: w, y: h * 0.63 }, { x: w, y: h }, { x: w * 0.79, y: h })
    c.fillStyle = gradient(c, ground(0, -b).y, ground(0, b).y, v.far, v.near)
    polygon(ground(-d, -b), ground(d, -b), ground(d, b), ground(-d, b))
    c.strokeStyle = white
    c.lineCap = 'square'
    for (const side of [-1, 1]) {
      c.lineWidth = Math.max(1, 0.075 * this.scale(side * b))
      line(c, ground(-d, side * b), ground(d, side * b))
      line(c, ground(0, side * b), ground(0, side * (b - 0.23)))
      c.lineWidth = Math.max(1, 0.075 * this.scale(side * service))
      line(c, ground(-s, side * service), ground(s, side * service))
      for (const edge of [s, d]) line(c, ground(side * edge, -b), ground(side * edge, b))
    }
    const u = this.scale(0)
    c.lineWidth = 0.07 * u
    line(c, ground(0, -service), ground(0, service))
    // White net tape follows the same curve as the actual collision height.
    const end = d + 0.63,
      left = ground(-end, 0),
      right = ground(end, 0)
    const tape = (x: number) => this.project(x, COURT.net + 0.15 * (x / d) ** 2, 0)
    const a = tape(-end),
      m = tape(0),
      e = tape(end)
    c.fillStyle = '#03244430'
    polygon(
      left,
      right,
      { x: right.x - 0.7 * u, y: right.y + 0.18 * u },
      { x: left.x - 0.7 * u, y: left.y + 0.18 * u },
    )
    c.beginPath()
    c.moveTo(a.x, a.y)
    c.quadraticCurveTo(m.x, 2 * m.y - a.y, e.x, e.y)
    c.lineTo(right.x, right.y)
    c.lineTo(left.x, left.y)
    c.closePath()
    c.fillStyle = '#0a265960'
    c.fill()
    c.save()
    c.clip()
    c.strokeStyle = '#061831a0'
    c.lineWidth = Math.max(0.6, 0.022 * u)
    const mesh = Math.max(3, u * 0.105)
    for (let x = a.x; x <= e.x; x += mesh) line(c, { x, y: a.y }, { x, y: left.y })
    for (let y = left.y; y >= a.y; y -= mesh) line(c, { x: a.x, y }, { x: e.x, y })
    c.restore()
    c.strokeStyle = white
    c.lineWidth = Math.max(1.5, 0.085 * u)
    c.beginPath()
    c.moveTo(a.x, a.y)
    c.quadraticCurveTo(m.x, 2 * m.y - a.y, e.x, e.y)
    c.stroke()
    line(c, m, ground(0, 0))
    for (const p of [left, right]) {
      c.fillStyle = navy
      c.fillRect(p.x - 0.1 * u, p.y - 1.2 * u, 0.2 * u, 1.2 * u)
      c.fillRect(p.x - 0.18 * u, p.y - 0.1 * u, 0.36 * u, 0.18 * u)
      c.fillStyle = white
      c.fillRect(p.x - 0.12 * u, p.y - 1.2 * u, 0.24 * u, 0.08 * u)
    }
  }

  private machine() {
    const c = this.c,
      p = this.project(0, 0, -11.8),
      scale = this.scale(-11.8)
    c.save()
    c.translate(p.x, p.y)
    c.scale(scale, scale)
    c.fillStyle = '#031d463d'
    oval(c, -0.1, 0.01, 0.87, 0.21)
    c.fill()
    c.fillStyle = navy
    c.fillRect(-0.51, -0.24, 1.02, 0.25)
    c.fillStyle = '#83c1e9'
    c.fillRect(-0.25, -1, 0.5, 0.76)
    c.fillStyle = white
    c.fillRect(-0.55, -1.55, 1.1, 0.86)
    c.fillStyle = '#215691'
    c.fillRect(-0.48, -1.45, 0.96, 0.68)
    c.fillStyle = navy
    oval(c, 0, -1.11, 0.27)
    c.fill()
    c.fillStyle = lime
    for (let i = -2; i <= 2; i++) {
      oval(c, i * 0.235, -1.84 + (i % 2) * 0.07, 0.131)
      c.fill()
    }
    c.fillStyle = navy
    c.fillRect(-0.71, -1.82, 1.42, 0.32)
    c.restore()
  }

  private athlete(game: Game, seat: number) {
    const c = this.c,
      p = game.players[seat],
      id = this.chars[seat]
    const s = this.scale(p.z),
      foot = this.project(p.x, 0, p.z)
    const side = seat < 2 ? 1 : -1
    const gait = runCycle(this.reduced ? { speed: 0, dx: 0 } : p)
    const jump = !this.reduced && p.style === 'cheer' ? Math.abs(Math.sin(game.time * 8)) * 0.25 : 0
    const hop = 0.34 + jump + gait.bob
    c.save()
    c.translate(foot.x, foot.y)
    c.scale(s, s)
    c.fillStyle = '#051c4b61'
    oval(c, -0.1, 0.02, 0.78, 0.21)
    c.fill()
    if (seat === game.receiver) {
      c.strokeStyle = colors[id]
      c.lineWidth = 0.08
      oval(c, 0, 0, 0.9, 0.36)
      c.stroke()
    }
    // Keep the portrait readable above a pair of short, articulated legs.
    for (const leg of [-1, 1]) {
      const shoe = gait.foot(leg)
      const x = -side * leg
      const ankle = {
        x: x * (0.27 - 0.11 * gait.run) - side * shoe.x,
        y: -0.09 - jump - 0.72 * shoe.lift - side * shoe.z * sin,
      }
      c.save()
      c.lineJoin = c.lineCap = 'round'
      c.beginPath()
      c.moveTo(x * 0.18, -0.44 - hop)
      c.lineTo(x * 0.21 - side * (0.48 * shoe.x + p.dx * shoe.lift), ankle.y - 0.25)
      c.lineTo(ankle.x, ankle.y)
      c.strokeStyle = navy
      c.lineWidth = 0.2
      c.stroke()
      c.strokeStyle = colors[id]
      c.lineWidth = 0.12
      c.stroke()
      c.translate(ankle.x, ankle.y)
      c.rotate(-side * p.dx * shoe.pitch)
      oval(c, 0, 0, 0.185, 0.093)
      c.fillStyle = white
      c.fill()
      c.lineWidth = 0.042
      c.strokeStyle = navy
      c.stroke()
      c.restore()
    }
    c.translate(0, -1 - hop)
    c.fillStyle = navy
    oval(c, 0, 0, 0.84)
    c.fill()
    c.lineWidth = 0.078
    c.strokeStyle = colors[id]
    oval(c, 0, 0, 0.762)
    c.stroke()
    const face = this.faces.get(id)
    if (face?.naturalWidth) {
      c.save()
      oval(c, 0, 0, 0.695)
      c.clip()
      c.drawImage(face, -0.79, -0.74, 1.58, 1.58)
      c.restore()
    } else if (id < 4 && this.roster.naturalWidth) {
      const [x, y, size] = portraits[id]
      c.save()
      oval(c, 0, 0, 0.695)
      c.clip()
      c.drawImage(this.roster, x - size / 2, Math.max(0, y - size / 2), size, size, -0.7, -0.7, 1.4, 1.4)
      c.restore()
    } else {
      c.fillStyle = white
      c.textAlign = 'center'
      c.font = 'bold .8px sans-serif'
      c.fillText(names[id][0], 0, 0.28)
    }
    // Use the 3D swing path, moving the idle racket clear of the portrait.
    const head = strings(p)
    const rest = p.swing < 0 ? 1 - p.prep : 0
    head.x -= 0.64 * rest
    const projectHead = (h: typeof head) => {
      const screen = this.project(
        p.x - (side * h.x * (game.leftHanded(seat) ? -1 : 1)) / COURT.scaleX,
        h.y,
        p.z - side * h.z,
      )
      return { x: (screen.x - foot.x) / s, y: (screen.y - foot.y) / s + 1 + hop }
    }
    const frame = this.reduced ? undefined : strokeTrail(p)
    if (frame && frame.path.length > 1) {
      const path = frame.path.map(projectHead)
      c.save()
      c.lineCap = 'round'
      c.strokeStyle = colors[id]
      for (let i = path.length - 1; i > 0; i--) {
        const strength = 1 - i / path.length
        c.globalAlpha = 0.8 * strength
        c.lineWidth = (0.12 + 0.14 * frame.power) * strength
        line(c, path[i], path[i - 1])
      }
      c.restore()
    }
    const { x, y } = projectHead(head)
    c.rotate(Math.atan2(y, x))
    c.translate(Math.hypot(x, y), 0)
    c.lineCap = 'round'
    c.strokeStyle = navy
    c.lineWidth = 0.12
    line(c, { x: -0.61, y: 0 }, { x: -0.23, y: 0 })
    c.lineWidth = 0.067
    c.strokeStyle = white
    line(c, { x: -0.61, y: 0 }, { x: -0.23, y: 0 })
    oval(c, 0, 0, 0.345, 0.245)
    c.fillStyle = '#c9efff8c'
    c.fill()
    c.strokeStyle = navy
    c.lineWidth = 0.096
    c.stroke()
    c.strokeStyle =
      seat === 0 && this.gear?.racket ? (this.gear.racket === 'gold' ? '#ffcd38' : '#7cefff') : colors[id]
    c.lineWidth = 0.055
    c.stroke()
    c.clip()
    c.strokeStyle = '#ffffffcc'
    c.lineWidth = 0.017
    for (let i = -3; i <= 3; i++) {
      line(c, { x: i * 0.09, y: -0.25 }, { x: i * 0.09, y: 0.25 })
      line(c, { x: -0.35, y: i * 0.09 }, { x: 0.35, y: i * 0.09 })
    }
    c.restore()
  }

  impact(event: GameEvent, game: Game) {
    if (this.reduced) return
    this.flash = { ...this.project(event.x, event.y, event.z), time: game.time, size: this.scale(event.z) }
    this.path = [this.flash]
  }

  draw(game: Game) {
    this.resize()
    if (!this.w || !this.h) return
    const c = this.c,
      { ball, time, bounce } = game
    c.drawImage(this.floor, 0, 0, this.w, this.h)
    if (game.mode === 'practice') this.machine()
    if (bounce) {
      const p = this.project(bounce.x, 0, bounce.z),
        r = this.scale(bounce.z) * 0.41
      c.lineWidth = Math.max(1.3, 0.16 * r)
      c.strokeStyle = lime
      oval(c, p.x, p.y, r, r * 0.39)
      c.stroke()
    }
    if (ball.visible) {
      const p = this.project(ball.x, 0, ball.z),
        r = this.scale(ball.z) * 0.21
      c.fillStyle = '#04184e9c'
      oval(c, p.x, p.y, r, r * 0.46)
      c.fill()
    }
    for (const seat of game.seats) this.athlete(game, seat)
    if (ball.visible) {
      const p = this.project(ball.x, ball.y, ball.z),
        r = Math.max(4.4, this.scale(ball.z, ball.y) * 0.194)
      if (!this.reduced) {
        while (this.path.length && this.path[0].time < time - 0.14) this.path.shift()
        if (!this.path.length || time > this.path[this.path.length - 1].time + 0.009)
          this.path.push({ ...p, time })
        c.strokeStyle =
          this.gear?.trail === 'aqua' ? '#31f6ff' : this.gear?.trail === 'solar' ? '#ff9e38' : lime
        c.lineCap = 'round'
        for (let i = 1; i < this.path.length; i++) {
          const k = i / this.path.length
          c.globalAlpha = 0.55 * k
          c.lineWidth = r * k * 1.65
          line(c, this.path[i - 1], this.path[i])
        }
        c.globalAlpha = 1
      }
      oval(c, p.x, p.y, r)
      c.fillStyle = gradient(c, p.y - r, p.y + r, '#ffffbc', lime)
      c.fill()
      c.lineWidth = 1.1
      c.strokeStyle = '#385622'
      c.stroke()
      c.beginPath()
      c.moveTo(p.x - 0.8 * r, p.y - 0.48 * r)
      c.quadraticCurveTo(p.x + 0.14 * r, p.y - 0.47 * r, p.x + 0.3 * r, p.y + 0.86 * r)
      c.lineWidth = r * 0.17
      c.strokeStyle = white
      c.stroke()
    } else this.path.length = 0
    if (this.flash) {
      const f = this.flash,
        t = (time - f.time) / 0.24
      if (t < 0 || t >= 1) {
        this.flash = undefined
        return
      }
      c.save()
      c.translate(f.x, f.y)
      c.scale(f.size, f.size)
      c.globalAlpha = 1 - t
      c.lineWidth = 0.057
      c.strokeStyle = white
      oval(c, 0, 0, 0.25 + 0.77 * t)
      c.stroke()
      for (let i = 0; i < 18; i++) {
        c.rotate(2.4)
        c.fillStyle = i % 3 ? lime : white
        c.fillRect(0.27 + t * (0.6 + 0.23 * (i % 5)), 0, 0.18, 0.052)
      }
      c.restore()
    }
  }
}

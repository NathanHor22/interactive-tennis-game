import { Game, type Difficulty, type GameEvent } from './game'
import type { Room, RacketPose } from '../server/protocol'
import { Rollback } from './rollback'
import { sound } from './sound'
import { $, colors, names, portrait, seatName, toast } from './ui'
import type { Link } from './link'
import type { Court } from './court'
import type { FlatCourt } from './fallback'
import { chapter, storyLineup, type TourMatch } from './tour'
import { recordResult } from './story'

type Field = Court | FlatCourt
let field: Promise<Field> | undefined
export function preload() {
  return (field ??= (async () => {
    const canvas = document.createElement('canvas')
    try {
      const { Court } = await import('./court')
      const engine = new Court(canvas)
      await engine.load()
      return engine
    } catch (error) {
      console.warn('Loading the 2D court', error)
      toast('Using the 2D court on this display.')
      const { FlatCourt } = await import('./fallback')
      return new FlatCourt(document.createElement('canvas'))
    }
  })())
}

export function lineup(room: Room) {
  const used = new Set(room.players.map((p) => p.character))
  const free = [0, 1, 2, 3].filter((c) => !used.has(c))
  return [0, 1, 2, 3].map((s) => room.players.find((p) => p.seat === s)?.character ?? free.shift()!)
}

export class Match {
  readonly game: Game
  readonly chars: number[]
  readonly me: number | undefined
  private frame = 0
  private readonly timeline: Rollback
  private lastCue = ''
  private pending = new Set<number>()
  private tip = ''
  private tipEnd = -1
  private guide = ''
  private frozen = false
  private ended = false
  private ready = false
  private overlay: HTMLElement
  private tags: HTMLElement[] = []
  private scores: HTMLElement
  private caption: HTMLElement
  private result: HTMLElement
  private lastScore = ''
  private idleAfter = Infinity
  private cutaway?: HTMLElement
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  constructor(
    private room: Room,
    private link: Link,
    private view: Field,
    element: HTMLElement,
    difficulty: Difficulty,
    private onEnd: () => void,
    private poses: ReadonlyMap<number, RacketPose>,
    readonly story?: TourMatch,
  ) {
    this.chars = story ? storyLineup(lineup(room), story) : lineup(room)
    this.me = room.players.find((p) => p.local)?.seat
    const humans = (this.pending = new Set(
      room.players.filter((p) => p.connected && p.ready).map((p) => p.seat),
    ))
    const g = (this.game = new Game({
      mode: room.mode === 'story' ? 'singles' : room.mode,
      story: story?.level,
      legend: story?.legend,
      hero: story?.gear.champion,
      humans,
      difficulty,
      seed: Math.floor(Math.random() * 2 ** 31),
    }))
    this.timeline = new Rollback(g, performance.now())
    this.view.bind(g, this.chars, story?.gear)
    this.view.canvas.setAttribute('aria-label', 'Tennis court')
    this.view.canvas.id = 'playfield'
    element.prepend(this.view.canvas)
    this.overlay = $('.hud', element)
    this.overlay.innerHTML = `<div class="scores"></div>
    <div class="readout"><span></span></div><div class="player-labels"></div>
    <div class="court-call" hidden></div>`
    this.scores = $('.scores')
    this.result = $('.readout span')
    this.caption = $('.court-call')
    for (const seat of g.seats) {
      const tag = document.createElement('span')
      tag.className = 'locator'
      tag.style.setProperty('--accent', colors[this.chars[seat]])
      $('.player-labels').append(tag)
      this.tags[seat] = tag
    }
    this.refreshScores()
    this.view.draw(g)
    this.hud()
    this.ready = true
    if (story && !this.reduced) this.present('intro')
    else this.resume()
  }
  // No gameplay clock runs during an introduction or replay. Leaving one
  // starts a fresh input epoch so a skipped scene cannot serve the ball.
  private present(kind: 'intro' | 'replay' | 'cup', clip: Game[] = []) {
    const stage = this.story!
    const d = chapter(stage.level, stage.legend)
    const layer = (this.cutaway = document.createElement('div'))
    layer.className = 'cutaway ' + kind
    this.overlay.after(layer)
    this.overlay.parentElement!.classList.add('cinematic')
    const intro = kind === 'intro',
      replay = kind === 'replay'
    const duration = intro
      ? 4450
      : replay
        ? ((clip[clip.length - 1].time - clip[0].time) * 1000) / 0.65
        : 3900
    const text = intro
      ? `<h4>Stage ${stage.level} · ${d.venue}</h4><h2>${d.title}</h2><p><strong>${names[d.rival]}</strong> “${d.line}”</p>`
      : replay
        ? 'Match point · Replay'
        : `<h4>Centre Court</h4><h2>${this.title(0)} wins the cup!</h2>`
    layer.innerHTML = `<div class="broadcast">${text}</div><button data-cmd="skip">Skip</button>`
    const start = performance.now()
    const play = (now: number) => {
      if (layer !== this.cutaway) return
      const t = Math.max(0, Math.min(1, (now - start) / duration))
      const sample = replay ? clip[Math.round(t * (clip.length - 1))] : this.game
      this.view.draw(sample, { kind, progress: t })
      if (t < 1) this.frame = requestAnimationFrame(play)
      else if (replay && stage.level === 7 && this.game.winner === 0) {
        this.clearCut()
        sound.applause(true)
        this.present('cup')
      } else this.skip()
    }
    play(start)
  }
  private clearCut() {
    if (!this.cutaway) return
    cancelAnimationFrame(this.frame)
    this.cutaway.remove()
    this.cutaway = undefined
    this.overlay.parentElement?.classList.remove('cinematic')
  }
  skip() {
    if (!this.cutaway) return false
    this.clearCut()
    if (this.ended) this.onEnd()
    else this.resume()
    return true
  }
  private title(team: number) {
    return this.game.seats
      .filter((s) => s >> 1 === team)
      .map((s) => names[this.chars[s]])
      .join(' & ')
  }
  private refreshScores() {
    const g = this.game
    const score = this.timeline.score
    const sets = this.timeline.sets
    const scoreKey = [...score, ...sets, g.streak, g.best, g.returns, g.server, g.attempts, ...g.humans].join(
      ',',
    )
    if (scoreKey === this.lastScore) return
    this.lastScore = scoreKey
    for (const s of g.seats) {
      this.tags[s].textContent = g.humans.has(s) ? seatName(s) : 'CPU'
    }
    if (g.mode === 'practice') {
      this.scores.innerHTML = `<div class="drill">${portrait(this.chars[0])}<strong>Practice</strong>${[
        ['Streak', g.streak],
        ['Best', g.best],
        ['Returns', g.returns],
      ]
        .map(([l, n]) => `<span>${l} <b>${n}</b></span>`)
        .join('')}</div>`
    } else {
      this.scores.innerHTML =
        (g.story
          ? `<div class="set-strip">Stage ${g.story} · ${chapter(g.story, g.legend).place} · ${g.story === 7 ? 'Sets ' + sets.join('–') : 'First to ' + g.target}</div>`
          : '') +
        [0, 1]
          .map(
            (team) =>
              `<div class="score" style="--team:${team ? '#ffad65' : '#70e4ff'}"><div>${g.seats
                .filter((s) => s >> 1 === team)
                .map((s) => portrait(this.chars[s]))
                .join(
                  '',
                )}</div><strong>${this.title(team)}</strong>${g.server >> 1 === team ? '<img src="/ball.svg" alt="Serving"/>' : ''}<b>${score[team]}</b></div>`,
          )
          .join('')
    }
  }
  players(room: Room) {
    this.room = room
    this.pending = new Set(room.players.filter((p) => p.connected && p.ready).map((p) => p.seat))
    this.lastCue = ''
    this.syncPlayers()
  }
  private syncPlayers() {
    const g = this.game
    if (g.phase === 'flight' || g.phase === 'over') return
    if (g.humans.size === this.pending.size && [...this.pending].every((s) => g.humans.has(s))) return
    g.humans = this.pending
    this.syncPoses()
    this.timeline.reset(performance.now())
  }
  private syncPoses() {
    // Rebase without producing a strike after pausing, reconnecting or loading.
    for (const seat of this.game.seats) {
      const last = this.game.humans.has(seat) && this.poses.get(seat)
      const pose = last ? { ...last, power: 0 } : null
      this.game.track(seat, pose)
    }
  }
  private cue(seat: number, text: string, vibrate?: number) {
    this.link.send({ type: 'cue', seat, text, vibrate })
  }
  private feedback(text: string, duration: number) {
    this.tip = text
    this.tipEnd = this.game.time + duration
    this.result.textContent = text
    this.result.classList.remove('pop')
    void this.result.offsetWidth
    this.result.classList.add('pop')
  }
  private event(e: GameEvent) {
    const g = this.game,
      practice = g.mode === 'practice'
    sound.event(e)
    if (e.type === 'hit') {
      this.view.impact(e, g)
      if (g.humans.has(e.seat)) {
        const shot = e.text === 'Serve' ? 'Serve' : 'Return'
        this.feedback(shot + '!', 0.52)
        this.cue(e.seat, shot, Math.round(20 + 22 * e.power))
      }
    } else if (e.type === 'fault') this.feedback('Fault · Second serve', 0.84)
    else if (e.type === 'miss' && g.humans.has(e.seat)) {
      this.feedback(e.text, 0.82)
      this.cue(e.seat, e.text)
    } else if (e.type === 'point') {
      if (this.story) sound.applause(this.story.level >= 5)
      if (!practice) this.feedback(this.title(e.team) + ' · ' + e.text, 1.22)
    } else if (e.type === 'over') {
      if (this.story) recordResult(g)
      this.cue(-1, 'Match over')
      this.idleAfter = g.time + 0.5
    }
  }
  private hud() {
    const g = this.game
    this.refreshScores()
    const s = g.receiver,
      interactive = g.humans.has(s)
    // A corrected shot can switch the receiving partner within the same turn.
    const cue = g.turn + '/' + s
    if (this.lastCue !== cue) {
      this.lastCue = cue
      if (interactive) this.cue(s, g.phase === 'toss' ? 'Your serve' : 'Your ball')
      for (const p of this.room.players) {
        if (p.seat !== s && !p.local) this.cue(p.seat, 'Watch the court')
      }
    }
    for (const slot of g.seats) {
      const p = g.players[slot]
      const shift = slot === s && g.phase === 'toss' ? (slot < 2 ? -0.7 : 0.7) : 0
      const tag = this.tags[slot],
        pos = this.view.project(p.x + shift, 2.26, p.z)
      tag.classList.toggle('taking', slot === s)
      tag.hidden = !!g.story && slot === 2
      tag.style.transform =
        'translate(-50%,-100%) translate(' + Math.round(pos.x) + 'px,' + Math.round(pos.y) + 'px)'
    }
    this.result.hidden = this.tipEnd < g.time || !this.tip
    let next = ''
    if (interactive && g.awaitingServe) {
      next = (g.humans.size > 1 ? seatName(s) + ' · ' : '') + 'Swing to serve'
    } else if (g.phase === 'ready')
      next = g.mode === 'practice' ? 'Get ready' : this.title(g.server >> 1) + ' to serve'
    else if (!this.pending.size) next = 'CPU playing'
    if (next !== this.guide) {
      this.guide = next
      this.caption.textContent = next
    }
    this.caption.hidden = !next
  }
  swing(seat: number, power = 0.8, time?: number) {
    if (this.frozen || this.ended || !this.ready || this.cutaway) return
    const now = performance.now()
    // Remote timestamps are in relay time. Only compare them to the synchronized
    // clock, then convert the age once to the display's monotonic time domain.
    const age = time === undefined ? 0 : this.link.now() - time
    this.timeline.swing(seat, power, now - age, now)
  }
  pose(seat: number, pose: RacketPose | null, time: number) {
    if (this.frozen || this.ended || !this.ready || this.cutaway) return
    const now = performance.now()
    const at = now - (this.link.now() - time)
    this.timeline.pose(seat, pose, at, now)
  }
  replayPoint() {
    this.game.replayPoint()
    this.timeline.reset(performance.now())
    this.tipEnd = -1
  }
  private tick = () => {
    if (this.frozen || this.ended) return
    const g = this.game
    for (const e of this.timeline.advance(performance.now())) this.event(e)
    this.syncPlayers()
    this.view.draw(g)
    this.hud()
    if (g.phase === 'over' && g.time >= this.idleAfter) {
      this.ended = true
      const clip = this.timeline.replayFrames()
      if (this.story && !this.reduced && clip.length > 2) this.present('replay', clip)
      else if (g.story === 7 && g.winner === 0 && !this.reduced) this.present('cup')
      else this.onEnd()
      return
    }
    this.frame = requestAnimationFrame(this.tick)
  }
  pause() {
    this.clearCut()
    this.frozen = true
    cancelAnimationFrame(this.frame)
    this.cue(-1, this.game.phase === 'over' ? 'Match over' : 'Paused')
  }
  resume() {
    this.frozen = false
    this.lastCue = ''
    this.syncPoses()
    this.timeline.reset(performance.now())
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
  }
  restart() {
    this.ended = false
    this.game.humans = this.pending
    this.game.reset()
    this.idleAfter = Infinity
    this.tipEnd = -1
    this.view.bind(this.game, this.chars, this.story?.gear)
    this.resume()
    this.view.draw(this.game)
    this.hud()
  }
  get winningTeam() {
    return this.title(this.game.winner)
  }
  get confirmedEnd() {
    return Number.isFinite(this.idleAfter)
  }
  get paused() {
    return this.frozen
  }
  destroy() {
    this.pause()
    this.view.canvas.remove()
  }
}

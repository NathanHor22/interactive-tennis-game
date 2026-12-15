import type { GameEvent } from './game'

class Sound {
  private ctx?: AudioContext
  private source?: AudioBuffer
  enabled = true
  unlock() {
    if (!window.AudioContext || !this.enabled) return
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      const sr = this.ctx.sampleRate
      const noise = (this.source = this.ctx.createBuffer(1, sr, sr))
      const data = noise.getChannelData(0)
      for (let j = 0; j < sr; j++) data[j] = Math.random() * 2 - 1
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  private note(start: number, end: number, length: number, volume: number, lag = 0, noise = false) {
    const c = this.ctx
    if (!c || !this.enabled) return
    const gain = c.createGain(),
      t = c.currentTime + lag
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.005)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
    gain.connect(c.destination)
    if (noise) {
      const source = c.createBufferSource()
      source.buffer = this.source!
      const filter = c.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(start, t)
      filter.frequency.exponentialRampToValueAtTime(end, t + length)
      source.connect(filter).connect(gain)
      source.start(t, Math.random() * 0.14, length)
    } else {
      const source = c.createOscillator()
      source.frequency.setValueAtTime(start, t)
      source.frequency.exponentialRampToValueAtTime(end, t + length)
      source.connect(gain)
      source.start(t)
      source.stop(t + length)
    }
  }
  click() {
    this.note(530, 740, 0.085, 0.067)
  }
  applause(big: boolean) {
    if (!this.enabled || !this.ctx) return
    const length = big ? 1.24 : 0.7
    this.note(720, 560, length, 0.11, 0, true)
    this.note(1200, 850, length, 0.09, 0.09, true)
    for (let i = 0; i < (big ? 38 : 18); i++) {
      const delay = length * Math.random()
      this.note(950 + Math.random() * 1800, 650, 0.1, 0.088 * (1 - delay / length), delay, true)
    }
  }
  start() {
    ;[440, 554, 659].forEach((n, i) => this.note(n, n, 0.19, 0.12, 0.065 * i))
  }
  swish(power = 0.7) {
    // A brief, bright attack stays distinct on fast alternating strokes.
    this.note(1550, 3800 + power * 1300, 0.085 + power * 0.05, 0.24 + power * 0.13, 0, true)
  }
  event(e: GameEvent) {
    switch (e.type) {
      case 'swing':
        this.swish(e.power)
        break
      case 'hit': {
        this.note(410 - 120 * e.power, 76, 0.16, 0.29 + 0.14 * e.power)
        this.note(4800, 1070, 0.09, 0.52 + 0.22 * e.power, 0, true)
        this.note(765, 423, 0.074, 0.13)
        if (e.power > 0.75) this.note(1200, 960, 0.17, 0.07, 0.017)
        break
      }
      case 'feed':
        this.note(244, 100, 0.22, 0.1)
        break
      case 'bounce':
        this.note(375, 93, 0.12, 0.18)
        this.note(890, 210, 0.08, 0.28, 0, true)
        break
      case 'net':
        this.note(650, 100, 0.29, 0.4, 0, true)
        break
      case 'point':
        if (e.text !== 'Return' && e.text !== 'Missed') this.note(2400, 840, 0.76, 0.12, 0, true)
        break
      case 'over':
        ;[392, 494, 587, 784].forEach((n, i) => this.note(n, n, 0.49, 0.14, i * 0.13))
        break
    }
  }
}
export const sound = new Sound()

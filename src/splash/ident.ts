/** Tiny WebAudio synth: no audio files. Call unlockAudio() from a user gesture first. */
let ctx: AudioContext | null = null

export function unlockAudio(): void {
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume()
}
function tone(freq: number, dur: number, type: OscillatorType, vol = 0.2, slideTo?: number, delay = 0) {
  // Notes queued on a blocked context would all burst out when it unlocks.
  if (ctx?.state !== 'running') return
  const t = ctx.currentTime + delay
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + dur)
}

function noise(dur: number, vol = 0.3, cutoff = 1800, delay = 0) {
  // Notes queued on a blocked context would all burst out when it unlocks.
  if (ctx?.state !== 'running') return
  const len = Math.floor(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2
  const src = ctx.createBufferSource()
  const f = ctx.createBiquadFilter()
  const g = ctx.createGain()
  src.buffer = buf
  f.type = 'lowpass'
  f.frequency.value = cutoff
  g.gain.value = vol
  src.connect(f).connect(g).connect(ctx.destination)
  src.start(ctx.currentTime + delay)
}

/** Synapze ident, timed to src/splash/splash.css. Silent if the browser blocks autoplay. */
export async function ident() {
  try {
    ctx ??= new AudioContext()
  } catch {
    return
  }
  // Let every scheduled note finish, including on an early skip.
  setTimeout(() => {
    void ctx?.close()
  }, 3900)
  // A blocked context never advances; queueing notes on it would play them late.
  await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 80))])
  if (ctx.state !== 'running') return
  ;[262, 330, 392].forEach((f, i) => tone(f, 0.22, 'sine', 0.25, f * 1.5, 0.27 + i * 0.25))
  tone(110, 0.9, 'sine', 0.5, 40, 1.32)
  noise(0.35, 0.3, 900, 1.32)
  ;[262, 392, 523, 659].forEach((f) => tone(f, 2, 'triangle', 0.09, undefined, 1.34))
  ;[1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone(f, 0.6, 'sine', 0.08, undefined, 2.25 + i * 0.08))
}

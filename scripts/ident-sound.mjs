// Rebuild the Synapze startup cue with Node and FFmpeg 4+. Set FFMPEG to the
// encoder path if a legacy build comes first in PATH. No samples are needed.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const rate = 48000
const n = Math.round(3.5 * rate)
const mix = [new Float64Array(n), new Float64Array(n)]
const tau = Math.PI * 2
const pitch = (semitones) => 440 * 2 ** ((semitones - 69) / 12)
let seed = 74317
function noise() {
  seed = Math.imul(seed, 1664525) + 1013904223
  return (seed >>> 0) / 0x80000000 - 1
}

function voice(start, duration, pan, sample) {
  const offset = Math.round(start * rate)
  const end = Math.min(n - offset, Math.round(duration * rate))
  const angle = ((pan + 1) * Math.PI) / 4
  const left = Math.cos(angle)
  const right = Math.sin(angle)
  for (let i = 0; i < end; i++) {
    const a = sample(i / rate, i / end) * Math.min(1, (end - i) / 480)
    mix[0][offset + i] += a * left
    mix[1][offset + i] += a * right
  }
}

// A low, airy intake for the spinning ball and a lighter pass for the shine.
function air(start, duration, cutoff, level) {
  for (const pan of [-0.75, 0.75]) {
    let low = 0,
      mid = 0,
      high = 0
    voice(start, duration, pan, (t, u) => {
      const k = 1 - Math.exp((-tau * cutoff * (0.33 + u * 0.9)) / rate)
      high += k * (noise() - high)
      mid += k * (high - mid)
      low += k * 0.32 * (mid - low)
      return level * (mid - low) * Math.sin(Math.PI * u) ** 2
    })
  }
}
air(0, 0.59, 1850, 0.24)
air(0.46, 0.49, 3050, 0.071)
air(1.32, 0.71, 5000, 0.059)

// A descending cavity resonance, two faster shell modes and a felt tap.
function bounce(start, tuning, level, pan) {
  let felt = 0
  voice(start, 0.41, pan, (t) => {
    const cycle = tuning * (t + 0.014 * (1 - Math.exp(-t / 0.016)))
    const mode = (frequency, life) => Math.sin(tau * frequency * cycle) * Math.exp(-t / life)
    felt += 0.38 * (noise() - felt)
    return (
      level *
      (1 - Math.exp(-t / 0.001)) *
      (0.49 * mode(118, 0.051) +
        0.24 * mode(377, 0.025) +
        0.11 * mode(779, 0.014) +
        0.42 * felt * Math.exp(-t / 0.009))
    )
  })
}
bounce(0.46, 1, 0.84, -0.28)
bounce(0.92, 1.38, 0.52, -0.19)

// A gently widening D-flat major ninth. Keep the bass mono for small devices.
for (const [note, start, level, pan] of [
  [37, 0.42, 0.16, 0],
  [49, 0.42, 0.075, 0],
  [56, 0.04, 0.063, -0.33],
  [65, 0.89, 0.044, 0.36],
  [68, 0.26, 0.031, 0.52],
  [75, 1.06, 0.022, -0.54],
]) {
  const bass = note < 50
  voice(start, 3.29 - start, pan, (t, u) => {
    const a = tau * pitch(note) * t
    const envelope = (1 - Math.exp(-t / (bass ? 0.033 : 0.25))) * Math.cos(Math.PI * 0.5 * u) ** 1.8
    const tone = bass ? Math.sin(a) : 0.5 * (Math.sin(a * 1.001) + Math.sin(a * 0.999))
    return level * envelope * (tone + 0.22 * Math.sin(2 * a))
  })
}

// The first two notes answer the impacts. The last four travel with the glint.
for (const [start, note, gain, pan] of [
  [0.472, 68, 0.082, -0.28],
  [0.928, 73, 0.091, -0.19],
  [1.433, 77, 0.1, -0.44],
  [1.613, 87, 0.053, -0.08],
  [1.733, 80, 0.08, 0.18],
  [1.911, 85, 0.087, 0.42],
]) {
  voice(start, 1.65, pan, (t) => {
    const a = tau * pitch(note) * t
    const body = Math.sin(a + 0.16 * Math.sin(a * 2.007) * Math.exp(-18 * t))
    const sheen = 0.31 * Math.sin(a * 2.003) + 0.094 * Math.sin(a * 3.025) + 0.054 * Math.sin(a * 4.16)
    return gain * (1 - Math.exp(-t / 0.005)) * (body * Math.exp(-3.2 * t) + sheen * Math.exp(-9 * t))
  })
}

// Separate, damped room reflections in each ear. The last 200 ms stay silent.
const pcm = new Float32Array(n * 2)
for (let ear = 0; ear < 2; ear++) {
  const room = new Float64Array(n)
  for (const delay of [1471, 1867, 2477, 2903, 3209, 3793]) {
    const line = new Float64Array(delay + ear * 199)
    let filtered = 0
    for (let i = 0; i < n; i++) {
      const p = i % line.length
      filtered += 0.34 * (line[p] - filtered)
      room[i] += filtered
      line[p] = 0.63 * filtered + 0.56 * mix[ear][i] + 0.44 * mix[1 - ear][i]
    }
  }
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, Math.max(0, (3.3 - i / rate) / 0.52))
    pcm[2 * i + ear] = Math.tanh(1.25 * (mix[ear][i] + 0.094 * room[i])) * fade * fade
  }
}
const out = new URL('../art/', import.meta.url)
mkdirSync(out, { recursive: true })
const result = spawnSync(
  process.env.FFMPEG || 'ffmpeg',
  [
    '-loglevel',
    'error',
    '-f',
    'f32le',
    '-ar',
    String(rate),
    '-ac',
    '2',
    '-i',
    'pipe:0',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-movflags',
    '+faststart',
    '-y',
    fileURLToPath(new URL('ident.m4a', out)),
  ],
  { input: Buffer.from(pcm.buffer) },
)
if (result.error) throw result.error
if (result.status !== 0) throw new Error(result.stderr.toString())

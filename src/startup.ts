import './startup.css'
import './splash/splash.css'
import { ident, unlockAudio } from './splash/ident'

// Same layout and timeline as Junk Toss's Splash, mounted without React.
const HOLD_MS = 3900
const EXIT_MS = 750

/** [left edge, width] in logo pixels (2180 wide), then pop time in seconds. */
const LETTERS = [
  [0, 246, 0.35],
  [290, 286, 0.6],
  [618, 286, 0.85],
  [947, 320, 1.4],
  [1310, 286, 1.48],
  [1640, 250, 1.56],
  [1934, 246, 1.64],
]

function logo() {
  const letters = LETTERS.map(
    ([x, w, at]) =>
      `<span class="sp-letter" style="left:${(x / 2180) * 100}%;width:${(w / 2180) * 100}%;background-position-x:${(x / (2180 - w)) * 100}%;background-size:${(2180 / w) * 100}% 100%;animation-delay:${at}s"></span>`,
  ).join('')
  return `<div class="sp-logo">${letters}<i class="sp-dot sp-dot-top"></i><i class="sp-dot sp-dot-low"></i><span class="sp-gloss"></span><span class="sp-ball"><i></i></span></div>`
}

export function startIntro(host: Promise<unknown>) {
  const app = document.querySelector<HTMLElement>('#app')!
  const splash = document.createElement('div')
  splash.className = 'splash is-wait'
  splash.setAttribute('role', 'img')
  splash.setAttribute('aria-label', 'A Synapze production')
  const mark = logo()
  splash.innerHTML = `<div class="sp-glow"></div><div class="sp-rig"><span class="sp-a">A</span>${mark}<div class="sp-mirror">${mark}</div><span class="sp-ring"></span><span class="sp-glint"></span><span class="sp-production">Production</span></div>`
  app.inert = true
  document.body.append(splash)

  let timer: number
  const input = new AbortController()
  const { signal } = input

  // Hold the ident until the title behind the iris has mounted.
  async function leave() {
    await host
    if (signal.aborted) return
    input.abort()
    clearTimeout(timer)
    splash.className = 'splash is-out'
    app.inert = false
    window.setTimeout(() => splash.remove(), EXIT_MS)
  }

  function skip() {
    unlockAudio()
    void leave()
  }

  splash.addEventListener('pointerdown', skip, { signal })
  // Touch browsers can synthesize a click on the newly revealed menu.
  // Keep this handler through the iris even after pointerdown skipped it.
  splash.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false })
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) skip()
    },
    { capture: true, signal },
  )

  const img = new Image()
  img.src = '/synapze.webp'
  void img
    .decode()
    .catch(() => {})
    .then(() => {
      if (signal.aborted) return
      splash.className = 'splash is-play'
      void ident()
      timer = window.setTimeout(leave, HOLD_MS)
    })
}

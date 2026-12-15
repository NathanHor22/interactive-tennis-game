import './startup.css'

// Run only at display boot. The host can connect and prepare the QR code
// behind the film without receiving the input that skips it.
export function startIntro() {
  const app = document.querySelector<HTMLElement>('#app')!
  const screen = document.createElement('button')
  screen.id = 'startup'
  screen.type = 'button'
  screen.setAttribute('aria-label', 'Skip intro — A Synapze production')
  screen.innerHTML =
    '<span class="skip">Skip <svg width="15" height="14" viewBox="0 0 15 14" fill="currentColor" aria-hidden="true"><path d="M1 1l9 6-9 6zm11 0h2v12h-2z"/></svg></span>'
  app.inert = true
  document.body.append(screen)

  const events = new AbortController()
  const { signal } = events
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  let movie: HTMLVideoElement | undefined
  let timer: number

  function stopMovie() {
    if (!movie) return
    movie.pause()
    movie.removeAttribute('src')
    movie.load()
    movie.remove()
    movie = undefined
  }

  function finish(skip = false) {
    if (signal.aborted) return
    events.abort()
    clearTimeout(timer)
    stopMovie()
    app.inert = false
    if (skip || reduce) screen.remove()
    else {
      screen.inert = true
      screen.classList.add('leaving')
      window.setTimeout(() => screen.remove(), 260)
    }
  }

  screen.addEventListener(
    'click',
    (e) => {
      e.stopPropagation()
      finish(true)
    },
    { signal },
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key))
        return
      e.preventDefault()
      e.stopPropagation()
      finish(true)
    },
    { capture: true, signal },
  )

  function still() {
    if (signal.aborted || screen.querySelector('.still')) return
    clearTimeout(timer)
    stopMovie()
    screen.insertAdjacentHTML(
      'afterbegin',
      '<span class="still">A<img src="/brand/synapze-logo.png" alt="Synapze">Production</span>',
    )
    timer = window.setTimeout(() => finish(), 750)
  }

  if (reduce) return still()
  const video = document.createElement('video')
  movie = video
  video.playsInline = true
  video.disablePictureInPicture = true
  video.setAttribute('aria-hidden', 'true')
  video.addEventListener('ended', () => finish(), { signal })
  video.addEventListener('error', still, { signal })
  // A stalled download or decoder must never leave the court inaccessible.
  timer = window.setTimeout(still, 1600)
  video.addEventListener(
    'playing',
    () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => finish(), 4400)
    },
    { once: true, signal },
  )
  screen.prepend(video)
  video.src = video.canPlayType('video/mp4; codecs="avc1.64002a, mp4a.40.2"')
    ? '/brand/synapze.mp4'
    : '/brand/synapze.webm'
  void video.play().catch((error) => {
    if (!movie) return
    if (error.name !== 'NotAllowedError') return still()
    video.muted = true
    void video.play().catch(still)
  })
}

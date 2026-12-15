import {
  $,
  app,
  brand,
  icon,
  toast,
  picker,
  action,
  names,
  colors,
  seatName,
  label,
  portrait,
  modal,
  show,
  closeButton,
} from './ui'
import { Link } from './link'
import { PoseStream, neutral } from './motion'
import { newPath, pullingBack } from './recovery'
import { DirectPeer } from './direct'
import { SEATS, type RacketPose } from '../server/protocol'

const code = new URLSearchParams(location.search).get('code')?.trim().toUpperCase() || ''
const link = new Link(code)
// Inputs also travel directly to the display when a peer channel is open.
const direct = new DirectPeer((msg) => link.send(msg))
link.mirror = (msg) => direct.send(msg, link.seat)
const motionKey = 'rr-motion-' + code
let stream = new PoseStream()
let path = newPath()
let trackingTimer = 0
let wakeAt = Infinity
let method: 'choose' | 'calibrating' | 'motion' | 'tap' = 'choose'
let lock: WakeLockSentinel | undefined
let cue = 'Watch the court'
let receiving = false
let calibrationStart = 0
let pending = false
let hiddenReady = false
let flash = 0
document.body.className = 'handset'
const header = () =>
  `<header>${brand}<button class="round" data-cmd="leave" aria-label="Leave room">${icon('LogOut')}</button></header>`

function enter(reason = '') {
  app.innerHTML = `<div class="phone join">${brand}<form>
  <h1>Join a court</h1><p>Enter the six characters on the big screen.</p>
  <input aria-label="Room code" maxlength="6" autocapitalize="characters" placeholder="ABC123" required pattern="[A-Za-z0-9]{6}" autocomplete="off"/>
  <p id="error" role="alert"></p>
  <button class="primary wide">Join room ${icon('ChevronRight')}</button></form><a href="/" class="text-link">Host a game</a></div>`
  $('#error').textContent = reason
  $('form').onsubmit = (e) => {
    e.preventDefault()
    const next = $<HTMLInputElement>('input').value.trim().toUpperCase()
    if (next === code) location.reload()
    else location.assign('/join?code=' + encodeURIComponent(next))
  }
}
function current() {
  return link.room?.players.find((p) => p.seat === link.seat)
}
function calibration() {
  return `<h2 id="cal">Hold still</h2>
    <p id="hint">Hold your normal racket grip still. If the phone is tilted or flat, point the top edge toward the court.</p>`
}
function controls(offline: boolean) {
  if (method === 'calibrating') return `<div class="calibration">${calibration()}</div>`
  if (method === 'motion')
    return `<div class="pad armed" aria-label="Swing detection active">
      <svg class="live-racket" aria-hidden="true" viewBox="0 0 60 110" fill="none" stroke="currentColor">
        <ellipse cx="30" cy="34" rx="23" ry="30" stroke-width="5"/>
        <path d="M20 8v52M30 5v58M40 8v52M11 18h38M8 29h44M8 40h44M11 51h38" opacity=".55" stroke-width="1.5"/>
        <path d="M9 47L30 85L51 47M30 85v18" stroke-width="4"/>
        <path d="M30 82v22" stroke-width="9" stroke-linecap="round" stroke="white"/>
      </svg></div>
      <p class="method">Swing in any direction · Auto aim</p>
      <button class="text-link center" data-cmd="center">${icon('RotateCcw')} Recenter</button>`
  return `<button class="pad" data-cmd="swing" ${offline ? 'disabled' : ''}>${icon('Zap')}<span>Swing</span></button>
    <p class="method">Tap to swing</p>`
}
function draw() {
  const room = link.room,
    me = current()
  if (!me || !room) return
  const char = room.storyHero ?? me.character
  const offline = !link.online || !room.hostOnline
  const active = room.locked
  const joined = me.ready || active || method === 'motion'
  const setup = method === 'calibrating'
  const indicator = offline ? 'Reconnecting…' : label[room.mode] + ' · ' + room.code
  const cap = SEATS[room.mode]
  app.innerHTML = `<div class="phone" style="--color:${colors[char]}">${header()}
   <div class="court-code">${icon('Wifi')} ${indicator}</div>
   ${
     joined
       ? `
     <div class="identity">${portrait(char)}<div><h1>${names[char]}</h1><p>${seatName(me.seat)} · ${me.seat < 2 ? 'Near side' : 'Far side'}</p></div></div>
     <div class="controller ${active ? 'playing' : ''}">
      <p class="state" aria-live="polite"></p>
      ${controls(offline)}
     </div>
     ${active ? `<button class="sub wide" data-cmd="recheck">${icon('Settings2')} Controller settings</button>` : `<button class="sub wide" data-cmd="edit">Change player or controls</button>`}
   `
       : `
    <h1>Choose your player</h1>${picker(room, char, me.seat)}
    ${
      cap.length > 1
        ? `<h3>Position</h3><div class="positions">${[...cap]
            .sort()
            .map((seat) => {
              const occupied = room.players.some((p) => p.seat === seat) && seat !== me.seat
              return `<button data-seat="${seat}" aria-pressed="${me.seat === seat}" ${occupied ? 'disabled' : ''}>${seatName(seat)}<small>${seat < 2 ? 'Near' : 'Far'}</small></button>`
            })
            .join('')}</div>`
        : ''
    }
    <div class="configure">
    ${
      setup
        ? `<div class="calibration">${calibration()}</div>`
        : method === 'tap'
          ? `
    <h3>Tap controls</h3>
    <button class="primary wide" data-cmd="ready">Ready ${icon('Check')}</button>`
          : `
    <h3>Use your phone as a racket</h3><p>Leave space and hold firmly. Swing as the ball approaches. Your player runs and aims for you.</p>
    <button class="primary wide" data-cmd="motion">${icon('Smartphone')} Enable motion</button>`
    }
    <button class="sub wide" data-cmd="${method === 'tap' ? 'motion' : 'tap'}">${method === 'tap' ? 'Try motion' : 'Use tap controls'}</button>
    </div>`
   }
  </div>`
  updateCue()
  showPose(stream.lastPose)
}
function showPose(pose: RacketPose) {
  const racket = $('.live-racket')
  if (!racket) return
  racket.classList.toggle('moving', pose.power > 0)
  racket.style.transform = `translate(${pose.sweep * 87}%,${-pose.lift * 47}%) rotate(${pose.sweep * 31}deg) rotateY(${pose.twist * 66}deg)`
}
function updateCue() {
  const state = $('.state')
  if (!state) return
  state.textContent =
    !link.online || !link.room?.hostOnline
      ? 'Reconnecting…'
      : link.room.locked
        ? cue
        : 'Ready · Waiting for host'
  $('.controller').classList.toggle('receiving', receiving && !!link.room?.locked)
}
async function wake() {
  if (!lock && document.visibilityState === 'visible' && navigator.wakeLock) {
    try {
      lock = await navigator.wakeLock.request('screen')
      lock.addEventListener('release', () => {
        lock = undefined
      })
    } catch {}
  }
}
function tapMode(message = '') {
  stopMotion()
  method = 'tap'
  if (message) toast(message, 5000)
  draw()
}
function stopMotion() {
  window.removeEventListener('devicemotion', readMotion)
  window.removeEventListener('deviceorientation', readOrientation)
  clearTimeout(trackingTimer)
  wakeAt = Infinity
  if (method === 'motion' || method === 'calibrating') link.pose(null)
  try {
    sessionStorage.removeItem(motionKey)
  } catch {}
}
function swing() {
  if (method !== 'tap' || !link.online || !link.room?.hostOnline) return
  link.swing(0.77)
  const pad = $('.pad')
  if (pad) {
    clearTimeout(flash)
    pad.classList.add('respond')
    flash = window.setTimeout(() => pad.classList.remove('respond'), 90)
  }
}
function sampledAt(e: Event) {
  const now = performance.now()
  return e.timeStamp > 0 && e.timeStamp <= now ? e.timeStamp : now
}
function readMotion(e: DeviceMotionEvent) {
  if (document.hidden) return
  stream.tracker.motion(e, sampledAt(e))
  publish()
}
function readOrientation(e: DeviceOrientationEvent) {
  if (document.hidden) return
  stream.tracker.orientation(e, sampledAt(e))
  publish()
}
function center() {
  stream = new PoseStream()
  path = newPath()
  calibrationStart = performance.now()
  method = 'calibrating'
  if (current()?.ready) link.pose(neutral)
  draw()
  publish()
}
function publish() {
  if (document.hidden) return
  const now = performance.now()
  const previous = stream.lastPose
  const update = stream.read(now)
  if (now - calibrationStart > 3800 && !Number.isFinite(stream.tracker.sampledAt))
    return tapMode('No sensor readings. Tap to play or try motion again.')
  // Send the newest coalesced reading even if no other event arrives.
  if (stream.next < wakeAt) {
    clearTimeout(trackingTimer)
    wakeAt = stream.next
    trackingTimer = window.setTimeout(
      () => {
        wakeAt = Infinity
        publish()
      },
      Math.ceil(wakeAt - now),
    )
  }
  if (!update) return
  if (method === 'calibrating') {
    method = 'motion'
    try {
      sessionStorage.setItem(motionKey, 'on')
    } catch {}
    if (!current()?.ready) link.send({ type: 'ready', ready: true })
    draw()
  }
  if (link.online && link.room?.hostOnline) link.pose(update.pose, update.at)
  // Still show the physical position as the hand returns, without flashing
  // the swing indicator again. Rollback classifies the original readings.
  const returning = pullingBack(path, previous, update.pose)
  showPose(returning ? { ...update.pose, power: 0 } : update.pose)
}
type Permission = { requestPermission?: () => Promise<string> }
async function motion(restore = false) {
  if (pending) return
  if (!window.isSecureContext)
    return tapMode('Motion needs HTTPS. Use the secure QR link or play by tapping.')
  if (!window.DeviceMotionEvent && !window.DeviceOrientationEvent)
    return tapMode('No motion sensor available. Tap to play.')
  pending = true
  try {
    // Both requests must start during the same tap on browsers with prompts.
    // A reload simply listens for readings from the previous grant.
    if (!restore) {
      const sensors: Permission[] = [window.DeviceMotionEvent, window.DeviceOrientationEvent] as Permission[]
      const prompts = sensors.filter((sensor) => sensor?.requestPermission)
      const grants = await Promise.allSettled(prompts.map((sensor) => sensor.requestPermission!()))
      if (prompts.length && !grants.some((g) => g.status === 'fulfilled' && g.value === 'granted'))
        return tapMode('Motion access is off. Tap to play.')
    }
    center()
    window.addEventListener('devicemotion', readMotion)
    window.addEventListener('deviceorientation', readOrientation)
    void wake()
  } catch {
    tapMode('Could not enable motion. Tap to play.')
  } finally {
    pending = false
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenReady = !!current()?.ready
    if (hiddenReady) link.send({ type: 'ready', ready: false })
  } else {
    if (method === 'motion' || method === 'calibrating') center()
    link.ping()
    if (hiddenReady) link.send({ type: 'ready', ready: true })
    hiddenReady = false
    if (current()) void wake()
  }
})
link.onStatus = draw
link.onMessage = (msg) => {
  if (msg.type === 'signal') {
    if (link.direct && current()?.ready) direct.signal(msg, link.seat)
    return
  }
  if (msg.type === 'ended' || (msg.type === 'error' && !link.room)) {
    direct.close()
    link.stop()
    stopMotion()
    method = 'choose'
    modal.close()
    enter(msg.message)
  } else if (msg.type === 'error') toast(msg.message)
  else if (msg.type === 'room' || msg.type === 'welcome') {
    // The channel belongs to one seat. A move or a lost seat closes it.
    const self = msg.room.players.find((p) => p.seat === msg.seat)
    if (!self || !self.connected || !msg.room.hostOnline) direct.close()
    if (!msg.room.locked) {
      cue = 'Watch the court'
      receiving = false
    }
    if (msg.type === 'welcome' && msg.room.locked && method === 'choose') {
      try {
        if (sessionStorage.getItem(motionKey) === 'on') void motion(true)
      } catch {}
    }
    if (
      msg.type === 'welcome' &&
      (msg.room.locked || method === 'motion') &&
      !current()?.ready &&
      !document.hidden
    ) {
      if (method === 'choose') method = 'tap'
      link.send({ type: 'ready', ready: true })
    }
    if (msg.type === 'welcome' && current()?.ready && method === 'choose') {
      method = 'tap'
      if (msg.room.locked) toast('Reconnected in tap mode. Enable motion in settings.')
      else link.send({ type: 'ready', ready: false })
    }
    if (method === 'motion' && !document.hidden && current()?.ready) {
      link.pose({ ...stream.lastPose, power: 0 })
    }
    draw()
  } else if (msg.type === 'cue') {
    cue = msg.text
    receiving = /your serve|your ball/i.test(cue)
    if (receiving && !stream.lastPose.power) path = newPath()
    if (msg.vibrate && navigator.vibrate) navigator.vibrate(msg.vibrate)
    updateCue()
  }
}
document.addEventListener('pointerdown', (e) => {
  if (action(e)?.dataset.cmd === 'swing') {
    e.preventDefault()
    swing()
  }
})
document.addEventListener('click', (e) => {
  const b = action(e)
  if (!b) return
  const { cmd, pick, seat } = b.dataset
  if (pick !== undefined) link.send({ type: 'pick', character: Number(pick) })
  if (seat !== undefined) link.send({ type: 'pick', seat: Number(seat) })
  switch (cmd) {
    case 'edit':
      stopMotion()
      method = 'choose'
      link.send({ type: 'ready', ready: false })
      break
    case 'ready':
      void wake()
      link.send({ type: 'ready', ready: true })
      break
    case 'center':
      center()
      break
    case 'motion':
      void motion()
      break
    case 'tap':
      tapMode()
      void wake()
      link.send({ type: 'ready', ready: true })
      break
    case 'swing':
      if (e.detail === 0) swing()
      break
    case 'leave':
      show(
        `${closeButton}<h2>Leave the court?</h2><button class="primary wide" data-cmd="confirm-leave">Leave room</button>`,
      )
      break
    case 'confirm-leave':
      stopMotion()
      direct.close()
      link.leave()
      location.replace('/join')
      break
    case 'recheck':
      show(
        `${closeButton}<h2>Controller</h2><p>Hold your phone like a racket handle. When tilted or flat, point the top edge toward the court. Use Recenter after changing grip.</p><button class="primary wide" data-cmd="rearm">${method === 'motion' ? 'Recalibrate motion' : 'Enable motion'}</button><button class="sub wide" data-cmd="tap-now">Tap only</button>`,
      )
      break
    case 'rearm':
      modal.close()
      void motion()
      break
    case 'tap-now':
      modal.close()
      tapMode()
      break
  }
})
if (/^[A-Z0-9]{6}$/.test(code)) {
  app.innerHTML = `<div class="phone join">${brand}<p>Joining the court…</p><a class="text-link" href="/join">Enter another code</a></div>`
  link.start()
} else enter()

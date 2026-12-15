import QRCode from 'qrcode'
import { SEATS, type Mode, type Room, type RacketPose } from '../server/protocol'
import {
  $,
  app,
  brand,
  icon,
  action,
  toast,
  names,
  colors,
  seatName,
  label,
  help,
  portrait,
  picker,
  show,
  closeButton,
  modal,
  speedMark,
} from './ui'
import { Link } from './link'
import { DirectHub, Inbox, type Input } from './direct'
import { Match, preload, lineup } from './match'
import { racketFrame, TRAIL_SAMPLES, type Trace } from './lead'
import { sound } from './sound'
import type { Difficulty } from './game'
import * as story from './story'
import { storyLineup, unlocked } from './tour'

const link = new Link()
// Each controller input may arrive twice: over a direct peer channel and the
// relay. The first copy is used, whichever path delivers it.
const inbox = new Inbox()
const hub = new DirectHub(
  (msg) => link.send(msg),
  (seat, input) => receive(seat, input, true),
  () => link.now(),
)
hub.onChange = showPaths
let room: Room | undefined
let stage: 'home' | 'tour' | 'lobby' | 'loading' | 'game' = 'home'
let requestedStage = Number(location.hash.match(/^#tour\/([1-7])$/)?.[1])
let selected = 0
let difficulty: Difficulty = 'normal'
let match: Match | undefined
let intent: Mode | undefined
let qr = ''
let linkUrl = ''
let epoch = 0
let keyboardStart = false
let redirectAfterUnlock: 'lobby' | 'home' | 'tour' = 'lobby'
let autoPause = false
let focusMode: Mode = 'story'
let featured = 0
let rehearsal = -Infinity
const poses = new Map<number, RacketPose>()
const previews = new Map<number, Trace[]>()
let previewFrame = 0
const wideLayout = matchMedia('(min-width: 1024px) and (min-height: 560px)')
const still = matchMedia('(prefers-reduced-motion: reduce)')

async function preview() {
  cancelAnimationFrame(previewFrame)
  const el = $('.showcase', app)
  if (!el || !wideLayout.matches) return
  const view = await preload()
  if (!el.isConnected || !('showcase' in view)) return
  const campaign = room?.mode === 'story'
  const options = story.tourOptions()
  const activeId = () => (campaign ? storyLineup([featured], options)[0] : featured)
  if (campaign) {
    try {
      await view.load([activeId(), story.stageInfo().rival])
    } catch {
      toast('Could not load the rival. Try again when connected.')
      return
    }
    if (!el.isConnected) return
  }
  view.canvas.id = 'athlete'
  view.canvas.setAttribute('aria-label', 'Character preview')
  el.append(view.canvas)
  el.parentElement!.classList.add('models-loaded')
  let last = -Infinity
  const update = (now: number) => {
    if (stage !== 'lobby' || !el.isConnected || !wideLayout.matches) return
    const seat = room?.players.find((p) => p.character === featured)?.seat
    const trace = seat === undefined ? undefined : previews.get(seat)
    const pose = trace && racketFrame(trace, now)
    // Live rackets follow the display refresh rate, including the first flick.
    if (pose || now - last >= 24) {
      const stroke = (now - rehearsal) / 640
      view.showcase(
        activeId(),
        still.matches ? 0 : now / 1000,
        stroke >= 0 && stroke <= 1 ? stroke : -1,
        pose,
        campaign ? options.gear : undefined,
      )
      last = now
    }
    if (!still.matches || poses.size) previewFrame = requestAnimationFrame(update)
  }
  update(performance.now())
}
wideLayout.addEventListener('change', () => {
  if (stage === 'lobby') void preview()
})
const modes: Mode[] = ['story', 'practice', 'singles', 'doubles']
const stamp = `<h1 class="logo" aria-label="Rally Rush Tennis"><span class="logo-top">RALLY</span><span class="logo-bottom">RUSH</span><span class="strap"><i></i>TENNIS<i></i></span></h1>`

function toggleTools() {
  document.querySelectorAll('button[data-cmd="sound"]').forEach((b) => {
    b.innerHTML = icon(sound.enabled ? 'Volume2' : 'VolumeX')
    b.setAttribute('aria-label', sound.enabled ? 'Mute' : 'Unmute')
  })
  document.querySelectorAll('button[data-cmd="fullscreen"]').forEach((b) => {
    b.innerHTML = icon(document.fullscreenElement ? 'Minimize' : 'Maximize')
    b.setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen')
  })
}
function tools(playing = false) {
  return `<nav class="tools" aria-label="Game options">
   ${!playing ? `<button class="how" data-cmd="help" aria-label="How to play">${icon('CircleHelp')}<span>How to play</span></button>` : ''}
   <button data-cmd="sound" class="round" aria-label="Mute"></button>
   ${document.fullscreenEnabled ? '<button data-cmd="fullscreen" class="round" aria-label="Full screen"></button>' : ''}
   ${playing ? `<button data-cmd="pause" class="round" aria-label="Pause">${icon('Pause')}</button>` : ''}
   </nav>`
}
function qrPanel() {
  const phones = room?.players.filter((p) => !p.local).length || 0
  return `<button data-cmd="join" class="join-card" aria-label="Join by phone" ${!link.online ? 'disabled' : ''}>
   <div class="qr">${qr && link.online ? `<img alt="Scan to join this court" src="${qr}">` : icon('Wifi')}</div>
   <div class="qr-detail"><span>${icon('Smartphone')} ${link.online ? 'Scan to join' : 'Connecting…'}</span>
   <small>${phones ? phones + ' phone' + (phones === 1 ? '' : 's') + ' connected' : 'Room code'}</small>
   <strong>${room && link.online ? room.code : '······'}</strong></div></button>`
}
async function makeQR() {
  const next = link.origin + '/join?code=' + room!.code
  if (next === linkUrl) return
  linkUrl = next
  qr = await QRCode.toDataURL(next, {
    margin: 3,
    width: 460,
    errorCorrectionLevel: 'M',
    color: { dark: '#061839', light: '#ffffff' },
  })
  if (stage === 'home' || stage === 'lobby') updatePanel()
}
function updatePanel() {
  const old = $('.join-card', app)
  if (old) old.outerHTML = qrPanel()
}
function joinInfo() {
  show(
    `${closeButton}<h2>Join by phone</h2><p>Scan with your camera or open the join page and enter the room code.</p>
   <div class="big-qr"><img src="${qr}" alt="Join QR code"></div>
   <div class="room-code">${room?.code}</div>
   <p class="address"></p>
   ${linkUrl.startsWith('http:') ? '<p class="notice">Local network · Tap controls only. Start with <code>npm run play</code> for an HTTPS motion link across networks.</p>' : ''}
   <button data-cmd="copy" class="primary wide">${icon('Copy')} Copy join link</button>`,
    'join-modal',
  )
  $('.address', modal).textContent = link.origin + '/join'
}
const silhouettes = (count: number) => {
  const people = Array.from({ length: count }, (_, i) => {
    const x = count === 1 ? 17 : count === 2 ? 10 + i * 14 : 6 + i * 7.4
    const y = count === 4 && i % 2 ? 10 : 13
    return `<g transform="translate(${x},${y})"><circle cy="-4" r="3.3"/><path d="M-5 7v-2a5 4.6 0 0 1 10 0v2" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></g>`
  }).join('')
  return `<svg class="people" width="34" height="26" viewBox="0 0 34 26" fill="currentColor" aria-hidden="true">${people}</svg>`
}
function home(focus = false) {
  epoch++
  if (!requestedStage && location.hash.startsWith('#tour/'))
    history.replaceState(null, '', location.pathname + location.search)
  stage = 'home'
  app.innerHTML = `<section class="title-screen">
    ${tools()}
    <div class="main-menu">
      ${stamp}
      <div class="modes" aria-label="Game mode">
        ${modes
          .map(
            (mode, i) => `<button class="mode ${mode === focusMode ? 'highlight' : ''}" data-mode="${mode}">
          <span class="mode-icon">${i === 0 ? icon('Trophy') : i === 1 ? icon('Target') : silhouettes((i - 1) * 2)}</span>
          <b>${label[mode]}</b><small>${[story.book.crowns.length ? 'Champion' : story.book.stars[0] ? 'Stage ' + unlocked(story.book) : 'Tour', 'Solo', '1 vs 1', '2 vs 2'][i]}</small>${icon('ChevronRight')}
        </button>`,
          )
          .join('')}
      </div>
    </div>
    <footer><button class="text-button" data-cmd="join-code">${icon('Gamepad2')} Join with a code</button></footer>
    ${qrPanel()}
  </section>`
  toggleTools()
  const buttons = [...app.querySelectorAll<HTMLButtonElement>('.mode')]
  for (const b of buttons) {
    b.onpointerenter = b.onfocus = () => {
      for (const btn of buttons) btn.classList.toggle('highlight', btn === b)
      focusMode = b.dataset.mode as Mode
    }
  }
  if (focus) buttons[modes.indexOf(focusMode)].focus()
}
function choose(mode: Mode) {
  focusMode = mode
  if (!room || !link.online) {
    toast('Reconnecting to the court…')
    return
  }
  if (room.players.length > SEATS[mode].length) {
    toast('Choose a larger game or remove a player in the lobby.')
    return
  }
  if (mode !== 'story') void preload()
  intent = mode
  if (room.mode !== mode) link.send({ type: 'mode', mode })
  else if (mode === 'story') openTour()
  else lobby()
}
function openTour() {
  cancelAnimationFrame(previewFrame)
  const entering = stage === 'home'
  stage = 'tour'
  intent = undefined
  if (!location.hash.startsWith('#tour/')) history.pushState(null, '', '#tour/' + story.level)
  story.showMap()
  if (entering) story.selectLevel(requestedStage || unlocked(story.book))
  requestedStage = 0
  app.querySelector<HTMLButtonElement>('[data-stage][aria-pressed=true]')?.focus({ preventScroll: true })
}
window.addEventListener('popstate', () => {
  if (stage === 'home' && location.hash.startsWith('#tour/')) {
    requestedStage = Number(location.hash.split('/')[1])
    choose('story')
  } else if (stage === 'tour' || (stage === 'lobby' && room?.mode === 'story')) leave('home')
  else if (stage === 'game' && !match?.paused) pause()
})
function lobby() {
  if (!room) return
  const was = stage
  stage = 'lobby'
  intent = undefined
  const { mode, players } = room
  const campaign = mode === 'story'
  const stop = story.stageInfo()
  const local = players.find((p) => p.local)
  const guest = players.find((p) => p.seat === 0 && !p.local)
  const offline = players.some((p) => !p.connected)
  const wait = players.some((p) => !p.ready) || offline
  const noPhones = !players.some((p) => !p.local)
  const seats = campaign ? [0, 2] : [...SEATS[mode]].sort()
  if (local) selected = local.character
  else if (players.some((p) => p.character === selected))
    selected = [0, 1, 2, 3].find((id) => !players.some((p) => p.character === id)) ?? 0
  if (!players.length || local) featured = selected
  else if (!players.some((p) => p.character === featured)) featured = players[0].character
  const simulated: Room = !players.length
    ? { ...room, players: [{ seat: 0, character: selected, ready: true, connected: true, local: true }] }
    : room
  const chars = campaign ? storyLineup(lineup(simulated), story.tourOptions()) : lineup(simulated)
  const focus = (document.activeElement as HTMLElement)?.dataset
  const s = focus?.pick ?? focus?.difficulty
  const lineupCard = (seat: number) => {
    const player = players.find((p) => p.seat === seat)
    const keyboard = player?.local || (!players.length && seat === 0)
    const id = chars[seat]
    const status = keyboard
      ? player
        ? 'Keyboard'
        : 'Scan to join'
      : !player
        ? 'CPU'
        : !player.connected
          ? 'Offline'
          : player.ready
            ? 'Ready'
            : 'Choosing'
    return `<div class="seat" data-slot="${seat}" style="--color:${colors[id]}">${portrait(id)}
     <div><small>${player || keyboard ? seatName(seat) + ' · ' : ''}${status}</small><strong>${names[id]}</strong></div>
     ${player ? `<button class="remove" data-kick="${seat}" aria-label="Remove ${names[id]}">${icon('X')}</button>` : icon(keyboard ? 'Keyboard' : 'Cpu')}</div>`
  }
  app.innerHTML = `<section class="setup ${mode}">
   <header><button class="round" data-cmd="${campaign ? 'map' : 'back'}" aria-label="${campaign ? 'Tour map' : 'Back to menu'}">${icon('ArrowLeft')}</button>${brand}${tools()}</header>
   <div class="setup-body ${wideLayout.matches ? 'models-loaded' : ''}">
   <div class="roster">
   ${campaign ? `<h4>Story Mode · Stage ${story.level} · ${stop.rank}</h4>` : ''}
   <h1>${campaign ? stop.venue : label[mode]}</h1>
   <p>${campaign ? story.description() : mode === 'practice' ? 'Return the feeds and beat your best streak.' : mode === 'singles' ? 'First to 7 points. Win by two.' : 'Pick sides on your phones. CPUs fill the gaps.'}</p>
   <div class="players">
    <div><h4>Near court</h4>${seats
      .filter((seat) => seat < 2)
      .map(lineupCard)
      .join('')}</div>
    ${
      mode !== 'practice'
        ? `<div><h4>Far court</h4>${seats
            .filter((seat) => seat >= 2)
            .map(lineupCard)
            .join('')}</div>`
        : ''
    }
   </div>
   ${campaign && chars[0] >= 10 ? `<button class="sub wide" data-cmd="map">Playing as ${names[chars[0]]} · Change in locker</button>` : local || !players.length ? `<h3>${noPhones ? 'Choose your player' : 'Keyboard player'}</h3>${picker(room, selected, 0)}` : !guest ? `<button data-cmd="keyboard" class="sub">${icon('Keyboard')} Add keyboard player</button>` : ''}
   ${campaign ? `<p class="coach">${still.matches ? names[stop.rival] + ' · “' + stop.line + '”' : stop.tip}</p>` : mode !== 'practice' && players.length < seats.length ? `<div class="difficulty"><strong>CPU level</strong><div>${['easy', 'normal', 'hard'].map((value) => `<button data-difficulty="${value}" aria-pressed="${difficulty === value}">${value}</button>`).join('')}</div></div>` : ''}
   <button data-cmd="start" class="primary wide" ${wait || !link.online ? 'disabled' : ''}>${icon('Play')}${!link.online ? 'Reconnecting' : wait ? 'Waiting for players' : mode === 'practice' ? 'Start practice' : 'Start match'}</button>
   <p class="hint">${wait ? 'Finish setup on each phone.' : local || noPhones ? 'Press Space or tap the court to swing.' : 'Swing as the ball approaches. Your player aims for you.'}</p>
   </div>
   <div class="showcase" style="--color:${colors[featured]}"></div>
   <aside>${qrPanel()}<p>${players.length === SEATS[mode].length ? (campaign ? 'Solo court · Seat taken' : 'All spots taken') : noPhones ? 'Scan to use your phone as a racket.' : 'Scan to invite another player.'}</p></aside>
   </div></section>`
  toggleTools()
  showPaths()
  void preview()
  if (was === 'lobby' && s !== undefined)
    app
      .querySelector<HTMLButtonElement>(`[data-pick="${s}"], [data-difficulty="${s}"]`)
      ?.focus({ preventScroll: true })
}
function lockMatch() {
  if (!room) return
  const hero = room.mode === 'story' ? storyLineup(lineup(room), story.tourOptions())[0] : undefined
  link.send({ type: 'lock', locked: true, storyHero: hero !== undefined && hero >= 10 ? hero : undefined })
}
function start() {
  if (!room || stage !== 'lobby') return
  if (!room.players.length) {
    keyboardStart = true
    link.send({ type: 'local', character: selected })
  } else lockMatch()
}
async function begin() {
  const key = ++epoch
  cancelAnimationFrame(previewFrame)
  stage = 'loading'
  app.innerHTML = `<div class="loading">${speedMark}<h2>Taking the court…</h2></div>`
  const view = await preload()
  if (key !== epoch || !room?.locked) return
  const trip = room.mode === 'story' ? story.tourOptions() : undefined
  if (trip && 'load' in view) {
    try {
      await view.load(storyLineup(lineup(room), trip))
    } catch {
      if (key === epoch) {
        toast('Could not load this player. Please retry.')
        leave('lobby')
      }
      return
    }
    if (key !== epoch || !room?.locked) return
  }
  stage = 'game'
  app.innerHTML = `<section class="play"><div class="hud"></div>${tools(true)}</section>`
  toggleTools()
  match = new Match(room, link, view, $('.play'), difficulty, () => pause(true), poses, trip)
  if (!playable()) pause()
  sound.start()
}
function pause(over = false) {
  if (!match || stage !== 'game') return
  const g = match.game
  // An apparent winner can still be reversed by a phone packet in flight.
  if (g.phase === 'over' && !match.confirmedEnd) return
  over ||= g.phase === 'over'
  match.pause()
  if (over && match.story) {
    story.showResult(g)
    syncPause()
    return
  }
  const practice = g.mode === 'practice'
  const stats = practice
    ? `Best streak ${g.best} · ${g.returns} returns · ${g.attempts} balls`
    : `${g.score[0]} – ${g.score[1]}`
  show(
    `<div class="result">${over ? icon('Trophy') : ''}<h2>${over ? match.winningTeam + ' won!' : 'Paused'}</h2>
    <p>${stats}</p></div>
    ${!over ? `<button class="wide primary" data-cmd="resume">${icon('Play')} Resume</button>` : ''}
    <button class="wide ${over ? 'primary' : 'sub'}" data-cmd="restart">${icon('RotateCcw')}${over ? 'Rematch' : 'Restart'}</button>
    ${match.story ? `<button class="wide sub" data-cmd="map">${icon('Trophy')} Tour map</button>` : ''}
    <button class="wide sub" data-cmd="lobby">${icon('Users')} Change players</button>
    <button class="wide sub" data-cmd="menu">${icon('ArrowLeft')} Main menu</button>`,
    'pause',
  )
  syncPause()
}
function playable() {
  return link.online && room?.players.some((p) => p.connected && p.ready)
}
function syncPause() {
  if (!match?.paused || !modal.open) return
  const button = $<HTMLButtonElement>('[data-cmd="resume"]', modal)
  if (button) {
    button.disabled = !playable()
    button.innerHTML = playable() ? icon('Play') + ' Resume' : 'Waiting for controller'
  }
  const restart = $<HTMLButtonElement>('[data-cmd="restart"]', modal)
  if (restart) restart.disabled = !playable()
}
function leave(target: 'lobby' | 'home' | 'tour') {
  if (!room) return
  redirectAfterUnlock = target
  if (room.locked) {
    link.send({ type: 'lock', locked: false })
    return
  }
  if (target === 'home' && room.players.some((p) => p.local)) link.send({ type: 'local', character: null })
  if (target === 'tour') openTour()
  else if (target === 'lobby') lobby()
  else home(true)
}
function resume() {
  if (!match || match.game.phase === 'over' || !playable()) return
  modal.close()
  match.resume()
}
function localSwing() {
  if (match && match.me !== undefined && !modal.open) match.swing(match.me)
}
document.addEventListener('keydown', (e) => {
  if (modal.open) return
  if (stage === 'game') {
    if ((e.key === 'Escape' || e.code === 'Space') && !e.repeat && match?.skip()) {
      e.preventDefault()
      return
    }
    if (e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) localSwing()
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      pause()
    }
  } else if (stage === 'tour') {
    if (e.key === 'Escape') leave('home')
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      story.selectLevel(((story.level + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 0 : 5)) % 7) + 1)
      app.querySelector<HTMLButtonElement>('[data-stage][aria-pressed=true]')?.focus({ preventScroll: true })
    }
  } else if (stage === 'lobby' && room?.mode === 'story' && e.key === 'Escape') openTour()
  else if (stage === 'home' && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault()
    const i = (modes.indexOf(focusMode) + (e.key === 'ArrowDown' ? 1 : modes.length - 1)) % modes.length
    $<HTMLButtonElement>('[data-mode="' + modes[i] + '"]').focus()
  }
})
document.addEventListener('fullscreenchange', toggleTools)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && match && !match.paused && match.game.phase !== 'over') {
    match.replayPoint()
    pause()
  }
  if (!document.hidden) link.ping()
})
document.addEventListener('pointerdown', (e) => {
  sound.unlock()
  if ((e.target as HTMLElement).id === 'playfield') localSwing()
})
modal.addEventListener('cancel', (e) => {
  if (stage === 'game') {
    e.preventDefault()
    resume()
  }
})
document.addEventListener('click', async (e) => {
  const b = action(e)
  if (!b || b.disabled) return
  sound.unlock()
  const { mode, cmd, pick, kick, difficulty: level } = b.dataset
  if (cmd !== 'sound') sound.click()
  if (b.dataset.stage) {
    const n = Number(b.dataset.stage)
    if (n === story.level && n <= unlocked(story.book)) lobby()
    else story.selectLevel(n)
  }
  if (b.dataset.gear) story.equip(b.dataset.gear, b.dataset.choice ?? '')
  if (b.dataset.legend) story.selectLegend(b.dataset.legend)
  if (mode) choose(mode as Mode)
  if (pick !== undefined) {
    selected = Number(pick)
    if (room?.players.some((p) => p.local)) link.send({ type: 'local', character: selected })
    else lobby()
  }
  if (kick !== undefined) {
    const p = room?.players.find((p) => p.seat === Number(kick))
    if (p?.local) link.send({ type: 'local', character: null })
    else if (p)
      show(
        `${closeButton}<h2>Remove ${names[p.character]}?</h2><p>This will disconnect their phone.</p><button data-cmd="remove" data-seat="${p.seat}" class="primary wide">Remove player</button>`,
      )
  }
  if (level) {
    difficulty = level as Difficulty
    lobby()
  }
  switch (cmd) {
    case 'skip':
      match?.skip()
      break
    case 'prepare':
      if (story.level <= unlocked(story.book)) lobby()
      break
    case 'locker':
      story.locker()
      break
    case 'next':
      story.next()
      leave('tour')
      break
    case 'map':
      leave('tour')
      break
    case 'sound':
      sound.enabled = !sound.enabled
      sound.unlock()
      sound.click()
      toggleTools()
      break
    case 'fullscreen':
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch {
        toast('Full screen is unavailable.')
      }
      break
    case 'help':
      help()
      break
    case 'join':
      joinInfo()
      break
    case 'join-code':
      location.assign('/join')
      break
    case 'copy':
      try {
        await navigator.clipboard.writeText(linkUrl)
        b.textContent = 'Link copied'
      } catch {
        $('.address', modal).textContent = linkUrl
      }
      break
    case 'keyboard':
      link.send({ type: 'local', character: selected })
      break
    case 'remove':
      link.send({ type: 'kick', seat: Number(b.dataset.seat) })
      modal.close()
      break
    case 'back':
    case 'menu':
      leave('home')
      break
    case 'lobby':
      leave('lobby')
      break
    case 'start':
      start()
      break
    case 'pause':
      pause()
      break
    case 'resume':
      resume()
      break
    case 'restart':
      match?.restart()
      modal.close()
      sound.start()
      break
    case 'new-room':
      location.reload()
      break
  }
})
function showPaths() {
  for (const el of document.querySelectorAll<HTMLElement>('.seat[data-slot]')) {
    const path = hub.path(Number(el.dataset.slot))
    if (el.dataset.link !== path) el.dataset.link = path
  }
}
function receive(seat: number, input: Input, direct: boolean) {
  const player = room?.players.find((p) => p.seat === seat)
  // The relay applies these checks itself. Repeat them for the peer channel.
  if (direct && (!player || player.local || !player.connected || (room!.locked && !player.ready))) return
  const verdict = inbox.accept(seat, input.seq)
  if (!verdict) return
  const fresh = verdict === 'fresh'
  if (input.type === 'pose') {
    const first = !poses.size
    if (fresh) {
      if (input.pose) poses.set(seat, input.pose)
      else poses.delete(seat)
    }
    if (match) match.pose(seat, input.pose, input.at)
    else if (stage === 'lobby' && fresh) {
      if (input.pose) {
        const got = performance.now()
        const trace = previews.get(seat) ?? []
        trace.push({ pose: input.pose, got, at: got - Math.max(0, link.now() - input.at) })
        if (trace.length > TRAIL_SAMPLES) trace.shift()
        previews.set(seat, trace)
      } else previews.delete(seat)
      if (player && input.pose && (first || input.pose.power > 0)) {
        featured = player.character
        $('.showcase')?.style.setProperty('--color', colors[featured])
        if (first && still.matches) void preview()
      }
    }
    return
  }
  poses.delete(seat)
  previews.delete(seat)
  if (match) match.swing(seat, input.power, input.at)
  else if (fresh) {
    sound.swish()
    const slot = $('[data-slot="' + seat + '"]')
    slot?.animate(
      [{ filter: 'brightness(1.9)', transform: 'translateY(-7px)' }, { filter: 'brightness(1)' }],
      { duration: 360 },
    )
    if (player) {
      featured = player.character
      rehearsal = performance.now()
      const el = $('.showcase')
      el?.style.setProperty('--color', colors[featured])
      toast(names[player.character] + ' · Swing detected', 800)
    }
  }
}
link.onStatus = () => {
  hub.sync(room, link.online)
  if (match && !match.paused) {
    autoPause = true
    pause()
    toast('Court disconnected. Reconnecting…')
  }
  syncPause()
  if (stage === 'lobby') lobby()
  else updatePanel()
}
link.onMessage = (msg) => {
  if (msg.type === 'room' || msg.type === 'welcome') {
    const previous = room
    room = msg.room
    for (const seat of poses.keys()) {
      const player = room.players.find((p) => p.seat === seat)
      if (!player?.connected || !player.ready || player.local || room.code !== previous?.code) {
        poses.delete(seat)
        previews.delete(seat)
      }
    }
    // Another device may take a seat next, with its own sequence numbers.
    for (const seat of [0, 1, 2, 3]) {
      const player = room.players.find((p) => p.seat === seat)
      if (!player?.connected || player.local || room.code !== previous?.code) inbox.reset(seat)
    }
    if (msg.type === 'welcome') hub.enabled = msg.direct === true
    hub.sync(room, link.online)
    if (msg.type === 'welcome') void makeQR()
    if (room.locked) {
      if (stage === 'lobby' && msg.type === 'room') {
        void begin()
        return
      }
      if (stage !== 'game' && stage !== 'loading') {
        link.send({ type: 'lock', locked: false })
        return
      }
      match?.players(room)
      syncPause()
      const unavailable = room.players.filter((p) => !p.connected || !p.ready)
      if (match && (unavailable.length || !room.players.length) && !match.paused) {
        if (room.mode === 'practice' || unavailable.length === room.players.length) {
          autoPause = true
          if (match.game.phase !== 'over') match.replayPoint()
          pause()
          toast('Phone paused. Reconnect to continue.')
        } else toast('A phone dropped. CPU takes over next point.')
      } else if (!unavailable.length && autoPause && match) {
        autoPause = false
        toast('Reconnected. Resume when ready.')
      }
      return
    }
    if (previous?.locked) {
      match?.destroy()
      match = undefined
      modal.close()
      stage = 'lobby'
      const next = redirectAfterUnlock
      redirectAfterUnlock = 'lobby'
      leave(next)
      return
    }
    if (keyboardStart && room.players.some((p) => p.local)) {
      keyboardStart = false
      lockMatch()
    }
    const changed = room.players.find(
      (p) => p.character !== previous?.players.find((old) => old.seat === p.seat)?.character,
    )
    if (changed) featured = changed.character
    if (requestedStage && stage === 'home' && !intent) choose('story')
    else if (intent === 'story' && room.mode === 'story') openTour()
    else if (intent === room.mode || stage === 'lobby') lobby()
    else updatePanel()
  } else if (msg.type === 'pose' || msg.type === 'swing') {
    receive(msg.seat, msg, false)
  } else if (msg.type === 'signal') {
    hub.signal(msg)
  } else if (msg.type === 'error') {
    keyboardStart = false
    intent = undefined
    toast(msg.message)
  } else if (msg.type === 'ended') {
    match?.destroy()
    match = undefined
    home()
    show('<h2>Room closed</h2><p></p><button class="primary wide" data-cmd="new-room">Open new room</button>')
    $('p', modal).textContent = msg.message
  }
}
home()
link.start()

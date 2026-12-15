import {
  Star,
  LockKeyhole,
  Shirt,
  Crown,
  ArrowLeft,
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  CircleHelp,
  ChevronRight,
  Copy,
  Check,
  Pause,
  Play,
  X,
  Smartphone,
  Cpu,
  Keyboard,
  Target,
  Users,
  User,
  Link as LinkIcon,
  LogOut,
  Zap,
  RotateCcw,
  Wifi,
  AlertTriangle,
  Trophy,
  Hand,
  Activity,
  Gamepad2,
  Clipboard,
  MoveHorizontal,
  Settings2,
  Share2,
} from 'lucide'
import type { Mode, Room } from '../server/protocol'
import { rivals, rivalColors, rivalNames } from './tour'
const icons = {
  Star,
  LockKeyhole,
  Shirt,
  Crown,
  ArrowLeft,
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  CircleHelp,
  ChevronRight,
  Copy,
  Check,
  Pause,
  Play,
  X,
  Smartphone,
  Cpu,
  Keyboard,
  Target,
  Users,
  User,
  LinkIcon,
  LogOut,
  Zap,
  RotateCcw,
  Wifi,
  AlertTriangle,
  Trophy,
  Hand,
  Activity,
  Gamepad2,
  Clipboard,
  MoveHorizontal,
  Settings2,
  Share2,
}
export const icon = (name: keyof typeof icons) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" class="icon" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  icons[name]
    .map(
      ([tag, attr]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attr)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('') +
  '</svg>'
export const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) =>
  root.querySelector<T>(s)!
export const app = $('#app')
export const modal = $<HTMLDialogElement>('#dialog')
export const names = ['Kai', 'Nia', 'Ravi', 'Mei', ...rivalNames]
export const colors = ['#30f2aa', '#ff9657', '#52ceff', '#d697ff', ...rivalColors]
export const label: Record<Mode, string> = {
  practice: 'Practice',
  singles: 'Singles',
  doubles: 'Doubles',
  story: 'Story Mode',
}
export const seatName = (seat: number) => ['P1', 'P3', 'P2', 'P4'][seat]
export function portrait(id: number) {
  if (id >= 4)
    return `<span class="portrait rival" style="--color:${colors[id]};background-image:url('/rivals/${rivals[id - 4]}.png')"></span>`
  return `<span class="portrait p${id}" style="--color:${colors[id]}"></span>`
}
export function picker(room: Room, selected: number, seat: number | null) {
  return (
    '<div class="pickers" aria-label="Choose character">' +
    names
      .slice(0, 4)
      .map((name, id) => {
        const taken = room.players.some((p) => p.seat !== seat && p.character === id)
        return `<button class="pick" data-pick="${id}" style="--color:${colors[id]}" ${taken ? 'disabled' : ''} aria-pressed="${selected === id}">${portrait(id)}<b>${name}</b>${taken ? '<small>Taken</small>' : ''}</button>`
      })
      .join('') +
    '</div>'
  )
}
export function action(e: Event) {
  return (e.target as HTMLElement).closest<HTMLButtonElement>('button')
}
export const speedMark =
  '<svg class="speed" aria-hidden="true" viewBox="0 0 90 53" fill="currentColor"><path d="M2 24L33 20L30 28ZM13 39L29 32L28 41ZM14 15L40 6L32 16Z"/><circle cx="56" cy="26" r="24"/><path d="M32 27Q54 27 56 2M57 50Q58 28 80 25" stroke="#102b64" stroke-width="3.5" fill="none"/></svg>'
export const brand = '<div class="brand">' + speedMark + '<span>Rally <em>Rush</em></span></div>'
let timer = 0
export function toast(text: string, ms = 3200) {
  const el = $('#status')
  el.textContent = text
  clearTimeout(timer)
  timer = window.setTimeout(() => (el.textContent = ''), ms)
}
export function show(content: string, className = '') {
  modal.className = className
  modal.innerHTML = content
  if (!modal.open) modal.showModal()
}
export const closeButton = `<button class="round close" data-cmd="close" aria-label="Close">${icon('X')}</button>`
modal.addEventListener('click', (e) => {
  if (action(e)?.dataset.cmd === 'close') modal.close()
})
export function help() {
  show(`${closeButton}<h2>How to play</h2>
 <section class="tip">${icon('Smartphone')}<div><h3>Join the court</h3><p>Scan the QR code, pick a player and enable motion. Leave space and hold still in your usual grip. If you hold the phone flat, point its top edge toward the court.</p></div></section>
 <section class="tip">${icon('Activity')}<div><h3>Swing to play</h3><p>Your player runs to the ball and picks the stroke. Swing in any direction as the ball approaches. A short flick works. Fast shots get past you sooner.</p></div></section>
 <section class="tip">${icon('Trophy')}<div><h3>Win the point</h3><p>In doubles, watch for the highlighted receiver. First to 7 wins by two. At 9–9, the next point wins.</p></div></section>
 <section class="tip">${icon('Keyboard')}<div><h3>Other controls</h3><p>Choose tap controls on your phone to use the Swing button. Local players can press Space or tap the court. Press Esc to pause.</p></div></section>
 <button class="primary wide" data-cmd="close">Got it</button>`)
}

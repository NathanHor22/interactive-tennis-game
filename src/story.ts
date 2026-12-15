import { $, app, closeButton, icon, modal, names, show, toast, colors } from './ui'
import {
  award,
  chapter,
  complete,
  loadProgress,
  rivals,
  saveProgress,
  starCount,
  tour,
  unlocked,
  type Champion,
  type Gear,
  type TourMatch,
} from './tour'
import type { Game } from './game'
import './story.css'

// Locations are in the tour diorama's screen space. Use the same anchors for
// focus targets and the painted fallback when 3D is unavailable.
export const stops = [
  [15, 73],
  [46, 80],
  [79, 73],
  [82, 40],
  [51, 48],
  [18, 36],
  [54, 13],
]
export const book = loadProgress()
export let level = unlocked(book)
export let legend: Champion = book.crowns.length === 1 ? 'sterling' : 'vega'
export function stageInfo() {
  return chapter(level, legend)
}
export function tourOptions(): TourMatch {
  return { level, legend, gear: { ...book.gear } }
}
const stars = (n: number) =>
  `<span class="tour-stars" aria-label="${n} of 3 stars">${[1, 2, 3].map((i) => `<i class="${n >= i ? 'earned' : ''}">${icon('Star')}</i>`).join('')}</span>`
export function selectLevel(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 7) return
  level = value
  refresh()
}
export function selectLegend(value: string) {
  if (value === 'vega' || (value === 'sterling' && book.crowns.includes('vega'))) legend = value
  refresh()
}
export function save() {
  if (!saveProgress(book)) toast('Storage unavailable. Progress lasts until you close this tab.')
}
const tabs = () =>
  `<div class="finalists" aria-label="Final opponent">${['vega', 'sterling'].map((name, i) => `<button data-legend="${name}" aria-pressed="${legend === name}" ${i === 1 && !book.crowns.length ? 'disabled' : ''}>${i === 1 && !book.crowns.length ? icon('LockKeyhole') : book.crowns.includes(name as Champion) ? icon('Trophy') : ''} ${names[10 + i]}</button>`).join('')}</div>`

export function description() {
  const d = stageInfo()
  return level === 7 ? 'Best of 3 sets · First to 5 each' : 'First to ' + d.points + ' points'
}

function refresh() {
  const root = $('.tour')
  if (!root) return
  const d = stageInfo()
  const locked = level > unlocked(book)
  root
    .querySelectorAll('button[data-stage]')
    .forEach((button, i) => button.setAttribute('aria-pressed', String(i + 1 === level)))
  const detail = $('.tour-detail', root)
  detail.style.setProperty('--accent', colors[d.rival])
  detail.innerHTML = `<div class="rival-art">
   <img alt="${names[d.rival]}" src="/rivals/${rivals[d.rival - 4]}.png">
   <div><strong>${level === 7 ? (legend === 'vega' ? 'Rafael Vega' : 'Serena Sterling') : names[d.rival]}</strong>
   <span>${d.rank}</span></div>
   </div>
   <div class="brief">
    <h4>Stage ${level} · ${d.surface} court</h4>
    <h2>${d.venue}</h2>
    ${level === 7 ? tabs() : ''}
    <p>${d.tip}</p>
    <div class="prize">${icon('Trophy')} ${d.reward} ${stars(book.stars[level - 1])}</div>
    <button class="wide primary" data-cmd="prepare" ${locked ? 'disabled' : ''}>${locked ? icon('LockKeyhole') + ' Beat stage ' + (level - 1) + ' first' : icon('Play') + (book.stars[level - 1] ? ' Play again' : ' Play stage ' + level)}</button>
    <small>${description()}</small>
   </div>`
  if (location.hash !== '#tour/' + level) history.replaceState(history.state, '', '#tour/' + level)
}

export function showMap() {
  app.innerHTML = `<section class="tour">
  <header><button data-cmd="menu" aria-label="Main menu" class="round">${icon('ArrowLeft')}</button>
  <h1>Road to <em>Glory</em></h1>
  <button class="locker-button" data-cmd="locker">${icon('Shirt')} Locker <b>${icon('Star')} ${starCount(book)}/21</b></button></header>
  <div class="tour-field"><div class="archipelago">
  <svg class="course" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${stops
    .slice(1)
    .map(
      ([x, y], i) =>
        `<path class="${book.stars[i] ? 'won' : ''}" d="M${stops[i].join(' ')} Q${(x + stops[i][0]) / 2 + 4} ${(y + stops[i][1]) / 2 + 3} ${x} ${y}"/>`,
    )
    .join('')}</svg>
  ${tour.map((stop, i) => `<button data-stage="${i + 1}" aria-label="Stage ${i + 1}, ${stop.venue}${i >= unlocked(book) ? ', locked' : ''}" style="left:${stops[i][0]}%;top:${stops[i][1]}%" class="pin ${i >= unlocked(book) ? 'sealed' : ''}"><span>${i >= unlocked(book) ? icon('LockKeyhole') : i === 6 ? icon('Crown') : i + 1}</span><b>${stop.place}</b>${book.stars[i] ? stars(book.stars[i]) : ''}</button>`).join('')}
  </div></div>
  <aside class="tour-detail" aria-live="polite"></aside></section>`
  refresh()
  const map = $('.archipelago')
  void import('./islands').then(({ mountMap }) => {
    if (map.isConnected) mountMap(map, stops)
  })
}
export function locker() {
  const g = book.gear
  function row(key: keyof Gear, label: string, items: [string, string, boolean][]) {
    return `<fieldset><legend>${label}</legend>${items.map(([value, caption, available]) => `<button data-gear="${key}" data-choice="${value}" aria-pressed="${String(g[key] ?? '') === value}" ${available ? '' : 'disabled'}>${available ? '' : icon('LockKeyhole')}${caption}</button>`).join('')}</fieldset>`
  }
  const [ice, aqua, kit, pose, solar, cup] = book.stars
  show(
    `${closeButton}<h2>Locker</h2>
    <div class="collection">${icon('Trophy')} ${cup ? 'Silver cup' : 'Beat Leo in London'} · ${book.crowns.length}/2 titles · ${starCount(book)}/21 stars</div>
    ${row('racket', 'Racket', [
      ['', 'Original', true],
      ['ice', 'Ice', !!ice],
      ['gold', 'Gold · 21 stars', starCount(book) === 21],
    ])}
    ${row('outfit', 'Outfit', [
      ['', 'Original', true],
      ['night', 'Midnight', !!kit],
    ])}
    ${row('trail', 'Ball trail', [
      ['', 'Lime', true],
      ['aqua', 'Aqua', !!aqua],
      ['solar', 'Solar', !!solar],
    ])}
    ${row('celebration', 'Celebration', [
      ['', 'Cheer', true],
      ['true', 'Fist pump', !!pose],
    ])}
    ${row('champion', 'Play as', [
      ['', 'My player', true],
      ['vega', 'Vega', book.crowns.includes('vega')],
      ['sterling', 'Sterling', book.crowns.includes('sterling')],
    ])}
    <p>Win for one star, lead by two points for two, or concede no points for three. Your best result at each stop counts.</p>
    <button data-cmd="close" class="wide primary">Done</button>`,
    'locker',
  )
}
export function equip(key: string, value: string) {
  const choice = [...modal.querySelectorAll<HTMLButtonElement>('button[data-gear]')].find(
    (b) => b.dataset.gear === key && b.dataset.choice === value && !b.disabled,
  )
  if (!choice) return
  if (!value) delete book.gear[key as keyof Gear]
  else Object.assign(book.gear, { [key]: value === 'true' ? true : value })
  save()
  locker()
  modal
    .querySelector<HTMLButtonElement>(`[data-gear="${key}"][data-choice="${value}"]`)
    ?.focus({ preventScroll: true })
}
export function next() {
  if (level < 7) level++
  else if (legend === 'vega') legend = 'sterling'
}
let earned = ''
export function recordResult(game: Game) {
  earned = ''
  if (game.winner !== 0 || !game.story) return
  const prize = game.story === 7 ? !book.crowns.includes(game.legend) : !book.stars[game.story - 1]
  const gold = starCount(book) < 21
  complete(book, game.story, game.legend, game.totals)
  earned =
    (prize
      ? chapter(game.story, game.legend).reward +
        (game.story === 7 && game.legend === 'vega' ? ' · Sterling awaits' : '')
      : 'Best result saved') + (gold && starCount(book) === 21 ? ' · Gold racket unlocked' : '')
  save()
}
export function showResult(game: Game) {
  const win = game.winner === 0
  const final = level === 7
  const d = stageInfo()
  const goOn = win && (!final || legend === 'vega')
  show(
    `<div class="result">
    ${win ? icon(final ? 'Crown' : 'Trophy') : ''}
    <h2>${win ? (final ? 'Champion!' : 'Stage clear') : 'Try again'}</h2>
    <p>${d.venue} · ${(final ? game.sets : game.score).join(' – ')}${final ? ' sets' : ''}</p>
    ${win ? stars(award(game.totals)) : ''}
    <p>${win ? earned : d.tip}</p>
    ${win && final ? '<p>Leo waves from the stands. “Dinner’s on me.”</p>' : ''}</div>
    ${goOn ? `<button class="wide primary" data-cmd="next">${final ? 'Challenge Sterling' : 'Next stage'} ${icon('Play')}</button>` : ''}
    <button class="wide ${win ? 'sub' : 'primary'}" data-cmd="restart">${icon('RotateCcw')} Rematch</button>
    <button class="wide ${win && !goOn ? 'primary' : 'sub'}" data-cmd="map">Tour map</button>
    <button class="wide sub" data-cmd="menu">Main menu</button>`,
    'pause story-result',
  )
}

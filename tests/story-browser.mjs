// Run after npm run build with node --import tsx tests/story-browser.mjs.
// Every player has separate browser storage. Only the tour of later stages
// starts from a save. The opening match uses real keyboard events to win.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import jsQR from 'jsqr'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { createGameServer } from '../server/app.ts'
import { SAVE_KEY, chapter, rivalNames, tour } from '../src/tour.ts'

// A closed pause dialog can still contain a button with the same command.
const button = (page, cmd) => page.locator(`[data-cmd="${cmd}"]:visible`)
const gear = (page, item, value) => page.locator(`[data-gear="${item}"][data-choice="${value}"]`)
const text = (page, selector, value) => page.locator(selector).filter({ hasText: value }).first().waitFor()

async function originFor(t) {
  if (process.env.TEST_ORIGIN) return new URL(process.env.TEST_ORIGIN).origin
  const distDir = process.env.TEST_DIST || fileURLToPath(new URL('../dist', import.meta.url))
  assert.ok(existsSync(join(distDir, 'index.html')), 'Run npm run build before Story Mode tests')
  const options = { distDir }
  const server = createGameServer(options)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  options.joinOrigin = 'http://127.0.0.1:' + server.address().port
  return options.joinOrigin
}

async function enter(tv) {
  await tv.locator('.join-card img').waitFor()
  await tv.locator('[data-mode="story"]').click()
  await tv.locator('.tour').waitFor()
  assert.equal(await tv.locator('[data-stage]').count(), 7)
}

async function expectStage(tv, stage) {
  await tv.locator(`[data-stage="${stage}"][aria-pressed="true"]`).waitFor()
  assert.equal(new URL(tv.url()).hash, '#tour/' + stage)
}

async function prepare(tv, stage, legend = 'vega') {
  const stop = chapter(stage, legend)
  await expectStage(tv, stage)
  await text(tv, '.tour-detail h2', stop.venue)
  await tv.locator('.rival-art img').evaluate((image) => image.decode())
  await button(tv, 'prepare').click()
  await text(tv, '.setup.story .roster h1', stop.venue)
  await text(tv, '[data-slot="2"] strong', rivalNames[stop.rival - 4])
  await text(tv, '[data-slot="2"] small', 'CPU')
  assert.equal(await tv.locator('[data-difficulty]').count(), 0)
}

async function play(tv, stage) {
  await button(tv, 'start').click()
  const skip = button(tv, 'skip')
  await tv.locator('[data-cmd="skip"]:visible, #playfield').first().waitFor()
  if (await skip.isVisible()) await skip.click()
  await tv.locator('#playfield').waitFor()
  await text(tv, '.set-strip', 'Stage ' + stage)
  await text(tv, '.set-strip', stage === 7 ? /Sets\s+0\s*[–-]\s*0/ : 'First to ' + tour[stage - 1].points)
  assert.deepEqual(await tv.locator('.score b').allTextContents(), ['0', '0'])
  if (process.env.TEST_WEBGL)
    assert.ok(await tv.locator('#playfield').evaluate((c) => !!c.getContext('webgl2')))
}

async function pauseToMap(tv, stage) {
  await tv.keyboard.press('Escape')
  await text(tv, '#dialog h2', 'Paused')
  await button(tv, 'map').click()
  await expectStage(tv, stage)
}

async function openingMatch(tv) {
  // Fast-forward in increments smaller than a stroke. The UI highlights P1
  // during each incoming ball. Let the regular simulation handle contact,
  // rally transitions and the rollback window before accepting the result.
  for (let i = 0; i < 900; i++) {
    await tv.clock.fastForward(120)
    const state = await tv.evaluate(() => {
      if (document.querySelector('#dialog[open] .result')) return 'over'
      return document.querySelector('.player-labels .locator:first-child.taking') ? 'swing' : 'wait'
    })
    if (state === 'over') return
    if (state === 'swing') await tv.keyboard.press('Space')
  }
  assert.fail('Stage 1 did not reach the result screen')
}

async function scan(tv, origin) {
  const code = await tv.locator('.qr-detail strong').textContent()
  assert.match(code, /^[A-Z0-9]{6}$/)
  await button(tv, 'join').click()
  const image = tv.locator('.big-qr img')
  await image.evaluate((el) => el.decode())
  const { data, info } = await sharp(await image.screenshot())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const url = jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data
  assert.equal(url, origin + '/join?code=' + code)
  await button(tv, 'close').click()
  return url
}

async function sensors(phone) {
  await phone.addInitScript(() => {
    window.DeviceMotionEvent ??= class extends Event {}
    window.DeviceOrientationEvent ??= class extends Event {}
    for (const type of [DeviceMotionEvent, DeviceOrientationEvent])
      Object.defineProperty(type, 'requestPermission', { value: async () => 'granted' })
    window.heading = 0
    setInterval(() => {
      window.dispatchEvent(
        Object.assign(new Event('deviceorientation'), {
          alpha: window.heading,
          beta: 5,
          gamma: 0,
          absolute: false,
        }),
      )
      window.dispatchEvent(
        Object.assign(new Event('devicemotion'), {
          acceleration: { x: 0, y: 0, z: 0 },
          accelerationIncludingGravity: { x: 0, y: 0.855, z: 9.773 },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        }),
      )
    }, 20)
  })
}

test('Road to Glory in a production browser', { timeout: 240_000 }, async (t) => {
  const origin = await originFor(t)
  const browser = await chromium.launch({
    channel: existsSync(chromium.executablePath()) ? undefined : 'chrome',
    args: process.env.TEST_WEBGL ? [] : ['--disable-webgl'],
  })
  t.after(() => browser.close())
  const errors = []
  async function screen(sub, phone = false) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      isMobile: phone,
      hasTouch: phone,
      reducedMotion: 'reduce',
    })
    sub.after(() => page.close())
    page.setDefaultTimeout(18_000)
    page.setDefaultNavigationTimeout(40_000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
    })
    return page
  }

  await t.test('win stage one, unlock the next stop and persist a locker choice', async (sub) => {
    const tv = await screen(sub)
    await tv.clock.install()
    await tv.goto(origin)
    await enter(tv)
    await expectStage(tv, 1)
    await tv.keyboard.press('ArrowRight')
    await expectStage(tv, 2)
    assert.ok(await button(tv, 'prepare').isDisabled())
    await tv.keyboard.press('ArrowLeft')
    await prepare(tv, 1)
    await tv.locator('[data-pick="3"]').click()
    await text(tv, '[data-slot="0"] strong', 'Mei')
    await play(tv, 1)
    await openingMatch(tv)
    await text(tv, '.result h2', 'Stage clear')
    await text(tv, '.result', 'Ice racket')
    assert.ok((await tv.locator('.result .earned').count()) > 0)
    await button(tv, 'next').click()
    await expectStage(tv, 2)
    assert.ok(await button(tv, 'prepare').isEnabled())
    await button(tv, 'locker').click()
    assert.equal(await gear(tv, 'racket', 'ice').getAttribute('aria-pressed'), 'true')
    assert.ok(await gear(tv, 'racket', 'gold').isDisabled())
    await gear(tv, 'racket', '').click()
    await tv.locator('#dialog .wide[data-cmd="close"]').click()
    await button(tv, 'menu').click()
    await tv.locator('.title-screen').waitFor()
    await tv.reload()
    await enter(tv)
    await expectStage(tv, 2)
    await button(tv, 'locker').click()
    assert.equal(await gear(tv, 'racket', '').getAttribute('aria-pressed'), 'true')
    assert.ok(await gear(tv, 'racket', 'ice').isEnabled())
    await tv.keyboard.press('Escape')
    await prepare(tv, 2)
    await play(tv, 2)
    await pauseToMap(tv, 2)
    await button(tv, 'menu').click()
    await tv.locator('.title-screen').waitFor()
  })

  await t.test('visit all seven courts and both championship paths from a saved tour', async (sub) => {
    const tv = await screen(sub)
    await tv.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({ stars: Array(7).fill(3), crowns: ['vega', 'sterling'] }))
    }, SAVE_KEY)
    await tv.goto(origin + '/#tour/3')
    await expectStage(tv, 3)
    await button(tv, 'locker').click()
    await gear(tv, 'champion', 'vega').click()
    await gear(tv, 'racket', 'gold').click()
    await tv.locator('#dialog .wide[data-cmd="close"]').click()
    for (const [index, stage] of [1, 2, 3, 4, 5, 6, 7, 7].entries()) {
      const legend = index === 7 ? 'sterling' : 'vega'
      if (index !== 7) await tv.locator(`[data-stage="${stage}"]`).click()
      if (stage === 7) await tv.locator(`[data-legend="${legend}"]`).click()
      await prepare(tv, stage, legend)
      // Choosing the same champion as the rival falls back to the base avatar.
      const near = await tv.locator('[data-slot="0"] strong').textContent()
      assert.equal(near === 'Vega', stage !== 7 || legend !== 'vega')
      await play(tv, stage)
      await pauseToMap(tv, stage)
    }
    await tv.keyboard.press('Escape')
    await tv.locator('.title-screen').waitFor()
  })

  await t.test('a single phone joins by QR and serves with a nearly flat grip', async (sub) => {
    const tv = await screen(sub)
    const impacts = []
    tv.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        const packet = JSON.parse(payload)
        if (packet.type === 'cue' && packet.vibrate) impacts.push(packet.text)
      }),
    )
    await tv.goto(origin)
    await enter(tv)
    await prepare(tv, 1)
    const invitation = await scan(tv, origin)
    const phone = await screen(sub, true)
    await sensors(phone)
    await phone.goto(invitation)
    await text(phone, '.court-code', 'Story Mode')
    assert.equal(await phone.locator('[data-seat]').count(), 0)
    await phone.locator('[data-pick="1"]').tap()
    await text(tv, '[data-slot="0"] strong', 'Nia')
    assert.ok(await button(tv, 'start').isDisabled())
    const extra = await screen(sub, true)
    await extra.goto(invitation)
    await text(extra, '#error', /spots are taken/i)
    await button(phone, 'motion').tap()
    await phone.locator('.pad.armed').waitFor()
    await text(tv, '[data-slot="0"] small', 'Ready')
    await play(tv, 1)
    await text(phone, '.state', 'Your serve')
    assert.equal(await button(phone, 'swing').count(), 0)
    await phone.evaluate(() => {
      window.heading = 23
    })
    await text(phone, '.state', /Watch the court|Your ball/)
    assert.deepEqual(impacts, ['Serve'])
    await pauseToMap(tv, 1)
    await text(phone, '.state', 'Waiting for host')
  })
  assert.deepEqual(errors, [])
})

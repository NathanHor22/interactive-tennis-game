// Run against the production build or set TEST_ORIGIN to a running game.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { chromium } from 'playwright'
import { createGameServer } from '../server/app.ts'

test('Synapze opening', { timeout: 90000 }, async (t) => {
  const options = {}
  let origin = process.env.TEST_ORIGIN
  if (!origin) {
    const server = createGameServer(options)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = options.joinOrigin = 'http://127.0.0.1:' + server.address().port
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
  }
  const browser = await chromium.launch({
    channel: process.env.TEST_CHANNEL || (existsSync(chromium.executablePath()) ? undefined : 'chrome'),
    args: ['--disable-webgl', '--autoplay-policy=document-user-activation-required'],
  })
  t.after(() => browser.close())
  const errors = []
  async function screen(sub, opts = {}) {
    const page = await browser.newPage({ baseURL: origin, reducedMotion: 'no-preference', ...opts })
    page.setDefaultTimeout(10000)
    page.on('pageerror', (e) => errors.push(e.message))
    sub.after(() => page.close())
    return page
  }
  async function menu(page) {
    await page.locator('#startup').waitFor({ state: 'detached' })
    await page.locator('.title-screen .join-card img').waitFor()
    assert.equal(await page.locator('#app').evaluate((el) => el.inert), false)
  }
  await t.test('the movie plays through with autoplay restricted and only runs on boot', async (sub) => {
    const page = await screen(sub)
    await page.addInitScript(() => {
      window.addEventListener(
        'ended',
        (e) => {
          if (e.target.matches('#startup video')) window.filmEnded = true
        },
        true,
      )
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.querySelector('#startup video')?.currentTime > 0.05)
    const media = await page
      .locator('#startup video')
      .evaluate((v) => [v.videoWidth, v.videoHeight, v.duration, v.muted])
    assert.deepEqual(media.slice(0, 2), [1920, 1080])
    assert.ok(Math.abs(media[2] - 3.5) < 0.05)
    assert.equal(media[3], true)
    assert.equal(await page.locator('#app').evaluate((el) => el.inert), true)
    await menu(page)
    assert.equal(await page.evaluate(() => window.filmEnded), true)
    await page.locator('[data-mode=practice]').click()
    await page.locator('[data-cmd=back]').click()
    await page.locator('.title-screen').waitFor()
    assert.equal(await page.locator('#startup').count(), 0)
  })
  await t.test('the skip gesture never activates a menu item', async (sub) => {
    const page = await screen(sub, { hasTouch: true })
    for (const action of ['click', 'key', 'tap']) {
      await page.goto('/play', { waitUntil: 'domcontentloaded' })
      await page.locator('#startup video').waitFor()
      if (action === 'key') await page.keyboard.press('Space')
      else await page.locator('#startup')[action]()
      assert.equal(await page.locator('#startup').count(), 0)
      await menu(page)
      assert.equal(await page.locator('dialog[open], .setup, .tour').count(), 0)
    }
  })
  await t.test('reduced motion avoids video and media failure cannot block the menu', async (sub) => {
    for (const reduced of [true, false]) {
      const page = await screen(sub, { reducedMotion: reduced ? 'reduce' : 'no-preference' })
      let movieRequests = 0
      await page.route(/\/brand\/synapze\.(mp4|webm)$/, (route) => {
        movieRequests++
        return route.abort()
      })
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      await page.locator('#startup .still img').waitFor()
      assert.equal(movieRequests === 0, reduced)
      await menu(page)
    }
  })
  await t.test('phone entry makes no requests for studio assets', async (sub) => {
    const page = await screen(sub, { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
    const requests = []
    page.on('request', (r) => {
      if (r.url().includes('/brand/')) requests.push(r.url())
    })
    await page.goto('/join')
    await page.getByLabel('Room code').waitFor()
    assert.deepEqual(requests, [])
    assert.equal(await page.locator('#startup').count(), 0)
  })
  assert.deepEqual(errors, [])
})

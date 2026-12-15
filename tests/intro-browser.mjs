// Run against the production build or set TEST_ORIGIN to a running game.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
  async function open(page, path = '/') {
    // Hold the opening at the start regardless of asset download speed.
    await page.clock.install()
    await page.clock.pauseAt(new Date(Date.now() + 60000))
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    await page.locator('.splash.is-play').waitFor()
    await page.locator('.title-screen').waitFor()
    assert.equal(await page.locator('#app').evaluate((el) => el.inert), true)
  }
  async function finish(page, animation = 'sp-iris') {
    const exit = page.locator('.splash.is-out')
    await exit.waitFor()
    assert.equal(await exit.evaluate((el) => getComputedStyle(el).animationName), animation)
    await page.clock.fastForward(749)
    assert.equal(await exit.count(), 1)
    await page.clock.fastForward(1)
    assert.equal(await page.locator('.splash').count(), 0)
    await page.clock.resume()
    await page.locator('.title-screen .join-card img').waitFor()
    assert.equal(await page.locator('#app').evaluate((el) => el.inert), false)
  }
  await t.test('the original Synapze opening plays once and reveals the court menu', async (sub) => {
    const page = await screen(sub)
    const artwork = page.waitForResponse('**/synapze.webp')
    await open(page)
    const hash = createHash('sha256')
      .update(await (await artwork).body())
      .digest('hex')
    assert.equal(hash, '6d4eabcef996895cee8b2e394698bfea55116883b1aa948c0e6b66c5f29e4c06')
    const splash = page.getByRole('img', { name: 'A Synapze production' })
    assert.equal(await splash.locator('video, button, .skip').count(), 0)
    assert.equal(await splash.locator('.sp-mirror .sp-letter').count(), 7)
    const delays = await splash
      .locator('.sp-rig > .sp-logo .sp-letter')
      .evaluateAll((letters) => letters.map((el) => getComputedStyle(el).animationDelay))
    assert.deepEqual(delays, ['0.35s', '0.6s', '0.85s', '1.4s', '1.48s', '1.56s', '1.64s'])
    const face = await splash.locator('.sp-production').evaluate(async (el) => {
      await document.fonts.ready
      const family = getComputedStyle(el).fontFamily
      return [...document.fonts].some(
        (f) => f.family.includes('Fredoka') && family.includes('Fredoka') && f.status === 'loaded',
      )
    })
    assert.ok(face, 'Fredoka should render the Production caption')
    await page.clock.fastForward(3899)
    assert.equal(await page.locator('.splash.is-play').count(), 1)
    await page.clock.fastForward(1)
    await finish(page)
    await page.locator('[data-mode=practice]').click()
    await page.locator('[data-cmd=back]').click()
    await page.locator('.title-screen').waitFor()
    assert.equal(await page.locator('.splash').count(), 0)
  })
  await t.test('the skip gesture never activates a menu item', async (sub) => {
    for (const action of ['click', 'key', 'tap']) {
      const page = await screen(sub, { hasTouch: true })
      await open(page, '/play')
      if (action === 'key') await page.keyboard.press('ArrowDown')
      else {
        const { x, y, width, height } = await page.locator('[data-mode=practice]').boundingBox()
        const point = [x + width / 2, y + height / 2]
        if (action === 'click') await page.mouse.click(...point)
        else await page.touchscreen.tap(...point)
      }
      await finish(page)
      assert.equal(await page.locator('dialog[open], .setup, .tour').count(), 0)
      if (action === 'key') assert.equal(await page.locator('.mode:focus').count(), 0)
    }
  })
  await t.test('reduced motion keeps the still wordmark and fades out', async (sub) => {
    const page = await screen(sub, { reducedMotion: 'reduce' })
    await open(page)
    const rig = page.locator('.sp-rig')
    assert.equal(await rig.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
    assert.equal(
      await page
        .locator('.sp-letter')
        .first()
        .evaluate((el) => getComputedStyle(el).scale),
      '1',
    )
    await page.clock.fastForward(3900)
    await finish(page, 'sp-fade')
  })
  await t.test('phone entry makes no requests for studio assets', async (sub) => {
    const page = await screen(sub, { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
    const requests = []
    page.on('request', (r) => {
      if (/synapze|fredoka|\/brand\//i.test(new URL(r.url()).pathname)) requests.push(r.url())
    })
    await page.goto('/join')
    await page.getByLabel('Room code').waitFor()
    assert.deepEqual(requests, [])
    assert.equal(await page.locator('.splash').count(), 0)
  })
  assert.deepEqual(errors, [])
})

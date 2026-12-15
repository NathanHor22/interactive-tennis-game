// Production smoke test. Every screen has its own browser storage and connects
// to the real WebSocket relay. We simulate sensor readings and packet delay.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import sharp from 'sharp'
import { createGameServer } from '../server/app.ts'

const button = (page, cmd) => page.locator('[data-cmd="' + cmd + '"]')
const text = (page, selector, content) =>
  page.locator(selector).filter({ hasText: content }).first().waitFor()
const play = async (page) => {
  await button(page, 'start').click()
  await page.locator('#playfield').waitFor()
}
const home = async (page) => {
  await button(page, 'pause').click()
  await button(page, 'menu').click()
  await page.locator('.title-screen').waitFor()
}
async function host(page, origin, mode) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator('#startup').waitFor({ state: 'detached' })
  const image = page.locator('.join-card img')
  await image.waitFor()
  assert.ok(
    await image.evaluate(async (el) => {
      await el.decode()
      return el.naturalWidth > 300
    }),
  )
  const code = await page.locator('.qr-detail strong').textContent()
  assert.match(code, /^[A-Z0-9]{6}$/)
  const { data, info } = await sharp(await image.screenshot())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.equal(
    jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
    origin + '/join?code=' + code,
  )
  await page.locator('[data-mode="' + mode + '"]').click()
  await page.locator('.setup.' + mode).waitFor()
  return code
}

// Start swinging while the ball is still far away. Missing with the first
// stroke must leave the player free to make contact with a later one.
async function swingThrough(target, swing) {
  const deadline = Date.now() + 10_000
  do {
    await swing()
    await delay(110)
    if (await target.isVisible()) return
  } while (Date.now() < deadline)
  assert.fail('Repeated swings did not produce ' + target)
}
const returns = (tv, n) => tv.locator('.drill span').filter({ hasText: new RegExp('Returns\\s+' + n + '$') })

async function delayTracking(phone) {
  // Delay only the live samples. Keep the relay clock and heartbeat intact.
  await phone.evaluate(() => {
    window.delayedPoses = {}
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (packet) {
      const { type, seq, at } = JSON.parse(packet)
      if (type !== 'pose') return send.call(this, packet)
      const start = performance.now()
      setTimeout(() => {
        if (this.readyState !== WebSocket.OPEN) return
        window.delayedPoses[seq] = { at, elapsed: performance.now() - start }
        send.call(this, packet)
      }, 180)
    }
  })
}

// Drop selected controller packet types on the relay socket. The list can be
// changed later with window.dropTypes, e.g. to leave only a direct channel.
async function filterRelay(page, types) {
  await page.addInitScript((initial) => {
    window.dropTypes = initial
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (packet) {
      if (window.dropTypes.includes(JSON.parse(packet).type)) return
      return send.call(this, packet)
    }
  }, types)
}

async function withoutWebRTC(page) {
  await page.addInitScript(() => {
    for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel']) delete window[name]
  })
}

async function motionSensor(page, permission = 'granted', tilt = 90) {
  await page.addInitScript(
    ({ grant, beta }) => {
      if (!window.DeviceMotionEvent) window.DeviceMotionEvent = class extends Event {}
      if (!window.DeviceOrientationEvent) window.DeviceOrientationEvent = class extends Event {}
      Object.defineProperty(DeviceMotionEvent, 'requestPermission', { value: async () => grant })
      Object.defineProperty(DeviceOrientationEvent, 'requestPermission', { value: async () => grant })
      // Supply sensor events at the player's resting tilt, including turns
      // across north in both directions. Never inject controller messages.
      const up = (beta * Math.PI) / 180
      window.heading = 0
      window.rally = false
      setInterval(() => {
        const angle =
          window.heading + (window.rally ? 20 * Math.sin((performance.now() * 2 * Math.PI) / 375) : 0)
        window.dispatchEvent(
          Object.assign(new Event('deviceorientation'), {
            alpha: (angle + 360) % 360,
            beta,
            gamma: 0,
            absolute: false,
          }),
        )
        window.dispatchEvent(
          Object.assign(new Event('devicemotion'), {
            acceleration: { x: 0, y: 0, z: 0 },
            accelerationIncludingGravity: { x: 0, y: 9.81 * Math.sin(up), z: 9.81 * Math.cos(up) },
            rotationRate: { alpha: 0, beta: 0, gamma: 0 },
          }),
        )
      }, 20)
    },
    { grant: permission, beta: tilt },
  )
}

async function waitForPose(poses, matches, description) {
  const from = poses.length
  const deadline = Date.now() + 4000
  while (Date.now() < deadline) {
    const found = poses.slice(from).find(({ pose }) => pose && matches(pose))
    if (found) return found
    await delay(20)
  }
  assert.fail(description + ' — last sample ' + JSON.stringify(poses.at(-1)))
}

test('production display and controllers', { timeout: 180_000 }, async (t) => {
  let origin
  if (process.env.TEST_ORIGIN) {
    origin = new URL(process.env.TEST_ORIGIN).origin
  } else {
    assert.ok(
      existsSync(new URL('../dist/index.html', import.meta.url)),
      'Run npm run build before browser tests',
    )
    const config = {}
    const server = createGameServer(config)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = config.joinOrigin = 'http://127.0.0.1:' + server.address().port
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
  }
  // The canvas fallback allows these input/relay tests on GPU-less CI.
  const args = process.env.TEST_WEBGL ? [] : ['--disable-webgl']
  const channel = existsSync(chromium.executablePath()) ? undefined : 'chrome'
  const browser = await chromium.launch({ channel, args })
  t.after(() => browser.close())
  const errors = []
  async function screen(sub, phone = false) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: 'reduce',
    })
    sub.after(() => page.close())
    page.setDefaultTimeout(12_000)
    page.setDefaultNavigationTimeout(40_000)
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('response', (response) => {
      if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
    })
    return page
  }

  await t.test('keyboard practice, pause, resume, restart and menu', async (sub) => {
    const tv = await screen(sub)
    await host(tv, origin, 'practice')
    await tv.locator('[data-pick="3"]').click()
    await text(tv, '.seat strong', 'Mei')
    await play(tv)
    assert.equal(await tv.locator('.timing, .track').count(), 0)
    await swingThrough(returns(tv, 1), () => tv.keyboard.press('Space'))
    await text(tv, '.drill span', /Streak\s+1/)
    await tv.keyboard.press('Escape')
    await text(tv, '#dialog h2', 'Paused')
    await text(tv, '.result', 'Best streak 1')
    await button(tv, 'resume').click()
    await tv.locator('#dialog').waitFor({ state: 'hidden' })
    await button(tv, 'pause').click()
    await button(tv, 'restart').click()
    await text(tv, '.drill span', /Best\s+0/)
    await home(tv)
  })

  await t.test('continuous phone tracking, delayed poses, reconnect and tap fallback', async (sub) => {
    const tv = await screen(sub)
    const swings = []
    const poses = []
    const impacts = []
    tv.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        const packet = JSON.parse(payload)
        if (packet.type === 'pose') poses.push(packet)
        if (packet.type === 'swing') swings.push(packet)
      })
      socket.on('framesent', ({ payload }) => {
        const packet = JSON.parse(payload)
        if (packet.type === 'cue' && packet.vibrate) impacts.push(packet.seat)
      })
    })
    const code = await host(tv, origin, 'practice')
    const phone = await screen(sub, true)
    await motionSensor(phone)
    // No direct channel can form: every input takes the delayed relay.
    await filterRelay(phone, ['signal'])
    await phone.goto(origin + '/join?code=' + code)
    await phone.locator('[data-pick="1"]').click()
    await text(tv, '.seat strong', 'Nia')
    assert.ok(await button(tv, 'start').isDisabled())
    await button(phone, 'motion').tap()
    await text(phone, '.state', 'Waiting for host')
    await text(tv, '.seat small', 'Ready')
    await phone.locator('.pad.armed').waitFor()
    assert.equal(await button(phone, 'swing').count(), 0)

    // Stop partway, keep the phone there for longer than an automatic stroke,
    // then reverse direction. The pose should stay put as power falls to zero.
    await phone.evaluate(() => {
      window.heading = -24
    })
    const right = await waitForPose(poses, (p) => p.sweep > 0.3 && p.power < 0.04, 'right hold')
    await delay(550)
    const held = await waitForPose(poses, () => true, 'held pose heartbeat')
    assert.ok(Math.abs(held.pose.sweep - right.pose.sweep) < 0.08 && held.pose.power < 0.04)
    // The phone still tracks recovery through centre. Only an outward
    // stroke should light up the local racket a second time.
    await phone.evaluate(() => {
      const racket = document.querySelector('.live-racket')
      window.flashes = 0
      const watcher = new MutationObserver(() => {
        if (racket.classList.contains('moving')) window.flashes++
      })
      watcher.observe(racket, { attributes: true, attributeFilter: ['class'] })
      window.heading = 0
    })
    await waitForPose(poses, (p) => Math.abs(p.sweep) < 0.04 && !p.power, 'quiet pullback')
    assert.equal(await phone.evaluate(() => window.flashes), 0)
    await phone.evaluate(() => {
      window.heading = 20
    })
    await waitForPose(poses, (p) => p.sweep < -0.2 && p.power < 0.04, 'left hold')
    assert.equal(await phone.evaluate(() => window.flashes), 1)
    await button(phone, 'center').tap()
    await waitForPose(poses, (p) => Math.abs(p.sweep) < 0.04 && p.power < 0.04, 'new neutral')
    await phone.locator('.pad.armed').waitFor()
    await play(tv)
    await text(phone, '.controller.receiving .state', 'Your ball')
    await phone.locator('.controller.receiving').waitFor({ state: 'detached' })
    await text(phone, '.controller.receiving .state', 'Your ball')
    await returns(tv, 0).waitFor()
    assert.deepEqual(impacts, [], 'a stationary phone made no automatic return')

    await delayTracking(phone)
    poses.length = 0
    await phone.evaluate(() => {
      window.rally = true
    })
    await returns(tv, 1).waitFor()
    assert.equal(await tv.locator('[data-link="direct"]').count(), 0)
    const moving = poses.filter(({ pose }) => pose?.power > 0.12)
    assert.ok(moving.length >= 6, 'motion produced a stream of live samples')
    // Hosted timestamps use the relay clock, which can differ from the test
    // machine's wall clock. Verify the delay on the sender and match by seq.
    const delayed = await phone.evaluate(() => window.delayedPoses)
    assert.ok(
      moving.every((s) => s.seat === 0 && delayed[s.seq]?.at === s.at && delayed[s.seq].elapsed >= 150),
      'samples retained their seat and pre-delay timestamps',
    )
    assert.ok(
      moving.some((s) => s.pose.sweep > 0.1) && moving.some((s) => s.pose.sweep < -0.1),
      'the court received both sides of the sweep',
    )
    // Reload while the next ball is incoming. Losing the controller must
    // pause practice; restoring its seat must return control to the person.
    await text(phone, '.state', 'Watch the court')
    await text(phone, '.state', 'Your ball')
    assert.deepEqual(impacts, [0], 'one impact vibration even with late samples')
    await phone.reload()
    await text(tv, '#dialog h2', 'Paused')
    await text(phone, '.identity h1', 'Nia')
    await phone.locator('.pad.armed').waitFor()
    await text(tv, '#status', 'Reconnected')
    await button(tv, 'resume').click()
    await text(phone, '.controller.receiving .state', 'Your ball')
    await phone.evaluate(() => {
      window.rally = true
    })
    await returns(tv, 2).waitFor()
    assert.deepEqual(swings, [], 'motion controls never needed a tap packet')
    poses.length = 0
    await button(phone, 'recheck').tap()
    await button(phone, 'tap-now').tap()
    await text(phone, '.method', 'Tap to swing')
    await text(phone, '.controller.receiving .state', 'Your ball')
    assert.ok(
      poses.some((packet) => packet.pose === null),
      'tap mode released tracking',
    )
    await swingThrough(returns(tv, 3), () => button(phone, 'swing').tap())
    assert.ok(swings.length > 0, 'tap fallback still triggers a stroke')
    await button(tv, 'pause').click()
    await text(phone, '.state', 'Paused')
    await button(tv, 'lobby').click()
    await text(phone, '.state', 'Waiting for host')
    await phone.reload()
    await phone.locator('[data-pick="1"][aria-pressed="true"]').waitFor()
    await button(phone, 'tap').tap()
    await text(tv, '.seat small', 'Ready')
    await text(tv, '.seat strong', 'Nia')
    assert.equal(await tv.locator('.seat').count(), 1)
  })

  await t.test(
    'direct data channel carries flat-grip swings without the relay and reconnects',
    async (sub) => {
      const tv = await screen(sub)
      const relayed = []
      const impacts = []
      tv.on('websocket', (socket) => {
        socket.on('framereceived', ({ payload }) => {
          const packet = JSON.parse(payload)
          if (packet.type === 'pose' && packet.pose?.power > 0) relayed.push(packet)
        })
        socket.on('framesent', ({ payload }) => {
          const packet = JSON.parse(payload)
          if (packet.type === 'cue' && packet.vibrate) impacts.push(packet.seat)
        })
      })
      const code = await host(tv, origin, 'practice')
      const phone = await screen(sub, true)
      await motionSensor(phone, 'granted', 0)
      await filterRelay(phone, [])
      await phone.goto(origin + '/join?code=' + code)
      await phone.locator('[data-pick="2"]').click()
      await button(phone, 'motion').tap()
      await phone.locator('.pad.armed').waitFor()
      const slot = tv.locator('[data-slot="0"]')
      await tv.locator('[data-slot="0"][data-link="direct"]').waitFor()
      // A reloaded controller gets a fresh channel bound to the same seat.
      await phone.reload()
      await phone.locator('[data-cmd="motion"]').waitFor()
      assert.notEqual(await slot.getAttribute('data-link'), 'direct')
      await button(phone, 'motion').tap()
      await phone.locator('.pad.armed').waitFor()
      await tv.locator('[data-slot="0"][data-link="direct"]').waitFor()
      // From here the relay carries no motion at all.
      await phone.evaluate(() => {
        window.dropTypes = ['pose', 'swing']
      })
      await play(tv)
      await text(phone, '.controller.receiving .state', 'Your ball')
      relayed.length = 0
      await phone.evaluate(() => {
        window.rally = true
      })
      await returns(tv, 1).waitFor()
      await phone.evaluate(() => {
        window.rally = false
      })
      assert.deepEqual(relayed, [], 'motion arrived only over the peer channel')
      assert.deepEqual(impacts, [0], 'a single impact')
      await home(tv)
    },
  )

  await t.test('controllers without WebRTC play over the relay', async (sub) => {
    const tv = await screen(sub)
    const code = await host(tv, origin, 'practice')
    const phone = await screen(sub, true)
    await motionSensor(phone)
    await withoutWebRTC(phone)
    await phone.goto(origin + '/join?code=' + code)
    await button(phone, 'motion').tap()
    await phone.locator('.pad.armed').waitFor()
    await text(tv, '.seat small', 'Ready')
    await play(tv)
    await text(phone, '.controller.receiving .state', 'Your ball')
    await phone.evaluate(() => {
      window.rally = true
    })
    await returns(tv, 1).waitFor()
    assert.equal(await tv.locator('[data-link="direct"]').count(), 0)
    await home(tv)
  })

  await t.test(
    'doubles, manual code join, denied motion, seat changes and two tap controllers',
    async (sub) => {
      const tv = await screen(sub)
      // A display without WebRTC never offers a channel.
      await withoutWebRTC(tv)
      const code = await host(tv, origin, 'doubles')
      const near = await screen(sub, true)
      const far = await screen(sub, true)
      await motionSensor(near, 'denied')
      await near.goto(origin + '/join?code=' + code)
      await near.locator('[data-pick="3"]').tap()
      await text(tv, '[data-slot="0"] strong', 'Mei')
      await button(near, 'motion').tap()
      await text(near, '.configure', 'Tap controls')
      await button(near, 'ready').tap()
      await text(near, '.state', 'Waiting for host')
      await far.goto(origin + '/join')
      await far.getByLabel('Room code').fill(code.toLowerCase())
      await far.locator('form button').tap()
      await far.locator('[data-pick="3"]:disabled').waitFor()
      await far.locator('[data-seat="1"]').tap()
      await text(tv, '[data-slot="1"] small', 'Choosing')
      await far.locator('[data-seat="2"]').tap()
      await text(tv, '[data-slot="2"] small', 'Choosing')
      await button(far, 'tap').tap()
      await text(tv, '[data-slot="2"] small', 'Ready')
      assert.equal(await tv.locator('.seat small').filter({ hasText: 'CPU' }).count(), 2)
      await play(tv)
      await text(near, '.state', 'Your serve')
      await button(near, 'swing').tap()
      await text(far, '.state', 'Your ball')
      await swingThrough(tv.locator('.readout span').filter({ hasText: 'Return!' }), () =>
        button(far, 'swing').tap(),
      )
      await home(tv)
      await text(near, '.state', 'Waiting for host')
      await text(far, '.state', 'Waiting for host')
    },
  )

  await t.test('four simultaneous joins fill doubles without duplicate seats or players', async (sub) => {
    const tv = await screen(sub)
    const code = await host(tv, origin, 'doubles')
    const url = origin + '/join?code=' + code
    const phones = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const phone = await screen(sub, true)
        await phone.goto(url)
        await button(phone, 'tap').tap()
        await text(phone, '.state', 'Waiting for host')
        return phone
      }),
    )
    const names = await Promise.all(phones.map((p) => p.locator('.identity h1').textContent()))
    assert.deepEqual(names.sort(), ['Kai', 'Mei', 'Nia', 'Ravi'])
    const extra = await screen(sub, true)
    await extra.goto(url)
    await text(extra, '#error', /spots are taken/i)
    await play(tv)
    const labels = await tv.locator('.player-labels .locator').allTextContents()
    assert.deepEqual(labels.sort(), ['P1', 'P2', 'P3', 'P4'])
    await home(tv)
  })

  await t.test('singles match result and rematch', async (sub) => {
    const tv = await screen(sub)
    await tv.clock.install()
    await host(tv, origin, 'singles')
    await play(tv)
    // Serve on demand and let the CPU score by leaving its returns alone.
    for (let i = 0; i < 900; i++) {
      await tv.clock.fastForward(100)
      const action = await tv.evaluate(() => {
        if (document.querySelector('#dialog[open] .result')) return 'over'
        return document.querySelector('.court-call')?.textContent.includes('Swing to serve') ? 'serve' : ''
      })
      if (action === 'over') break
      if (action === 'serve') await tv.keyboard.press('Space')
    }
    await text(tv, '.result h2', 'won')
    await text(tv, '[data-cmd="restart"]', 'Rematch')
    await button(tv, 'restart').click()
    await tv.locator('#dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(await tv.locator('.score b').allTextContents(), ['0', '0'])
    await home(tv)
  })

  assert.deepEqual(errors, [])
})

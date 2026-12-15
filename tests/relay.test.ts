import { strict as assert } from 'node:assert'
import { on, once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import { createGameServer } from '../server/app.ts'
import type { ClientMessage, Mode, ServerMessage, Signal } from '../server/protocol.ts'
import type { RelayOptions } from '../server/relay.ts'

async function start(t: TestContext, config: RelayOptions = {}) {
  const server = createGameServer({ distDir: process.cwd(), ...config })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const url = origin.replace('http:', 'ws:') + '/ws'
  const sockets: WebSocket[] = []
  t.after(() => {
    for (const ws of sockets) ws.terminate()
    server.close()
  })
  async function connect(requestOrigin = origin) {
    const ws = new WebSocket(url, { origin: requestOrigin })
    sockets.push(ws)
    await once(ws, 'open')
    const inbox = on(ws, 'message')
    const send = (message: ClientMessage) => ws.send(JSON.stringify(message))
    async function receive<T extends ServerMessage['type']>(type: T) {
      const next = await inbox.next()
      const msg = JSON.parse(next.value[0].toString())
      assert.equal(msg.type, type, JSON.stringify(msg))
      return msg as Extract<ServerMessage, { type: T }>
    }
    return { ws, send, receive }
  }
  async function host(mode: Mode) {
    const client = await connect()
    client.send({ type: 'create', mode })
    const welcome = await client.receive('welcome')
    assert.equal(welcome.seat, null)
    assert.match(welcome.room.code, /^[A-HJ-NP-Z2-9]{6}$/)
    return { ...client, code: welcome.room.code, welcome }
  }
  async function join(code: string) {
    const client = await connect()
    client.send({ type: 'join', code })
    const welcome = await client.receive('welcome')
    return { ...client, welcome }
  }
  return { connect, host, join, origin }
}

const bounded = { timeout: 8000 }
test('the local server supports browser probes and partial startup video requests', bounded, async (t) => {
  const { origin } = await start(t)
  for (const format of ['mp4', 'webm']) {
    const url = origin + '/public/brand/synapze.' + format
    const head = await fetch(url, { method: 'HEAD' })
    assert.equal(head.headers.get('content-type'), 'video/' + format)
    const size = Number(head.headers.get('content-length'))
    assert.ok(size > 1000)
    for (const [range, start, end] of [
      ['0-1', 0, 1],
      ['-8', size - 8, size - 1],
      [size - 3 + '-', size - 3, size - 1],
    ] as const) {
      const res = await fetch(url, { headers: { Range: 'bytes=' + range } })
      assert.equal(res.status, 206)
      assert.equal(res.headers.get('content-range'), `bytes ${start}-${end}/${size}`)
      assert.equal((await res.arrayBuffer()).byteLength, end - start + 1)
    }
    const bad = await fetch(url, { headers: { Range: 'bytes=' + size + '-' } })
    assert.equal(bad.status, 416)
    assert.equal(bad.headers.get('content-range'), 'bytes */' + size)
  }
})

test('story keeps one controller across stages and reserves the rival for the CPU', bounded, async (t) => {
  const game = await start(t)
  const host = await game.host('story')
  const player = await game.join(host.code)
  assert.equal(player.welcome.seat, 0)
  const extra = await game.connect()
  extra.send({ type: 'join', code: host.code })
  assert.match((await extra.receive('error')).message, /taken/)
  player.send({ type: 'ready', ready: true })
  await host.receive('room')
  await host.receive('room')
  await player.receive('room')
  for (const locked of [true, false, true]) {
    host.send({ type: 'lock', locked, storyHero: 10 })
    const { room } = await host.receive('room')
    const update = await player.receive('room')
    assert.equal(update.room.storyHero, locked ? 10 : undefined)
    assert.equal(update.room.players[0].character, player.welcome.room.players[0].character)
    assert.equal(room.locked, locked)
    assert.equal(room.players.length, 1)
    assert.equal(room.players[0].ready, true)
  }
})
const offer: Signal = {
  type: 'signal',
  seat: 0,
  id: '0123456789abcdef',
  sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=setup:actpass\r\n',
}
const answer = { ...offer, sdp: offer.sdp!.replace('actpass', 'active') }
const ice: Signal = {
  type: 'signal',
  seat: 0,
  id: offer.id,
  candidate: {
    candidate: 'candidate:1 1 udp 2122260223 device.local 23456 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'test',
  },
}

test(
  'a direct data channel only negotiates between the display and its intended ready phone',
  bounded,
  async (t) => {
    const { host, join } = await start(t)
    const display = await host('singles')
    const one = await join(display.code)
    const two = await join(display.code)
    assert.equal(display.welcome.direct, true)
    assert.equal(one.welcome.direct, true)
    await one.receive('room')
    await display.receive('room')
    await display.receive('room')
    // The ping fences this unready offer before the phone changes its state.
    display.send(offer)
    display.send({ type: 'ping', t: 1 })
    await display.receive('pong')
    for (const phone of [one, two]) {
      phone.send({ type: 'ready', ready: true })
      for (const screen of [one, two, display]) await screen.receive('room')
    }
    display.send(ice)
    display.send({ ...offer, id: 'bad-id' })
    display.send({ ...offer, sdp: offer.sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' })
    display.send({ ...offer, sdp: offer.sdp + 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' })
    display.send({ ...offer, candidate: ice.candidate })
    display.send(offer)
    assert.deepEqual(await one.receive('signal'), offer)
    display.send({ ...ice, candidate: { ...ice.candidate, sdpMLineIndex: -1 } })
    display.send({ ...ice, candidate: { candidate: 'candidate:bad\r\nline' } })
    const extra = { ...ice.candidate, extra: 42 }
    display.send({ ...ice, candidate: extra })
    assert.deepEqual(await one.receive('signal'), ice)
    // The second phone cannot impersonate its teammate or reuse their nonce.
    two.send(answer)
    two.send({ ...answer, seat: 2 })
    two.send({ type: 'ping', t: 2 })
    await two.receive('pong')
    one.send({ ...answer, id: '0000000000000000' })
    one.send(answer)
    assert.deepEqual(await display.receive('signal'), answer)
    display.send({ type: 'lock', locked: true })
    for (const screen of [display, one, two]) await screen.receive('room')
    one.send(ice)
    assert.deepEqual(await display.receive('signal'), ice)
    one.send({ type: 'ready', ready: false })
    one.send(ice)
    one.send({ type: 'ready', ready: true })
    one.send(answer)
    one.send({ type: 'pose', pose: null, seq: 1, at: Date.now() })
    await display.receive('room')
    await display.receive('room')
    assert.equal((await display.receive('pose')).seat, 0)
  },
)

test('trickled ICE has bounded headroom alongside a fast pose stream', bounded, async (t) => {
  const { host, join } = await start(t)
  const display = await host('practice')
  const phone = await join(display.code)
  await display.receive('room')
  phone.send({ type: 'ready', ready: true })
  await display.receive('room')
  await phone.receive('room')
  display.send(offer)
  await phone.receive('signal')
  phone.send(answer)
  for (let i = 0; i < 20; i++) phone.send(ice)
  const pose = { sweep: 0.4, lift: 0.1, twist: 0, power: 0.5 }
  for (let seq = 1; seq <= 64; seq++) phone.send({ type: 'pose', pose, seq, at: Date.now() })
  phone.send({ type: 'ping', t: 1 })
  assert.deepEqual(await display.receive('signal'), answer)
  for (let i = 0; i < 20; i++) assert.deepEqual(await display.receive('signal'), ice)
  for (let seq = 1; seq <= 64; seq++) assert.equal((await display.receive('pose')).seq, seq)
  assert.equal((await phone.receive('pong')).t, 1)
})

test('SPA routes, same-origin handshake and explicit QR origin', bounded, async (t) => {
  const { origin, host, connect } = await start(t, { joinOrigin: 'https://tennis.example/' })
  assert.deepEqual(await fetch(origin + '/health').then((r) => r.json()), { ok: true })
  for (const route of ['/', '/join?code=ABC234', '/play/']) {
    const page = await fetch(origin + route)
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-type')!, /text\/html/)
    assert.match(await page.text(), /<!doctype html>/i)
  }
  assert.equal((await fetch(origin + '/unknown')).status, 404)
  assert.equal((await fetch(origin + '/join', { method: 'POST' })).status, 405)
  await assert.rejects(connect('https://other.example'), /401/)
  const display = await host('practice')
  assert.equal(display.welcome.joinOrigin, 'https://tennis.example')
  const controller = await connect('https://tennis.example')
  controller.send({ type: 'join', code: display.code.toLowerCase() })
  const data = await controller.receive('welcome')
  assert.notEqual(data.token, display.welcome.token)
  assert.equal(data.seat, 0)
  assert(!JSON.stringify(data.room).includes('token'))
})

test('keyboard reservation, four seats, authority, and rematch roster changes', bounded, async (t) => {
  const { host, join, connect } = await start(t)
  const display = await host('doubles')
  display.send({ type: 'local', character: 2 })
  assert.deepEqual((await display.receive('room')).room.players[0], {
    seat: 0,
    character: 2,
    connected: true,
    ready: true,
    local: true,
  })
  const one = await join(display.code)
  assert.equal(one.welcome.seat, 2)
  await display.receive('room')
  one.send({ type: 'pick', seat: 1, character: 2 })
  assert.match((await one.receive('error')).message, /character/i)
  one.send({ type: 'pick', seat: 1, character: 3 })
  assert.equal((await one.receive('room')).seat, 1)
  await display.receive('room')
  one.send({ type: 'lock', locked: true })
  await one.receive('error')
  display.send({ type: 'mode', mode: 'singles' })
  assert.equal((await one.receive('room')).seat, 2)
  await display.receive('room')
  display.send({ type: 'lock', locked: true })
  assert.match((await display.receive('error')).message, /ready/i)
  one.send({ type: 'ready', ready: true })
  await display.receive('room')
  await one.receive('room')
  display.send({ type: 'lock', locked: true })
  assert.equal((await display.receive('room')).room.locked, true)
  await one.receive('room')
  one.send({ type: 'pick', character: 1 })
  await one.receive('error')
  const extra = await connect()
  extra.send({ type: 'join', code: display.code })
  assert.match((await extra.receive('error')).message, /in progress/i)
  display.send({ type: 'lock', locked: false })
  await display.receive('room')
  display.send({ type: 'mode', mode: 'doubles' })
  await display.receive('room')
  await join(display.code)
  await join(display.code)
  await display.receive('room')
  const all = (await display.receive('room')).room.players
  assert.deepEqual(all.map((p) => p.seat).sort(), [0, 1, 2, 3])
  assert.deepEqual(all.map((p) => p.character).sort(), [0, 1, 2, 3])
  extra.send({ type: 'join', code: display.code })
  assert.match((await extra.receive('error')).message, /taken/)
  display.send({ type: 'mode', mode: 'practice' })
  await display.receive('error')
  display.send({ type: 'kick', seat: 3 })
  assert.equal((await display.receive('room')).room.players.length, 3)
  extra.send({ type: 'join', code: display.code })
  assert.equal((await extra.receive('welcome')).seat, 3)
})

test(
  'swings are bound to the sending seat, deduplicated, fresh and clamped, cues targeted',
  bounded,
  async (t) => {
    const { host, join } = await start(t)
    const display = await host('singles')
    const one = await join(display.code)
    const two = await join(display.code)
    await one.receive('room')
    await display.receive('room')
    await display.receive('room')
    one.send({ type: 'ping', t: 72 })
    const { now, t: echoed } = await one.receive('pong')
    assert.equal(echoed, 72)
    assert(Math.abs(now - Date.now()) < 1000)
    const swing = { type: 'swing' as const, seq: 1, seat: 2, turn: 8, at: now, power: 4 }
    one.send(swing)
    one.send(swing)
    one.send({ ...swing, seq: 2, at: now - 4000 })
    one.send({ ...swing, seq: 3, at: now + 4000 })
    one.send({ ...swing, seq: 4, power: -1 })
    assert.deepEqual(await display.receive('swing'), { ...swing, seat: 0, power: 1 })
    assert.deepEqual(await display.receive('swing'), { ...swing, seat: 0, seq: 4, power: 0 })
    display.send({ type: 'cue', text: 'Swing', seat: 2, vibrate: 1000, turn: 8 })
    display.send({ type: 'cue', text: 'Next shot', seat: -1 })
    assert.equal((await two.receive('cue')).vibrate, 200)
    assert.equal((await two.receive('cue')).text, 'Next shot')
    assert.equal((await one.receive('cue')).text, 'Next shot')
  },
)

test(
  'pose samples stay on the sending seat and share the input sequence with tap fallback',
  bounded,
  async (t) => {
    const { host, join } = await start(t)
    const display = await host('doubles')
    const phone = await join(display.code)
    await display.receive('room')
    const pose = { sweep: 0.31, lift: -0.54, twist: 0.75, power: 0.64 }
    const input = { type: 'pose' as const, at: Date.now(), seq: 1, pose, seat: 3 }
    phone.send(input)
    phone.send(input)
    phone.send({ ...input, seq: 2, pose: { ...pose, sweep: NaN } })
    phone.send({ ...input, seq: 3, at: input.at - 5000 })
    phone.send({ ...input, seq: 4, pose: { sweep: -30, lift: 30, twist: 2, power: -1 } })
    phone.send({ ...input, seq: 5, pose: null })
    phone.send({ type: 'swing', at: input.at, seq: 5, power: 0.4 })
    phone.send({ type: 'swing', at: input.at, seq: 6, power: 0.4 })
    assert.deepEqual(await display.receive('pose'), { ...input, seat: 0 })
    assert.deepEqual((await display.receive('pose')).pose, { sweep: -1, lift: 1, twist: 1, power: 0 })
    assert.equal((await display.receive('pose')).pose, null)
    assert.equal((await display.receive('swing')).seq, 6)
  },
)

test(
  'resume restores a locked seat and rejects invalid tokens, host departure closes a room',
  bounded,
  async (t) => {
    const { host, join, connect } = await start(t)
    const display = await host('practice')
    const first = await join(display.code)
    await display.receive('room')
    first.send({ type: 'ready', ready: true })
    await display.receive('room')
    display.send({ type: 'lock', locked: true })
    await display.receive('room')
    first.ws.terminate()
    assert.equal((await display.receive('room')).room.players[0].connected, false)
    const restored = await connect()
    restored.send({ type: 'resume', code: display.code, token: 'invalid' })
    await restored.receive('error')
    restored.send({ type: 'resume', code: display.code, token: first.welcome.token })
    const resumed = await restored.receive('welcome')
    assert.equal(resumed.room.locked, true)
    assert.equal(resumed.room.players[0].ready, true)
    assert.equal((await display.receive('room')).room.players[0].connected, true)
    display.send({ type: 'leave' })
    await restored.receive('ended')
    const late = await connect()
    late.send({ type: 'join', code: display.code })
    assert.match((await late.receive('error')).message, /not found/i)
  },
)

test('room cleanup releases abandoned seats, then expires after losing the display', bounded, async (t) => {
  const { host, join } = await start(t, { heartbeatMs: 100, reconnectMs: 150 })
  const display = await host('practice')
  const phone = await join(display.code)
  await display.receive('room')
  phone.ws.terminate()
  assert.equal((await display.receive('room')).room.players[0].connected, false)
  assert.equal((await display.receive('room')).room.players.length, 0)
  const replacement = await join(display.code)
  display.ws.terminate()
  assert.equal((await replacement.receive('room')).room.hostOnline, false)
  assert.match((await replacement.receive('ended')).message, /expired/)
})

test('display reconnects to the same room and a hidden controller cannot hit', bounded, async (t) => {
  const { host, join, connect } = await start(t)
  const display = await host('practice')
  const phone = await join(display.code)
  await display.receive('room')
  phone.send({ type: 'ready', ready: true })
  await display.receive('room')
  await phone.receive('room')
  display.send({ type: 'lock', locked: true })
  await display.receive('room')
  await phone.receive('room')
  display.ws.terminate()
  assert.equal((await phone.receive('room')).room.hostOnline, false)
  const replacement = await connect()
  replacement.send({ type: 'resume', code: display.code, token: display.welcome.token })
  assert.equal((await replacement.receive('welcome')).room.locked, true)
  assert.equal((await phone.receive('room')).room.hostOnline, true)
  phone.send({ type: 'ready', ready: false })
  await replacement.receive('room')
  phone.send({ type: 'swing', seq: 1, power: 0.55, at: Date.now() })
  phone.send({ type: 'ready', ready: true })
  assert.equal((await replacement.receive('room')).room.players[0].ready, true)
  phone.send({ type: 'swing', seq: 2, power: 0.55, at: Date.now() })
  assert.equal((await replacement.receive('swing')).seq, 2)
  phone.send({ type: 'leave' })
  assert.equal((await replacement.receive('room')).room.players.length, 0)
})

test('idle rooms expire even when a connection can still answer heartbeat pings', bounded, async (t) => {
  const { host } = await start(t, { heartbeatMs: 100, idleMs: 150 })
  const display = await host('singles')
  display.send({ type: 'ping', t: 0 })
  await display.receive('pong')
  assert.match((await display.receive('ended')).message, /expired/)
})

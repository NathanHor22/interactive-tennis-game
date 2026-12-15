import {
  SEATS,
  type ClientMessage,
  type Mode,
  type Room,
  type ServerMessage,
  type Signal,
} from './protocol.ts'

export type Peer = {
  send(data: string): void
  close(code: number, reason?: string): void
}

export type Connection = {
  message(raw: string): void
  close(): void
}

type Member = {
  token: string
  socket?: Peer
  disconnectedAt: number
  seat: number // -1 is the display
  character: number
  local: boolean
  ready: boolean
  offerId?: string
}
type Session = {
  storyHero?: number
  host: Member
  players: Member[]
  code: string
  mode: Mode
  locked: boolean
  activeAt: number
}

function member(seat: number, character = -1, local = false): Member {
  return {
    token: randomString(32, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'),
    seat,
    character,
    local,
    ready: local,
    disconnectedAt: 0,
  }
}

function send(ws: Peer | undefined, msg: ServerMessage) {
  ws?.send(JSON.stringify(msg))
}

function snapshot(room: Session): Room {
  return {
    code: room.code,
    storyHero: room.storyHero,
    mode: room.mode,
    locked: room.locked,
    hostOnline: !!room.host.socket,
    players: room.players.map(({ seat, character, ready, local, socket }) => ({
      seat,
      character,
      ready,
      local,
      connected: local || !!socket,
    })),
  }
}

function notify(room: Session, except?: Member) {
  const state = snapshot(room)
  for (const p of [room.host, ...room.players]) {
    if (p !== except) send(p.socket, { type: 'room', room: state, seat: p === room.host ? null : p.seat })
  }
}

function end(p: Member, message: string) {
  const socket = p.socket
  p.socket = undefined
  send(socket, { type: 'ended', message })
  socket?.close(1000)
}

function isMode(mode: unknown): mode is Mode {
  return typeof mode === 'string' && Object.hasOwn(SEATS, mode)
}

function isId(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 4
}

function relaySignal(room: Session, self: Member, msg: Signal) {
  const host = self === room.host
  const phone = host ? room.players.find((p) => p.seat === msg.seat) : self
  if (!phone?.ready || phone.local || phone.seat !== msg.seat || !phone.socket || !room.host.socket) return
  const { id, sdp, candidate } = msg
  if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) return
  const target = host ? phone.socket : room.host.socket
  const seat = phone.seat
  if (sdp !== undefined) {
    // Only the display can start a negotiation. No media tracks or broadcast.
    if (
      candidate !== undefined ||
      typeof sdp !== 'string' ||
      sdp.length > 1900 ||
      !/^v=0\r?\n/.test(sdp) ||
      !/^m=application .*\bwebrtc-datachannel\r?$/m.test(sdp) ||
      sdp.match(/^m=/gm)?.length !== 1
    )
      return
    if (host) phone.offerId = id
    if (phone.offerId === id) send(target, { type: 'signal', seat, id, sdp })
    return
  }
  if (phone.offerId !== id || !candidate || typeof candidate !== 'object') return
  const { candidate: line, sdpMid, sdpMLineIndex, usernameFragment } = candidate
  if (
    typeof line !== 'string' ||
    line.length > 768 ||
    (line && !line.startsWith('candidate:')) ||
    /[\r\n]/.test(line) ||
    (sdpMid != null && (typeof sdpMid !== 'string' || sdpMid.length > 128)) ||
    (sdpMLineIndex != null &&
      (!Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 65535)) ||
    (usernameFragment != null && (typeof usernameFragment !== 'string' || usernameFragment.length > 256))
  )
    return
  send(target, {
    type: 'signal',
    seat,
    id,
    candidate: { candidate: line, sdpMid, sdpMLineIndex, usernameFragment },
  })
}

function openSeat(room: Session) {
  return SEATS[room.mode].find((seat) => !room.players.some((p) => p.seat === seat))
}

// Reject any incomplete group at the top of the byte range to avoid modulo bias.
function randomString(length: number, alphabet: string) {
  const limit = 256 - (256 % alphabet.length)
  const bytes = new Uint8Array(length)
  let value = ''
  while (value.length < length) {
    crypto.getRandomValues(bytes)
    for (const byte of bytes) {
      if (byte < limit) value += alphabet[byte % alphabet.length]
      if (value.length === length) break
    }
  }
  return value
}

function generateCode() {
  return randomString(6, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
}

/** Each transport enforces its own origin, frame size and text-only checks. */
export function createRooms(opts: { reconnectMs?: number; idleMs?: number } = {}) {
  const sessions = new Map<string, Session>()
  const attempts = new Map<string, { count: number; expires: number }>()
  const reconnectMs = opts.reconnectMs ?? 60_000
  const idleMs = opts.idleMs ?? 90 * 60_000

  function finish(room: Session, message: string) {
    sessions.delete(room.code)
    for (const p of [room.host, ...room.players]) end(p, message)
  }

  function sweep() {
    const now = Date.now()
    for (const [ip, limit] of attempts) if (now >= limit.expires) attempts.delete(ip)
    const expired = (p: Member) => !p.local && !p.socket && now - p.disconnectedAt >= reconnectMs
    for (const room of sessions.values()) {
      if (expired(room.host) || now - room.activeAt > idleMs) {
        finish(room, 'Room expired. Start a new room on the display.')
      } else if (!room.locked && room.players.some(expired)) {
        room.players = room.players.filter((p) => !expired(p))
        notify(room)
      }
    }
  }

  function connect(ws: Peer, ip: string, joinOrigin: string): Connection {
    let closed = false
    let membership: { room: Session; self: Member } | undefined
    let lastSeq = -1
    let count = 0
    let signals = 0
    let windowStart = Date.now()
    const error = (message: string) => send(ws, { type: 'error', message })
    const invalid = () => error('Invalid room action.')

    function welcome(room: Session, self: Member) {
      if (self.socket) end(self, 'Your seat was restored on another connection.')
      if (self === room.host) for (const phone of room.players) phone.offerId = undefined
      else self.offerId = undefined
      membership = { room, self }
      self.socket = ws
      room.activeAt = Date.now()
      send(ws, {
        type: 'welcome',
        direct: true,
        room: snapshot(room),
        token: self.token,
        seat: self === room.host ? null : self.seat,
        joinOrigin: self === room.host ? joinOrigin : '',
      })
      notify(room, self)
    }

    function enter(msg: ClientMessage) {
      const now = Date.now()
      let limit = attempts.get(ip)
      if (!limit || now >= limit.expires) {
        limit = { count: 0, expires: now + 30_000 }
        attempts.set(ip, limit)
      }
      if (++limit.count > 60) return error('Too many join attempts. Wait a moment and retry.')
      if (msg.type === 'create') {
        if (!isMode(msg.mode)) return invalid()
        if (sessions.size >= 256) return error('Server is full. Try again soon.')
        let code = generateCode()
        while (sessions.has(code)) code = generateCode()
        const room = { code, mode: msg.mode, host: member(-1), players: [], locked: false, activeAt: now }
        sessions.set(code, room)
        return welcome(room, room.host)
      }
      if ((msg.type !== 'join' && msg.type !== 'resume') || typeof msg.code !== 'string') return invalid()
      const room = sessions.get(msg.code.trim().toUpperCase())
      if (!room) return error('Room not found. Check the code on the display.')
      if (msg.type === 'resume') {
        const self = [room.host, ...room.players].find((p) => !p.local && p.token === msg.token)
        if (!self) return error('This seat expired. Join again.')
        return welcome(room, self)
      }
      if (room.locked) return error('Match in progress. Join after the match.')
      if (!room.host.socket) return error('Display reconnecting. Try again in a moment.')
      const seat = openSeat(room)
      if (seat === undefined) return error('All player spots are taken.')
      const character = [0, 1, 2, 3].find((id) => !room.players.some((p) => p.character === id))!
      const self = member(seat, character)
      room.players.push(self)
      welcome(room, self)
    }

    function handle(msg: ClientMessage) {
      if (msg.type === 'ping') {
        if (Number.isFinite(msg.t)) send(ws, { type: 'pong', now: Date.now(), t: msg.t })
        return
      }
      if (!membership) return enter(msg)
      const { room, self } = membership
      if (self.socket !== ws) return
      const host = self === room.host
      const players = room.players
      const validTurn = (val?: number) => val === undefined || (Number.isSafeInteger(val) && val >= 0)
      room.activeAt = Date.now()
      if (msg.type === 'signal') return relaySignal(room, self, msg)
      if (msg.type === 'leave') {
        if (host) return finish(room, 'The display closed this room.')
        room.players = players.filter((p) => p !== self)
        end(self, 'You left the room.')
      } else if (host) {
        if (msg.type === 'cue') {
          if (
            (!isId(msg.seat) && msg.seat !== -1) ||
            typeof msg.text !== 'string' ||
            msg.text.length > 120 ||
            !validTurn(msg.turn) ||
            (msg.vibrate !== undefined && !Number.isFinite(msg.vibrate))
          )
            return invalid()
          for (const p of players) {
            if (p.seat === msg.seat || msg.seat === -1)
              send(p.socket, {
                type: 'cue',
                seat: msg.seat,
                text: msg.text,
                turn: msg.turn,
                vibrate: msg.vibrate === undefined ? undefined : Math.max(0, Math.min(200, msg.vibrate)),
              })
          }
          return
        }
        if (msg.type === 'lock') {
          if (typeof msg.locked !== 'boolean') return invalid()
          if (msg.locked && players.some((p) => !p.ready || (!p.local && !p.socket))) {
            return error('Wait for all players to be ready or remove unavailable players.')
          }
          room.locked = msg.locked
          // A display can equip an unlocked champion without changing the
          // underlying four-player selection or the reconnect identity.
          room.storyHero =
            room.mode === 'story' && msg.locked && (msg.storyHero === 10 || msg.storyHero === 11)
              ? msg.storyHero
              : undefined
        } else if (msg.type === 'kick') {
          const removed = players.find((p) => p.seat === msg.seat)
          if (!removed) return invalid()
          room.players = players.filter((p) => p !== removed)
          end(removed, 'The host removed this seat.')
        } else if (room.locked) return error('Return to the lobby to change the lineup.')
        else if (msg.type === 'mode' && isMode(msg.mode)) {
          if (SEATS[msg.mode].length < players.length)
            return error('Remove extra players before changing mode.')
          room.mode = msg.mode
          for (const p of players)
            if (!SEATS[room.mode].includes(p.seat)) {
              p.offerId = undefined
              p.seat = openSeat(room)!
            }
        } else if (msg.type === 'local') {
          const local = players.find((p) => p.local)
          if (msg.character === null) room.players = players.filter((p) => !p.local)
          else {
            if (!isId(msg.character)) return invalid()
            if (players.some((p) => !p.local && p.character === msg.character))
              return error('Character already taken.')
            if (local) local.character = msg.character
            else {
              if (players.some((p) => p.seat === 0)) return error('The first seat is in use.')
              players.push(member(0, msg.character, true))
            }
          }
        } else return invalid()
      } else if (msg.type === 'pick') {
        if (room.locked) return error('Wait for the next match to change your player.')
        const next = msg.seat === undefined ? self.seat : msg.seat
        const character = msg.character === undefined ? self.character : msg.character
        if (!isId(next) || !SEATS[room.mode].includes(next) || !isId(character)) return invalid()
        if (players.some((p) => p !== self && p.seat === next)) return error('That seat is already taken.')
        if (players.some((p) => p !== self && p.character === character))
          return error('Character already taken.')
        if (next !== self.seat) self.offerId = undefined
        self.seat = next
        self.character = character
      } else if (msg.type === 'ready' && typeof msg.ready === 'boolean') {
        self.ready = msg.ready
        if (!self.ready) self.offerId = undefined
      } else if (msg.type === 'swing' || msg.type === 'pose') {
        if (!Number.isSafeInteger(msg.seq) || msg.seq <= lastSeq || !Number.isFinite(msg.at)) return
        const age = Date.now() - msg.at
        if ((room.locked && !self.ready) || age > 1200 || age < -250) return
        if (msg.type === 'pose') {
          const p = msg.pose
          if (p !== null && (!p || ![p.sweep, p.lift, p.twist, p.power].every(Number.isFinite))) return
          const axis = (v: number) => Math.max(-1, Math.min(1, v))
          const pose = p && {
            sweep: axis(p.sweep),
            lift: axis(p.lift),
            twist: axis(p.twist),
            power: Math.max(0, axis(p.power)),
          }
          lastSeq = msg.seq
          send(room.host.socket, { type: 'pose', at: msg.at, seq: msg.seq, seat: self.seat, pose })
          return
        }
        if (!validTurn(msg.turn) || !Number.isFinite(msg.power)) return
        lastSeq = msg.seq
        send(room.host.socket, {
          type: 'swing',
          seat: self.seat,
          at: msg.at,
          seq: msg.seq,
          power: Math.max(0, Math.min(1, msg.power)),
          turn: msg.turn,
        })
        return
      } else return invalid()
      notify(room)
    }

    function message(raw: string) {
      if (closed) return
      if (Date.now() - windowStart >= 1000) {
        count = 0
        signals = 0
        windowStart = Date.now()
      }
      // Short ICE bursts should not use up the phone's normal motion budget.
      if (++count > 104) return ws.close(1008, 'Invalid message rate or type')
      let msg: ClientMessage
      try {
        msg = JSON.parse(raw)
      } catch {
        return invalid()
      }
      if (msg?.type === 'signal') {
        if (++signals > 24) return
      } else if (count - signals > 80) return ws.close(1008, 'Invalid message rate or type')
      if (!msg || typeof msg.type !== 'string') return invalid()
      handle(msg)
    }

    function close() {
      closed = true
      if (!membership || membership.self.socket !== ws) return
      const { room, self } = membership
      self.socket = undefined
      self.disconnectedAt = Date.now()
      notify(room)
    }

    return { message, close }
  }

  return { connect, sweep }
}

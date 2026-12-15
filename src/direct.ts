import type { ClientMessage, RacketPose, Room, Signal } from '../server/protocol'

/**
 * Optional low-latency path for controller input. The display offers one
 * unordered, unreliable data channel to each connected, ready phone, using
 * the room WebSocket for signalling and no external ICE servers. It usually
 * connects on a shared network. Phones send every input over both the channel
 * and the relay, and the display keeps the first copy of each sequence number,
 * so a dropped, blocked or late path never loses, delays or repeats a stroke.
 */
export type Input =
  | { type: 'pose'; seq: number; at: number; pose: RacketPose | null }
  | { type: 'swing'; seq: number; at: number; power: number; turn?: number }

export const LABEL = 'motion'
const ID = /^[a-f0-9]{16}$/
const MAX_PACKET = 320
const MAX_RATE = 140 // packets per second per seat; a phone sends at most ~62
const CONNECT_MS = 7000
const RETRY_MS = [1200, 4000, 12_000, 30_000, 60_000]
const SIGNALS_PER_SECOND = 16 // under the relay's per-connection limit of 24
const iceConfig: RTCConfiguration = { iceServers: [] }

function rtc() {
  return typeof RTCPeerConnection === 'function' ? RTCPeerConnection : undefined
}

function offerId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

const axis = (v: number) => Math.max(-1, Math.min(1, v))

/** Validate a packet that did not pass through the relay. `now` is relay time. */
export function parseInput(raw: unknown, now: number): Input | undefined {
  if (typeof raw !== 'string' || raw.length > MAX_PACKET) return
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(raw)
  } catch {
    return
  }
  if (!msg || typeof msg !== 'object') return
  const { type, seq, at } = msg
  if (!Number.isSafeInteger(seq) || (seq as number) < 0 || typeof at !== 'number' || !Number.isFinite(at))
    return
  const age = now - at
  if (age > 1200 || age < -250) return
  if (type === 'pose') {
    const p = msg.pose as Record<string, unknown> | null
    if (p === null) return { type, seq: seq as number, at, pose: null }
    if (!p || typeof p !== 'object') return
    const values = [p.sweep, p.lift, p.twist, p.power]
    if (!values.every((v) => typeof v === 'number' && Number.isFinite(v))) return
    const [sweep, lift, twist, power] = values as number[]
    return {
      type,
      seq: seq as number,
      at,
      pose: { sweep: axis(sweep), lift: axis(lift), twist: axis(twist), power: Math.max(0, axis(power)) },
    }
  }
  if (type === 'swing') {
    const { power, turn } = msg
    if (typeof power !== 'number' || !Number.isFinite(power)) return
    if (turn !== undefined && (!Number.isSafeInteger(turn) || (turn as number) < 0)) return
    return {
      type,
      seq: seq as number,
      at,
      power: Math.max(0, Math.min(1, power)),
      turn: turn as number | undefined,
    }
  }
}

/**
 * First-copy-wins deduplication across both paths. `fresh` marks the newest
 * input of a seat (render it now). An older copy that has not arrived through
 * either path is still `late` history for rollback, which keeps measured
 * contact between samples exact even on an unordered channel.
 */
export class Inbox {
  private seats = new Map<number, { latest: number; seen: Set<number> }>()
  accept(seat: number, seq: number): 'fresh' | 'late' | undefined {
    let s = this.seats.get(seat)
    if (!s) this.seats.set(seat, (s = { latest: -1, seen: new Set() }))
    if (s.seen.has(seq) || seq <= s.latest - 512) return
    s.seen.add(seq)
    if (seq <= s.latest) return 'late'
    s.latest = seq
    if (s.seen.size > 256) for (const old of s.seen) if (old <= seq - 512) s.seen.delete(old)
    return 'fresh'
  }
  /** A different device may use the seat next. Its sequence starts afresh. */
  reset(seat?: number) {
    if (seat === undefined) this.seats.clear()
    else this.seats.delete(seat)
  }
}

/** Serialise outgoing signals below the relay's rate limit, preserving order. */
class Outbox {
  private queue: Signal[] = []
  private sent: number[] = []
  private timer = 0
  constructor(private readonly send: (msg: Signal) => void) {}
  push(msg: Signal) {
    this.queue.push(msg)
    this.flush()
  }
  drop(id: string) {
    this.queue = this.queue.filter((m) => m.id !== id)
  }
  private flush = () => {
    clearTimeout(this.timer)
    const now = performance.now()
    this.sent = this.sent.filter((t) => now - t < 1050)
    while (this.queue.length && this.sent.length < SIGNALS_PER_SECOND) {
      this.sent.push(now)
      this.send(this.queue.shift()!)
    }
    if (this.queue.length) this.timer = window.setTimeout(this.flush, 1060 - (now - this.sent[0]))
  }
}

function candidate(msg: Signal): RTCIceCandidateInit | undefined {
  const c = msg.candidate
  if (!c || typeof c !== 'object' || typeof c.candidate !== 'string' || !c.candidate) return
  return {
    candidate: c.candidate,
    sdpMid: c.sdpMid,
    sdpMLineIndex: c.sdpMLineIndex,
    usernameFragment: c.usernameFragment,
  }
}

function plain(c: RTCIceCandidate): RTCIceCandidateInit {
  const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = c
  return { candidate, sdpMid, sdpMLineIndex, usernameFragment }
}

type HostPeer = {
  id: string
  seat: number
  pc: RTCPeerConnection
  dc: RTCDataChannel
  open: boolean
  remote: boolean
  pending: RTCIceCandidateInit[]
  timer: number
  window: number
  count: number
}

export type Path = 'direct' | 'connecting' | 'relay'

/** Display side: one peer per eligible seat, bound to that seat for life. */
export class DirectHub {
  enabled = false
  onChange: () => void = () => {}
  private peers = new Map<number, HostPeer>()
  private retry = new Map<number, { at: number; attempt: number }>()
  private room?: Room
  private online = false
  private timer = 0
  private outbox: Outbox
  constructor(
    send: (msg: Signal) => void,
    private readonly deliver: (seat: number, input: Input) => void,
    private readonly now: () => number,
  ) {
    this.outbox = new Outbox(send)
  }

  path(seat: number): Path {
    const peer = this.peers.get(seat)
    return peer?.open ? 'direct' : peer ? 'connecting' : 'relay'
  }

  private eligible(seat: number) {
    const p = this.room?.players.find((p) => p.seat === seat)
    return !!p && !p.local && p.connected
  }

  /** Call with every room snapshot and connection change. */
  sync(room: Room | undefined, online: boolean) {
    if (room?.code !== this.room?.code) this.closeAll()
    this.room = room
    this.online = online
    clearTimeout(this.timer)
    const now = performance.now()
    for (const [seat, peer] of this.peers) {
      // A seat that changed hands, dropped or became a keyboard closes at once.
      if (!this.eligible(seat)) {
        this.close(seat)
        this.retry.delete(seat)
      } else if (!peer.open && (!online || !room!.players.find((p) => p.seat === seat)!.ready)) {
        // The relay forgets an unanswered offer when the phone is not ready.
        this.close(seat)
      }
    }
    for (const seat of this.retry.keys()) if (!this.eligible(seat)) this.retry.delete(seat)
    if (!this.enabled || !online || !room || !rtc()) return
    let next = Infinity
    for (const p of room.players) {
      if (p.local || !p.connected || !p.ready || this.peers.has(p.seat)) continue
      const wait = this.retry.get(p.seat)
      if (wait && wait.at > now) next = Math.min(next, wait.at)
      else this.offer(p.seat)
    }
    if (next < Infinity) this.timer = window.setTimeout(() => this.sync(this.room, this.online), next - now)
  }

  private backoff(seat: number, success: boolean) {
    const last = this.retry.get(seat)
    const attempt = success ? 0 : (last?.attempt ?? 0) + 1
    const delay = success ? 600 : RETRY_MS[Math.min(attempt - 1, RETRY_MS.length - 1)]
    this.retry.set(seat, { at: performance.now() + delay, attempt })
  }

  private offer(seat: number) {
    const RTC = rtc()!
    let pc: RTCPeerConnection, dc: RTCDataChannel
    try {
      pc = new RTC(iceConfig)
      dc = pc.createDataChannel(LABEL, { ordered: false, maxRetransmits: 0 })
    } catch {
      this.enabled = false
      return
    }
    const id = offerId()
    const peer: HostPeer = {
      id,
      seat,
      pc,
      dc,
      open: false,
      remote: false,
      pending: [],
      timer: 0,
      window: 0,
      count: 0,
    }
    this.peers.set(seat, peer)
    const live = () => this.peers.get(seat) === peer
    const fail = () => {
      if (!live()) return
      const opened = peer.open
      this.close(seat)
      this.backoff(seat, opened)
      this.sync(this.room, this.online)
    }
    let sdpSent = false
    const early: RTCIceCandidateInit[] = []
    pc.onicecandidate = (e) => {
      if (!live() || !e.candidate?.candidate) return
      if (sdpSent) this.outbox.push({ type: 'signal', seat, id, candidate: plain(e.candidate) })
      else early.push(plain(e.candidate))
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') fail()
    }
    dc.onopen = () => {
      if (!live()) return
      peer.open = true
      clearTimeout(peer.timer)
      this.retry.delete(seat)
      this.onChange()
    }
    dc.onclose = fail
    dc.onmessage = (e) => {
      if (!live() || !peer.open) return
      const t = performance.now()
      if (t - peer.window >= 1000) {
        peer.window = t
        peer.count = 0
      }
      if (++peer.count > MAX_RATE) return
      const input = parseInput(e.data, this.now())
      if (input) this.deliver(seat, input)
    }
    peer.timer = window.setTimeout(fail, CONNECT_MS)
    this.onChange()
    void (async () => {
      try {
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        if (!live() || !offer.sdp) return
        // The offer goes first. Candidates follow it in order.
        this.outbox.push({ type: 'signal', seat, id, sdp: offer.sdp })
        sdpSent = true
        for (const c of early.splice(0)) this.outbox.push({ type: 'signal', seat, id, candidate: c })
      } catch {
        fail()
      }
    })()
  }

  /** Answers and candidates from phones, already bound to their seat by the relay. */
  signal(msg: Signal) {
    const peer = this.peers.get(msg.seat)
    if (!peer || msg.id !== peer.id || typeof msg.id !== 'string' || !ID.test(msg.id)) return
    const { pc } = peer
    if (typeof msg.sdp === 'string') {
      if (peer.remote || pc.signalingState !== 'have-local-offer') return
      peer.remote = true
      pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp })
        .then(() => {
          for (const c of peer.pending.splice(0)) pc.addIceCandidate(c).catch(() => {})
        })
        .catch(() => {
          if (this.peers.get(peer.seat) === peer) {
            this.close(peer.seat)
            this.backoff(peer.seat, false)
          }
        })
      return
    }
    const c = candidate(msg)
    if (!c) return
    if (!peer.remote || !pc.remoteDescription) {
      if (peer.pending.length < 32) peer.pending.push(c)
    } else pc.addIceCandidate(c).catch(() => {})
  }

  private close(seat: number) {
    const peer = this.peers.get(seat)
    if (!peer) return
    this.peers.delete(seat)
    clearTimeout(peer.timer)
    this.outbox.drop(peer.id)
    peer.dc.onclose = peer.dc.onmessage = peer.dc.onopen = null
    peer.pc.onicecandidate = peer.pc.onconnectionstatechange = null
    try {
      peer.dc.close()
      peer.pc.close()
    } catch {}
    this.onChange()
  }

  closeAll() {
    clearTimeout(this.timer)
    for (const seat of [...this.peers.keys()]) this.close(seat)
    this.retry.clear()
  }
}

/** Phone side: answers the display's offer for this seat and mirrors inputs. */
export class DirectPeer {
  private pc?: RTCPeerConnection
  private dc?: RTCDataChannel
  private id = ''
  private seat = -1
  private outbox: Outbox
  constructor(send: (msg: Signal) => void) {
    this.outbox = new Outbox(send)
  }

  get open() {
    return this.dc?.readyState === 'open'
  }

  /** `seat` is this phone's current seat. Offers for any other seat are ignored. */
  signal(msg: Signal, seat: number | null) {
    const RTC = rtc()
    if (!RTC || seat === null || msg.seat !== seat || typeof msg.id !== 'string' || !ID.test(msg.id)) return
    if (typeof msg.sdp === 'string') {
      if (msg.id === this.id) return
      this.close()
      this.offer(RTC, msg.seat, msg.id, msg.sdp)
      return
    }
    const c = candidate(msg)
    // Signals arrive in relay order, so the offer always precedes these.
    if (c && msg.id === this.id && this.pc) this.pc.addIceCandidate(c).catch(() => {})
  }

  private offer(RTC: typeof RTCPeerConnection, seat: number, id: string, sdp: string) {
    let pc: RTCPeerConnection
    try {
      pc = new RTC(iceConfig)
    } catch {
      return
    }
    this.pc = pc
    this.id = id
    this.seat = seat
    const live = () => this.pc === pc
    let sdpSent = false
    const early: RTCIceCandidateInit[] = []
    pc.onicecandidate = (e) => {
      if (!live() || !e.candidate?.candidate) return
      if (sdpSent) this.outbox.push({ type: 'signal', seat, id, candidate: plain(e.candidate) })
      else early.push(plain(e.candidate))
    }
    pc.ondatachannel = (e) => {
      // Exactly one application channel, as offered by the display.
      if (!live() || this.dc || e.channel.label !== LABEL) return e.channel.close()
      this.dc = e.channel
      e.channel.onclose = () => {
        if (this.dc === e.channel) this.close()
      }
    }
    pc.onconnectionstatechange = () => {
      if (live() && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) this.close()
    }
    void (async () => {
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp })
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        if (!live() || !answer.sdp) return
        this.outbox.push({ type: 'signal', seat, id, sdp: answer.sdp })
        sdpSent = true
        for (const c of early.splice(0)) this.outbox.push({ type: 'signal', seat, id, candidate: c })
      } catch {
        if (live()) this.close()
      }
    })()
  }

  /** Mirror a sequenced input. The relay copy is always sent as well. */
  send(msg: ClientMessage, seat: number | null) {
    const dc = this.dc
    if (seat !== this.seat || dc?.readyState !== 'open' || dc.bufferedAmount > 4096) return false
    try {
      dc.send(JSON.stringify(msg))
      return true
    } catch {
      return false
    }
  }

  close() {
    const { pc, dc } = this
    this.pc = this.dc = undefined
    if (this.id) this.outbox.drop(this.id)
    this.id = ''
    this.seat = -1
    try {
      dc?.close()
      pc?.close()
    } catch {}
  }
}

import type { ClientMessage, ServerMessage, Room, RacketPose } from '../server/protocol'

type Session = { code: string; token: string }
export class Link {
  private ws?: WebSocket
  private last?: Session
  private ended = false
  private failures = 0
  private offset = 0
  private best = Infinity
  // Sequence numbers start from the wall clock, so a reloaded page always
  // continues above its previous stream and the display can deduplicate
  // copies of one input arriving over both the relay and a direct channel.
  private seq = Date.now()
  private timer = 0
  private received = 0
  private joining = false
  private readonly key: string
  online = false
  /** The relay can forward WebRTC signalling for a direct input channel. */
  direct = false
  /** Receives each sequenced input after it is queued on the relay. */
  mirror: (msg: ClientMessage) => void = () => {}
  room?: Room
  seat: number | null = null
  origin = ''
  onMessage: (message: ServerMessage) => void = () => {}
  onStatus: () => void = () => {}
  constructor(private code?: string) {
    this.key = code ? 'rr-join-' + code : 'rr-host'
    try {
      this.last = JSON.parse(sessionStorage.getItem(this.key) ?? 'null') ?? undefined
    } catch {}
  }
  private save(session?: Session) {
    this.last = session
    try {
      if (session) sessionStorage.setItem(this.key, JSON.stringify(session))
      else sessionStorage.removeItem(this.key)
    } catch {}
  }
  start() {
    if (this.ended) return
    const socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
    this.ws = socket
    this.best = Infinity
    this.joining = true
    socket.onopen = () => {
      this.received = performance.now()
      this.ping()
      this.send(this.last ? { type: 'resume', ...this.last } : this.fresh())
      for (const delay of [330, 980, 2400])
        setTimeout(() => {
          if (this.ws === socket) this.ping()
        }, delay)
      this.timer = window.setInterval(() => {
        if (performance.now() - this.received > 16500) socket.close()
        else this.ping()
      }, 4200)
    }
    socket.onmessage = (event) => {
      this.received = performance.now()
      const msg: ServerMessage = JSON.parse(event.data)
      if (msg.type === 'pong') {
        const rtt = this.received - msg.t
        if (rtt <= this.best + 5) {
          this.offset = msg.now - (msg.t + this.received) / 2
          this.best = rtt
        } else this.best += 1
        return
      }
      if (msg.type === 'error' && this.joining && this.last) {
        this.save()
        this.send(this.fresh())
        return
      }
      if (msg.type === 'ended') this.stop()
      if (msg.type === 'welcome') {
        this.origin = msg.joinOrigin || location.origin
        this.save({ code: msg.room.code, token: msg.token })
        this.failures = 0
        this.online = true
        this.joining = false
        this.direct = msg.direct === true
      }
      if (msg.type === 'welcome' || msg.type === 'room') {
        this.room = msg.room
        this.seat = msg.seat
      }
      this.onMessage(msg)
    }
    socket.onclose = () => {
      clearInterval(this.timer)
      this.online = false
      if (this.ended) return
      this.onStatus()
      setTimeout(() => this.start(), Math.min(5000, 450 * 2 ** this.failures++))
    }
  }
  private fresh(): ClientMessage {
    return this.code ? { type: 'join', code: this.code } : { type: 'create', mode: 'doubles' }
  }
  ping() {
    this.send({ type: 'ping', t: performance.now() })
  }
  now() {
    return this.best === Infinity ? Date.now() : performance.now() + this.offset
  }
  swing(power: number) {
    if (!this.online) return
    const msg: ClientMessage = { type: 'swing', seq: ++this.seq, at: this.now(), power }
    this.send(msg)
    this.mirror(msg)
  }
  pose(pose: RacketPose | null, sampledAt = performance.now()) {
    if (!this.online) return
    const age = Math.max(0, performance.now() - sampledAt)
    const msg: ClientMessage = { type: 'pose', seq: ++this.seq, at: this.now() - age, pose }
    this.send(msg)
    this.mirror(msg)
  }
  send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }
  stop() {
    this.ended = true
    this.save()
    clearInterval(this.timer)
    this.ws?.close()
  }
  leave() {
    this.send({ type: 'leave' })
    this.stop()
  }
}

import { DurableObject } from 'cloudflare:workers'
import { createRooms } from '../server/rooms.ts'
import { serveVideo } from './video.ts'

interface Env {
  ASSETS: Fetcher
  COURTS: DurableObjectNamespace<CourtRelay>
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
    if (url.pathname === '/health') return Response.json({ ok: true })
    if (url.pathname === '/brand/synapze.mp4' || url.pathname === '/brand/synapze.webm')
      return env.ASSETS.fetch(request).then((asset) => serveVideo(request, asset))
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return new Response('WebSocket required', { status: 426 })
      const origin = request.headers.get('Origin')
      if (origin && origin !== url.origin) return new Response('Invalid origin', { status: 403 })
      // The room code arrives after the handshake. All displays and phones
      // must reach the same room registry, even from different networks.
      return env.COURTS.getByName('rooms', { locationHint: 'apac' }).fetch(request)
    }
    // Static assets are served directly. The game and controller share the
    // same bundle. Leave the room code in the browser's address bar.
    if (/^\/(?:play|join)\/?$/.test(url.pathname))
      return env.ASSETS.fetch(new Request(new URL('/', url), request))
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

// Rooms are short-lived. Preserve the Node relay's reconnect window without
// persisting seat tokens, controller samples or scores to disk.
export class CourtRelay extends DurableObject<Env> {
  private readonly rooms = createRooms()
  private readonly sockets = new Map<WebSocket, number>()
  private timer?: ReturnType<typeof setInterval>
  private readonly encoder = new TextEncoder()

  fetch(request: Request) {
    if (this.sockets.size >= 1024) return new Response('Court server busy', { status: 503 })
    if (!this.sockets.size) this.rooms.sweep()
    const [client, socket] = Object.values(new WebSocketPair())
    socket.accept()
    this.sockets.set(socket, Date.now())
    const connection = this.rooms.connect(
      {
        send: (data) => {
          if (socket.readyState === WebSocket.OPEN) socket.send(data)
        },
        close: (code, reason) => socket.close(code, reason),
      },
      request.headers.get('CF-Connecting-IP') ?? '',
      '',
    )
    const disconnect = () => {
      if (!this.sockets.delete(socket)) return
      connection.close()
      if (!this.sockets.size) {
        clearInterval(this.timer)
        this.timer = undefined
      }
    }
    socket.addEventListener('close', disconnect)
    socket.addEventListener('error', disconnect)
    socket.addEventListener('message', ({ data }) => {
      if (!this.sockets.has(socket)) return
      if (typeof data !== 'string' || data.length > 2048 || this.encoder.encode(data).length > 2048) {
        socket.close(1008, 'Invalid message size or type')
        disconnect()
        return
      }
      this.sockets.set(socket, Date.now())
      connection.message(data)
    })
    this.timer ??= setInterval(() => {
      // Both clients send a clock sync every 4.2 seconds, even in the lobby.
      const now = Date.now()
      for (const [peer, last] of this.sockets) {
        if (now - last > 45_000 && peer.readyState === WebSocket.OPEN) peer.close(1001, 'Connection idle')
      }
      this.rooms.sweep()
    }, 15_000)
    return new Response(null, { status: 101, webSocket: client })
  }
}

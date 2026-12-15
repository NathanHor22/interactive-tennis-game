import type { IncomingMessage, Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import { WebSocket, WebSocketServer } from 'ws'
import { createRooms } from './rooms.ts'

export interface RelayOptions {
  joinOrigin?: string
  heartbeatMs?: number
  reconnectMs?: number
  idleMs?: number
}

/** A localhost QR must refer to the display's LAN IP rather than the handset itself. */
function advertisedOrigin(request: IncomingMessage, override?: string) {
  if (override) return override
  const url = URL.parse(request.headers.origin ?? 'http://' + request.headers.host)
  if (!url || !['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname)) return ''
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n?.family === 'IPv4' && !n.internal)
  const ip =
    ips.find((n) => n?.address.startsWith('192.168.')) ??
    ips.find((n) => n?.address.startsWith('10.')) ??
    ips.find((n) => /^172\.(1[6-9]|2\d|3[01])\./.test(n?.address ?? ''))
  if (!ip) return ''
  url.hostname = ip.address
  return url.origin
}

/** The room server also carries inputs when a direct data channel is unavailable. */
export function attachRelay(server: Server, opts: RelayOptions = {}) {
  // A quick tunnel learns its public origin after the local port is bound.
  const override = () => (opts.joinOrigin ? new URL(opts.joinOrigin).origin : undefined)
  const rooms = createRooms(opts)
  const pending = new WeakSet<WebSocket>()
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 2048,
    perMessageDeflate: false,
    verifyClient: ({ req }: { req: IncomingMessage }) => {
      if (wss.clients.size >= 1024) return false
      const origin = req.headers.origin
      if (!origin) return true // native clients and local test harnesses
      const u = URL.parse(origin)
      return (
        !!u &&
        ['http:', 'https:'].includes(u.protocol) &&
        (u.host === req.headers.host?.toLowerCase() || u.origin === override())
      )
    },
  })

  const timer = setInterval(() => {
    rooms.sweep()
    for (const ws of wss.clients) {
      if (pending.has(ws)) {
        ws.terminate()
        continue
      }
      if (ws.readyState === WebSocket.OPEN) {
        pending.add(ws)
        ws.ping()
      }
    }
  }, opts.heartbeatMs ?? 15_000)
  timer.unref()
  wss.on('close', () => clearInterval(timer))

  wss.on('connection', (ws, request) => {
    const ip = request.socket.remoteAddress ?? ''
    const connection = rooms.connect(
      {
        send(data) {
          if (ws.readyState !== WebSocket.OPEN) return
          // A client that cannot read its queue should reconnect for a fresh snapshot.
          if (ws.bufferedAmount > 131072) return ws.terminate()
          ws.send(data)
        },
        close: (code, reason) => ws.close(code, reason),
      },
      ip,
      advertisedOrigin(request, override()),
    )
    ws.on('pong', () => pending.delete(ws))
    ws.on('error', () => ws.terminate())
    ws.on('message', (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (binary) return ws.close(1008, 'Invalid message rate or type')
      connection.message(raw.toString())
    })
    ws.on('close', connection.close)
  })
  return wss
}

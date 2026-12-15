import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attachRelay, type RelayOptions } from './relay.ts'

const defaultRoot = fileURLToPath(new URL('../dist', import.meta.url))
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
}

export function createGameServer(options: RelayOptions & { distDir?: string | null } = {}) {
  const root = options.distDir === null ? null : resolve(options.distDir ?? defaultRoot)
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    let path: string
    try {
      path = decodeURIComponent(new URL(req.url!, 'http://localhost').pathname)
    } catch {
      res.writeHead(400).end()
      return
    }
    if (path === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}')
      return
    }
    if (/^\/(?:join\/?|play\/?)?$/.test(path)) path = '/index.html'
    const mime = types[extname(path)]
    if (
      !root ||
      !mime ||
      /[\\:\0]/.test(path) ||
      path.split('/').some((segment) => segment.startsWith('.'))
    ) {
      res.writeHead(404).end()
      return
    }
    try {
      // Keep symlinks and encoded traversal outside the served tree.
      const file = await realpath(resolve(root, '.' + path))
      if (!file.startsWith(root + sep)) {
        res.writeHead(404).end()
        return
      }
      const info = await stat(file)
      if (!info.isFile()) {
        res.writeHead(404).end()
        return
      }
      // Safari probes an MP4 with a short range before requesting the film.
      let range: { start: number; end: number } | undefined
      if (mime.startsWith('video/')) {
        res.setHeader('Accept-Ranges', 'bytes')
        const bytes = req.method === 'GET' && req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
        if (bytes && (bytes[1] || bytes[2])) {
          const start = bytes[1] ? Number(bytes[1]) : Math.max(0, info.size - Number(bytes[2]))
          const end = bytes[1] && bytes[2] ? Math.min(Number(bytes[2]), info.size - 1) : info.size - 1
          if (start > end) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + info.size }).end()
            return
          }
          res.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`)
          range = { start, end }
        }
      }
      res.writeHead(range ? 206 : 200, {
        'Content-Type': mime,
        'Content-Length': range ? range.end - range.start + 1 : info.size,
        'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      const stream = createReadStream(file, range)
      stream.on('error', () => res.destroy())
      res.on('close', () => stream.destroy())
      stream.pipe(res)
    } catch {
      res.writeHead(404).end()
    }
  })
  attachRelay(server, options)
  return server
}

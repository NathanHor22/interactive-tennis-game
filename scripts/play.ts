import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { bin, install } from 'cloudflared'
import { createGameServer } from '../server/app.ts'

const port = Number(process.env.PORT || 3000)
const display = `http://127.0.0.1:${port}`
let joinOrigin: string | undefined

async function start() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port.')
  if (process.env.JOIN_ORIGIN) {
    const url = new URL(process.env.JOIN_ORIGIN)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Use an HTTP(S) JOIN_ORIGIN.')
    joinOrigin = url.origin
  }
  // Reserve the port before installing or opening a tunnel. Never expose an unrelated local service.
  const server = createGameServer({
    get joinOrigin() {
      return joinOrigin
    },
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  if (!joinOrigin) {
    console.log('Starting a temporary public HTTPS link for phone controllers…')
    await install(bin, {})
    const child = spawn(bin, ['tunnel', '--url', display, '--no-autoupdate'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    process.once('exit', () => {
      if (child.exitCode === null) child.kill()
    })
    process.once('SIGINT', () => process.exit(0))
    process.once('SIGTERM', () => process.exit(0))

    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error('Timed out waiting for the public link. Check your connection and retry.')),
        60_000,
      )
      let output = ''
      const watch = (chunk: Buffer) => {
        output = (output + chunk.toString()).slice(-8192)
        const origin = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i)?.[0]
        if (origin) {
          joinOrigin = origin
          clearTimeout(deadline)
          child.stdout.off('data', watch)
          child.stderr.off('data', watch)
          resolve()
        }
      }
      child.stdout.on('data', watch)
      child.stderr.on('data', watch)
      child.on('error', reject)
      child.on('exit', () => {
        if (!joinOrigin) reject(new Error('Could not establish the tunnel. ' + output.slice(-750)))
        else {
          console.error('The public tunnel stopped. Restart the game to reconnect phones.')
          process.exit(1)
        }
      })
    })
  }
  console.log(
    `Open the court at ${display}\nPhone join page: ${joinOrigin}/join\nLeave this terminal running. Press Ctrl+C to stop.`,
  )
}

start().catch((error) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Stop the old server or choose a different PORT.`
      : error.message,
  )
  process.exit(1)
})

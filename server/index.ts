import { createGameServer } from './app.ts'

const dev = process.argv.includes('--dev')
const port = dev ? 8787 : Number(process.env.PORT || 3000)
const joinOrigin = process.env.JOIN_ORIGIN ? new URL(process.env.JOIN_ORIGIN).origin : undefined
const server = createGameServer({ distDir: dev ? null : undefined, joinOrigin })
server.listen(port, dev ? '127.0.0.1' : process.env.HOST || '0.0.0.0', () => {
  console.log(dev ? 'Tennis relay listening on port 8787' : `Rally Rush at http://localhost:${port}`)
})

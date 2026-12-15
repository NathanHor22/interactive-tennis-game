import { mediaRange } from '../server/media.ts'

// The static asset binding can return the entire file for a two-byte probe.
// Stream normal playback straight through and only slice partial requests.
export async function serveVideo(request: Request, asset: Response) {
  if (asset.status !== 200) return asset
  const headers = new Headers(asset.headers)
  headers.set('Accept-Ranges', 'bytes')
  const range = request.headers.get('Range')
  if (!range || request.method !== 'GET') return new Response(asset.body, { headers })

  const buffered = headers.has('Content-Length') ? undefined : await asset.arrayBuffer()
  const size = buffered?.byteLength ?? Number(headers.get('Content-Length'))
  const bytes = mediaRange(range, size)
  if (!bytes) return new Response(buffered ?? asset.body, { headers })
  if (bytes === 'unsatisfiable') {
    if (!buffered) await asset.body?.cancel()
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  }
  const { start, end } = bytes
  const length = end - start + 1
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  headers.set('Content-Length', String(length))
  const body =
    length === size
      ? (buffered ?? asset.body)
      : (buffered ?? (await asset.arrayBuffer())).slice(start, end + 1)
  return new Response(body, { status: 206, headers })
}

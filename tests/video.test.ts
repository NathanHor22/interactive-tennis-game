import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { serveVideo } from '../worker/video.ts'

test('the Worker answers a media probe even if the asset binding ignores Range', async () => {
  for (const knownLength of [true, false]) {
    const asset = () => {
      const headers = new Headers({ 'Content-Type': 'video/mp4' })
      if (knownLength) headers.set('Content-Length', '6')
      return new Response('abcdef', { headers })
    }
    const get = (range: string) =>
      serveVideo(new Request('https://example.org/brand/synapze.mp4', { headers: { range } }), asset())
    for (const [range, contentRange, data] of [
      ['bytes=0-1', 'bytes 0-1/6', 'ab'],
      ['bytes=0-', 'bytes 0-5/6', 'abcdef'],
      ['bytes=2-9', 'bytes 2-5/6', 'cdef'],
      ['bytes=-1', 'bytes 5-5/6', 'f'],
    ]) {
      const partial = await get(range)
      assert.equal(partial.status, 206)
      assert.equal(partial.headers.get('content-range'), contentRange)
      assert.equal(partial.headers.get('content-type'), 'video/mp4')
      assert.equal(await partial.text(), data)
    }
    assert.equal((await get('bytes=6-')).status, 416)
    assert.equal((await get('other')).status, 200)
  }
})

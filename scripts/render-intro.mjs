// Render the deterministic studio animation with the same canvas API used in
// Chrome. Requires a current FFmpeg and either Chrome or Playwright Chromium.
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { studio } from '../art/intro.mjs'

const stills = process.argv.includes('--stills')
const browser = await chromium.launch({
  channel: existsSync(chromium.executablePath()) ? undefined : 'chrome',
  args: ['--disable-gpu'],
})
const rate = 60
const logo = 'data:image/png;base64,' + readFileSync('public/brand/synapze-logo.png').toString('base64')
try {
  const page = await browser.newPage()
  await page.setContent('<canvas width="1920" height="1080"></canvas>')
  await page.addScriptTag({ content: 'window.studio = ' + studio.toString() })
  await page.evaluate(async (src) => {
    window.paint = await window.studio(document.querySelector('canvas'), src)
  }, logo)
  async function frame(t) {
    const encoded = await page.evaluate((time) => {
      window.paint(time)
      return document.querySelector('canvas').toDataURL('image/jpeg', 0.986).split(',')[1]
    }, t)
    return Buffer.from(encoded, 'base64')
  }
  if (stills) {
    mkdirSync('test-results', { recursive: true })
    for (const ms of [215, 460, 710, 935, 1250, 1660, 1900, 2500])
      writeFileSync('test-results/ident-' + ms + '.jpg', await frame(ms / 1000))
  } else {
    const color = [
      '-vf',
      'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-colorspace',
      'bt709',
    ]
    const encoder = spawn(
      process.env.FFMPEG || 'ffmpeg',
      [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(rate),
        '-vcodec',
        'mjpeg',
        '-i',
        'pipe:0',
        '-i',
        'art/ident.m4a',
        '-c:v',
        'libx264',
        '-crf',
        '20',
        '-preset',
        'slow',
        '-refs',
        '4',
        '-level:v',
        '4.2',
        ...color,
        '-movflags',
        '+faststart',
        '-c:a',
        'copy',
        'public/brand/synapze.mp4',
        '-c:v',
        'libvpx-vp9',
        '-b:v',
        '0',
        '-crf',
        '26',
        '-row-mt',
        '1',
        '-cpu-used',
        '3',
        ...color,
        '-c:a',
        'libopus',
        '-b:a',
        '128k',
        'public/brand/synapze.webm',
      ],
      { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] },
    )
    const done = once(encoder, 'close')
    try {
      for (let i = 0; i < rate * 3.5; i++) {
        if (!encoder.stdin.write(await frame(i / rate))) await once(encoder.stdin, 'drain')
      }
    } finally {
      encoder.stdin.end()
    }
    if ((await done)[0] !== 0) throw new Error('FFmpeg failed to render the startup')
  }
} finally {
  await browser.close()
}

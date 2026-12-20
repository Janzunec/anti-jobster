import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'

// The suite uses a local anonymous workspace with synthetic job responses.
const port = Number(process.env.TEST_PORT || 3210)
const live = process.argv.includes('--production')
const url = live ? 'https://anti-jobster.vercel.app' : 'http://localhost:' + port
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const errors = []
const jobs = ['Figma', 'Linear', 'Vercel', 'Airbnb'].map((company, n) => ({
  id: 'fixture-' + n,
  title: 'Product Designer ' + n,
  company,
  url: 'https://example.org/jobs/' + n,
  source: 'Test fixture',
  posted: null,
  location: 'New York',
  salary: '$120k – $160k',
  skills: ['Prototyping'],
  type: 'Full-time',
  mode: 'Remote',
  department: 'Design',
  summary: 'Create tools with a small team of engineers, designers and researchers.',
}))

async function open({ reduced = false, touch = false, offline = false } = {}) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    hasTouch: touch,
    isMobile: touch,
  })
  page.on('pageerror', (e) => errors.push(e.message))
  if (!live)
    await page.route('**/api/jobs*', (route) => {
      const id = new URL(route.request().url()).searchParams.get('id')
      return route.fulfill({
        json: id
          ? { ...jobs.find((j) => j.id === id), description: 'Fixture' }
          : {
              jobs,
              sources: jobs.map(({ company }) => ({
                company,
                status: 'live',
                source: 'Fixture',
                count: 1,
              })),
            },
      })
    })
  await page.addInitScript((offline) => {
    window.triggers = []
    window.time = 0
    const Real = window.AudioContext
    // Each Cuelume cue connects its own master gain to one boosted output.
    // Count complete cues, not their individual noise and oscillator layers.
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (target, ...args) {
      if (this instanceof GainNode && target instanceof GainNode && target.gain.value > 5)
        window.triggers.push(Math.round(this.gain.value * 1000))
      return connect.call(this, target, ...args)
    }
    // Cuelume's real-time cleanup must wait until offline rendering completes.
    if (offline) AudioNode.prototype.disconnect = function () {}
    // Render the app's actual Web Audio graph on a deterministic timeline for the optional WAV.
    window.AudioContext = offline
      ? class extends OfflineAudioContext {
          constructor() {
            super(1, 48000 * 3, 48000)
            window.player = this
          }
          get currentTime() {
            return window.time
          }
          get state() {
            return 'running'
          }
          close() {
            return Promise.resolve()
          }
        }
      : class extends Real {
          constructor(options) {
            super(options)
            window.player = this
          }
        }
  }, offline)
  await page.goto(url)
  await page.locator('.jobCard').waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.evaluate(() => !!window.player), false, 'no context on load')
  return page
}

const read = (p) => p.evaluate(() => window.triggers.splice(0))
// Mech cue master gains in cuelume@0.2.8, scaled by the app's chosen levels.
const short = Math.round(0.964 * 0.48 * 1000),
  pass = Math.round(0.96 * 0.4 * 1000),
  save = Math.round(0.869 * 0.44 * 1000)
async function renderDemo(file) {
  const p = await open({ offline: true })
  const at = async (time, selector) => {
    await p.evaluate((t) => (window.time = t), time)
    await p.locator(selector).click({ delay: 20 })
  }
  // Separate down and up instants only for the mouse demonstration.
  for (const [time, selector] of [
    [0.15, '.details'],
    [0.54, 'dialog .round'],
    [0.87, '.filters'],
    [1.15, 'dialog .round'],
  ]) {
    const rect = await p.locator(selector).boundingBox()
    await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await p.evaluate((t) => (window.time = t), time)
    await p.mouse.down()
    await p.evaluate((t) => (window.time = t), time + 0.075)
    await p.mouse.up()
    await p.waitForTimeout(100)
  }
  await at(1.7, '.pass')
  await at(2.4, '.save')
  assert.deepEqual(await read(p), [...Array(4).fill(short), pass, save])
  const samples = await p.evaluate(async () =>
    Array.from((await window.player.startRendering()).getChannelData(0)),
  )
  const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
  assert.ok(peak > 0.01 && peak < 0.6)
  const data = Buffer.alloc(44 + samples.length * 2)
  data.write('RIFF', 0)
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(48000, 24)
  data.writeUInt32LE(96000, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(data.length - 44, 40)
  samples.forEach((v, i) => data.writeInt16LE(Math.round(v * 32767), 44 + i * 2))
  await writeFile(file, data)
  console.log('Rendered app cues, 48 kHz mono, peak', peak)
  await p.close()
}

try {
  const p = await open()
  const toggle = p.getByRole('button', { name: 'Sound effects' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await p.locator('.filters').click()
  assert.deepEqual(await read(p), [short])
  await expect.poll(() => p.evaluate(() => window.player?.state)).toBe('running')
  await p.locator('dialog input').first().press('ArrowRight')
  assert.deepEqual(await read(p), [])
  await p.keyboard.press('Escape')
  const box = await p.locator('.jobCard').boundingBox()
  await p.mouse.move(box.x + 86, box.y + 94)
  await p.mouse.down()
  await p.mouse.move(box.x + 115, box.y + 94, { steps: 5 })
  await p.mouse.up()
  assert.deepEqual(await read(p), [], 'short drag')
  await p.locator('.pass').click()
  await p.keyboard.press('z')
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('ArrowLeft')
  assert.deepEqual(await read(p), [pass, short, save, pass])
  await p.keyboard.press('ArrowUp')
  await p.locator('dialog .modalFoot button').click()
  assert.deepEqual(await read(p), [short, save], 'single save from details')
  await toggle.click()
  await p.keyboard.press('ArrowLeft')
  await p.locator('.undo').click()
  assert.deepEqual(await read(p), [])
  await p.reload()
  await p.locator('.jobCard').waitFor()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await p.locator('.save').click()
  assert.equal(await p.evaluate(() => !!window.player), false)
  await toggle.press('Enter')
  assert.deepEqual(await read(p), [short])
  await p.close()
  console.log('Mouse, keyboard, dialogs, canceled drag, mute and reload passed')

  const m = await open({ reduced: true, touch: true })
  const sw = m.locator('.soundSwitch')
  await expect(sw).toHaveAttribute('aria-pressed', 'false')
  await m.locator('.pass').tap()
  assert.deepEqual(await read(m), [])
  await sw.tap()
  await m.reload()
  await m.locator('.jobCard').waitFor()
  await expect(sw).toHaveAttribute('aria-pressed', 'true')
  await m.locator('.details').tap()
  await m.locator('dialog .round').tap()
  assert.deepEqual(await read(m), [short, short])
  const cdp = await m.context().newCDPSession(m)
  const touch = (type, x) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y: 350 }] : [] })
  for (const end of ['touchCancel', 'touchEnd']) {
    await touch('touchStart', 110)
    for (let x = 120; x <= 280; x += 20) await touch('touchMove', x)
    await touch(end)
    assert.deepEqual(await read(m), end === 'touchEnd' ? [save] : [])
  }
  await m.locator('.filters').tap()
  await m.locator('dialog .chip').first().tap()
  await m.locator('dialog .yellow').tap()
  for (const width of [320, 360, 375, 390, 430, 560, 561, 768, 881, 1024, 1440]) {
    await m.setViewportSize({ width, height: 844 })
    await expect(sw).toBeInViewport({ ratio: 1 })
    const fits = await m.evaluate(() => {
      const header = document.querySelector('header')
      const left = header.querySelector(innerWidth <= 880 ? '.brand' : 'h1').getBoundingClientRect()
      const right = header.querySelector('.tools').getBoundingClientRect()
      return (
        left.right <= right.left &&
        right.right <= innerWidth &&
        header.scrollWidth === innerWidth - header.offsetLeft
      )
    })
    assert.ok(fits, 'header at ' + width)
  }
  await m.close()
  console.log('Touch, reduced motion, explicit opt-in, filter count and 11 header widths passed')
  if (!live && process.argv[2]) await renderDemo(process.argv[2])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

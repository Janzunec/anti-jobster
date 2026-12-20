// CHROME_CHANNEL=chrome node tests/motion.mjs (start Next on port 3213 first)
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const url = process.argv.includes('--production')
  ? 'https://anti-jobster.vercel.app'
  : 'http://localhost:' + (process.env.TEST_PORT || 3213)
const errors = []
async function check(width, height, touch) {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(url)
  const card = page.locator('.jobCard')
  const flight = page.locator('[data-flight]')
  const id = () => card.getAttribute('data-id')
  const saved = page.locator('nav b')
  await card.waitFor({ timeout: 30000 })
  await page.evaluate(() => document.fonts.ready)
  const click = (selector) => (touch ? page.locator(selector).tap() : page.locator(selector).click())
  const key = (k) => page.keyboard.press(k)
  const first = await id()
  await page.evaluate(() => {
    // Observe real painted positions on successive frames, including a frame
    // where the outgoing card is entirely outside the viewport.
    window.flights = []
    new MutationObserver(() => {
      for (const node of document.querySelectorAll('[data-flight]')) {
        if (window.flights.some((row) => row.element === node)) continue
        const run = {
          element: node,
          title: node.querySelector('h2').textContent,
          id: node.dataset.flight,
          swipe: node.dataset.swipe,
          ready:
            node.parentElement === document.body &&
            node.inert &&
            node.getAttribute('aria-hidden') === 'true',
          frames: [],
        }
        window.flights.push(run)
        function sample() {
          if (!node.isConnected) return
          const box = node.getBoundingClientRect()
          const front = document.querySelector('.jobCard')
          const style = getComputedStyle(node)
          const matrix = new DOMMatrixReadOnly(style.transform)
          run.frames.push({
            left: box.left,
            right: box.right,
            x: matrix.e,
            rotation: matrix.b,
            opacity: style.opacity,
            next: front?.dataset.id,
            scale: front ? getComputedStyle(front).scale : 'none',
            intact: node.querySelector('h2').textContent === run.title,
            position: style.position,
            clickable: style.pointerEvents !== 'none',
          })
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      }
    }).observe(document.body, { childList: true })
  })

  async function inspect(trigger, save, name) {
    const title = await card.locator('h2').textContent()
    assert.equal(await id(), first)
    await trigger()
    await expect(card).not.toHaveAttribute('data-id', first)
    if (save) await expect(saved).toHaveText('1')
    else await expect(saved).toHaveCount(0)
    const next = await id()
    await expect(flight).toHaveCount(0)
    const run = await page.evaluate(() => {
      const { element, ...data } = window.flights.pop()
      return data
    })
    const { frames } = run
    assert.ok(run.ready)
    assert.equal(run.id, first)
    assert.equal(run.swipe, save ? 'save' : 'pass')
    assert.equal(run.title, title)
    assert.ok(frames.length >= 4)
    assert.ok(
      frames.some((f) => f.next === next && Number(f.scale) < 1),
      'New card should ease into position',
    )
    assert.ok(
      frames.every((f) => f.opacity === '1' && f.position === 'fixed' && !f.clickable && f.intact),
    )
    const sign = save ? 1 : -1
    const moving = frames.filter(
      (f) => f.x * sign > 10 && f.rotation * sign > 0.01 && f.right > 0 && f.left < width,
    )
    assert.ok(moving.length >= 2, 'Expected visible intermediate rotation and translation')
    assert.ok(moving.at(-1).x * sign > moving[0].x * sign + 50)
    assert.ok(
      frames.some((f) => (save ? f.left > width : f.right < 0)),
      'Flight cut short at the viewport edge',
    )
    console.log(
      width,
      name,
      frames.length,
      'frames,',
      moving.length,
      'visible in motion, exit at',
      Math.round(save ? frames.at(-1).left : frames.at(-1).right),
      'px',
    )
    await key('z')
    await expect(card).toHaveAttribute('data-id', first)
    await expect(saved).toHaveCount(0)
  }
  await inspect(() => click('.pass'), false, 'Pass')
  await inspect(() => click('.save'), true, 'Save')
  await inspect(() => key('ArrowLeft'), false, 'ArrowLeft')
  await inspect(() => key('ArrowRight'), true, 'ArrowRight')

  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    async function gesture(sign, cancel = false) {
      const send = (type, x) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ x, y: 350 }] })
      await send('touchStart', 195)
      for (let i = 1; i <= 6; i++) await send('touchMove', 195 + sign * 22 * i)
      await send(cancel ? 'touchCancel' : 'touchEnd', null)
    }
    await gesture(1, true)
    await expect(card).toHaveAttribute('data-id', first)
    await expect(flight).toHaveCount(0)
    await inspect(() => gesture(-1), false, 'touch pass')
    await inspect(() => gesture(1), true, 'touch save')
  } else {
    const box = await card.boundingBox()
    await page.mouse.move(box.x + 155, box.y + 130)
    await page.mouse.down()
    await page.mouse.move(box.x + 170, box.y + 131, { steps: 5 })
    await page.mouse.up()
    await expect(card).toHaveAttribute('data-id', first)
    await expect(flight).toHaveCount(0)
    await expect(page.locator('dialog')).toHaveCount(0)
  }

  // Undo must synchronously clear outgoing copies, even mid-flight.
  await key('ArrowRight')
  await expect(flight).toHaveCount(1)
  await click('.undo')
  await expect(card).toHaveAttribute('data-id', first)
  await expect(flight).toHaveCount(0)
  await expect(saved).toHaveCount(0)
  await page.evaluate(() => {
    document.querySelector('.save').click()
    document.querySelector('.save').click()
  })
  await expect(saved).toHaveText('1')
  await key('z')
  await expect(card).toHaveAttribute('data-id', first)
  const ids = new Set()
  for (let i = 0; i < 8; i++) {
    ids.add(await id())
    await key(i % 2 ? 'ArrowLeft' : 'ArrowRight')
  }
  assert.equal(ids.size, 8)
  await expect(saved).toHaveText('4')
  await expect(flight).toHaveCount(0)
  for (let i = 0; i < 8; i++) await key('z')
  await expect(saved).toHaveCount(0)
  await expect(card).toHaveAttribute('data-id', first)
  await key('ArrowLeft')
  await expect(flight).toHaveCount(1)
  await flight.evaluate((node) => node.getAnimations().forEach((a) => a.cancel()))
  await expect(flight).toHaveCount(0)
  await key('z')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await click('.save')
  await expect(saved).toHaveText('1')
  await expect(card).not.toHaveAttribute('data-id', first)
  await expect(flight).toHaveCount(0)
  await key('z')
  await expect(card).toHaveAttribute('data-id', first)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  await page.close()
}
try {
  await check(1440, 940, false)
  await check(390, 844, true)
  assert.deepEqual(errors, [])
  console.log(
    'Passed both directions, physical exits, undo, rapid input, cancellation and reduced motion.',
  )
} finally {
  await browser.close()
}

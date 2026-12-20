import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const live = process.argv.includes('--production')
const url = live
  ? 'https://anti-jobster.vercel.app'
  : 'http://localhost:' + (process.env.TEST_PORT || 3210)
const errors = []
async function open(width, height, touch) {
  const p = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch })
  p.on('pageerror', (e) => errors.push(e.name))
  p.setDefaultTimeout(15000)
  await p.goto(url)
  await p.locator('.jobCard').waitFor()
  await p.evaluate(() => document.fonts.ready)
  return p
}
try {
  if (live) {
    // Anonymous checks only. Never submit the forms or follow application URLs.
    const guest = await browser.newPage()
    guest.setDefaultTimeout(15000)
    const result = await guest.request.get(url + '/api/health')
    assert.equal(result.status(), 200)
    assert.deepEqual(await result.json(), { auth: 'production', storage: 'ready' })
    for (const response of [
      await guest.request.get(url + '/api/setup'),
      await guest.request.post(url + '/api/setup', { data: {} }),
      await guest.request.post(url + '/api/network', { data: { kind: 'teams' } }),
      await guest.request.get(url + '/api/state'),
      await guest.request.patch(url + '/api/state', { data: {} }),
    ]) {
      assert.equal(response.status(), 401)
      assert.match(response.headers()['cache-control'], /private.*no-store/)
    }
    const catalog = await guest.request.get(url + '/api/jobs')
    assert.equal(catalog.status(), 200)
    const { jobs, sources } = await catalog.json()
    assert.ok(jobs.length > 0)
    assert.ok(jobs.every((j) => new URL(j.url).protocol === 'https:'))
    assert.equal(new Set(jobs.map((j) => j.id)).size, jobs.length)
    const details = await guest.request.get(url + '/api/jobs?id=' + encodeURIComponent(jobs[0].id))
    assert.equal(details.status(), 200)
    const job = await details.json()
    assert.equal(job.url, jobs[0].url)
    assert.ok(job.description?.length)
    console.log(
      jobs.length,
      'jobs from',
      sources.filter((s) => s.status === 'live').length,
      'live employer boards. Health, details and anonymous rejection passed.',
    )
    for (const path of ['/sign-in', '/sign-up']) {
      const form = await guest.goto(url + path)
      assert.equal(form.status(), 200)
      await guest
        .locator('input[type=email], input[name=identifier], input[name=emailAddress]')
        .first()
        .waitFor()
      assert.equal(await guest.getByText('Development mode').count(), 0)
      console.log(path, 'form loaded')
    }
    await guest.close()
  }
  const page = await open(1440, 940, false)
  const card = page.locator('.jobCard')
  const first = await card.getAttribute('data-id')
  const click = async (selector) => page.locator(selector).first().click()
  const key = (k) => page.keyboard.press(k)
  let feedRequests = 0
  page.on('request', (req) => {
    if (req.url() === url + '/api/jobs') feedRequests++
  })
  await key('ArrowUp')
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('dialog a')).toHaveAttribute('href', /^https:\/\//)
  await key('Escape')
  const box = await card.boundingBox()
  await page.mouse.move(box.x + 155, box.y + 105)
  await page.mouse.down()
  await page.mouse.move(box.x + 320, box.y + 120, { steps: 10 })
  await page.mouse.up()
  await expect(card).not.toHaveAttribute('data-id', first)
  await expect(page.locator('.mini')).toHaveCount(1)
  await click('.undo')
  await expect(card).toHaveAttribute('data-id', first)
  await expect(page.locator('.mini')).toHaveCount(0)
  await key('ArrowLeft')
  await expect(card).not.toHaveAttribute('data-id', first)
  await key('z')
  await expect(card).toHaveAttribute('data-id', first)
  await key('ArrowRight')
  await expect(page.locator('.mini')).toHaveCount(1)
  await key('z')
  console.log('Passed desktop pointer drag, details link, keyboard and undo')
  const samples = await page.evaluate(async () => {
    const times = []
    for (let i = 0; i < 80; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const id = document.querySelector('.jobCard').dataset.id
      const t = performance.now()
      document.querySelector(i % 6 === 0 ? '.save' : '.pass').click()
      await new Promise((resolve) => requestAnimationFrame(resolve))
      if (document.querySelector('.jobCard').dataset.id === id)
        throw Error('Next job missing at animation frame')
      if (i >= 10) times.push(performance.now() - t)
    }
    return times.sort((a, b) => a - b)
  })
  assert.equal(feedRequests, 0)
  console.log('70 swipes, click to next animation-frame opportunity in ms, no new feed requests:', {
    median: samples[34],
    p95: samples[66],
    max: samples.at(-1),
  })
  await page.close()
  const mobile = await open(390, 844, true)
  const mobileCard = mobile.locator('.jobCard')
  const id = await mobileCard.getAttribute('data-id')
  const cdp = await mobile.context().newCDPSession(mobile)
  async function gesture(from, to) {
    const send = (type, x) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ x, y: 350 }] })
    await send('touchStart', from)
    for (let i = 1; i <= 8; i++) await send('touchMove', from + ((to - from) * i) / 8)
    await send('touchEnd', null)
  }
  await gesture(110, 280)
  await expect(mobileCard).not.toHaveAttribute('data-id', id)
  await expect(mobile.locator('nav b')).toHaveText('1')
  await mobile.locator('.undo').tap()
  await gesture(290, 110)
  await expect(mobileCard).not.toHaveAttribute('data-id', id)
  await expect(mobile.locator('nav b')).toHaveCount(0)
  await mobile.locator('.filters').tap()
  await mobile.locator('input[placeholder="Search jobs"]').fill('no-such-position-9999999')
  await mobile.locator('.modalFoot .yellow').tap()
  await expect(mobile.locator('.empty')).toBeVisible()
  await mobile.locator('.empty .yellow').tap()
  await expect(mobileCard).toBeVisible()
  for (const [width, height] of [
    [320, 600],
    [375, 667],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [1440, 900],
  ]) {
    await mobile.setViewportSize({ width, height })
    const data = await mobile.evaluate(() => ({
      total: document.documentElement.scrollWidth,
      bottom: document.querySelector('.actions').getBoundingClientRect().bottom,
      limit: innerWidth <= 880 ? document.querySelector('nav').getBoundingClientRect().top : innerHeight,
    }))
    assert.equal(data.total, width)
    assert.ok(data.bottom <= data.limit + 1, JSON.stringify({ width, height, ...data }))
  }
  assert.deepEqual(errors, [])
  console.log('Passed touch save, pass, undo, empty search and resets, 8 viewport checks')
} finally {
  await browser.close()
}

// Anonymous read-only smoke. No applications, contact, or signed-in user.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const live = process.argv.includes('--production')
const host = live ? 'https://anti-jobster.vercel.app' : 'http://localhost:3211'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const button = (el, name) => el.getByRole('button', { name, exact: true })
try {
  const { jobs, sources } = await (await fetch(host + '/api/jobs')).json()
  const direct = jobs.filter((j) => j.teamId)
  console.log(
    'Live sources',
    sources.filter((s) => s.status === 'live' && s.source !== 'Anti-Jobster').length,
    'External roles',
    jobs.length - direct.length,
    'Direct roles',
    direct.length,
    'Verified direct roles',
    direct.filter((j) => j.verified).length,
  )
  for (const kind of ['myContacts', 'visibility', 'teams', 'candidates', 'outreach', 'apply']) {
    const res = await fetch(host + '/api/network', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind }),
    })
    assert.equal(res.status, 401)
    assert.match(res.headers.get('cache-control'), /private.*no-store/)
  }
  for (const [width, height] of [
    [1440, 940],
    [390, 844],
    [320, 676],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      isMobile: width < 500,
      hasTouch: width < 500,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.name))
    p.setDefaultTimeout(18000)
    await p.goto(host)
    const dialog = p.getByRole('dialog')
    await button(p, 'Details').click()
    await expect(dialog.getByText(/comes from an employer feed/)).toBeVisible()
    await expect(dialog.getByRole('link', { name: /apply/i })).toHaveAttribute('href', /^https:/)
    if (direct.length) {
      await button(dialog, 'Browse jobs with messaging').click()
      await expect(p.getByRole('dialog', { name: 'Direct jobs' })).toBeVisible()
      await dialog.locator('.rowPrimary').first().click()
      await expect(button(dialog, 'Message team')).toBeVisible()
      await expect(button(dialog, 'Apply')).toBeVisible()
      await button(dialog, 'Close').click()
      await button(p, 'Direct posts').click()
      const card = p.locator('.jobCard')
      await expect(button(card, 'Message')).toBeVisible()
      await expect(button(card, 'Apply')).toBeVisible()
      await expect
        .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width)
      const box = await button(card, 'Message').boundingBox()
      if (width > 350) assert.ok(box.y + box.height < height, 'Message below fold')
      await button(card, 'Message').click()
      await expect(dialog.getByText('Sign in to message the team')).toBeVisible()
      await expect(button(dialog, 'Sign in')).toBeVisible()
      await button(dialog, 'Close').click()
      await button(p, 'Save').click()
      await p.locator('nav').getByText('Saved', { exact: true }).click()
      const row = p.locator('.rowContact')
      await expect(button(row, 'Message')).toBeVisible()
      await button(row, 'Apply').click()
      await expect(dialog.getByText('Sign in to apply')).toBeVisible()
      await expect(button(dialog, 'Create account')).toBeVisible()
      await button(dialog, 'Close').click()
      await expect.poll(() => p.evaluate(() => sessionStorage.getItem('aj-intent'))).toBeNull()
    } else await button(dialog, 'Close').click()
    assert.equal(errors.length, 0)
    await p.close()
    console.log(
      width,
      'px. External handoff and layout passed.',
      direct.length ? 'Direct job, card, save, and sign-in entry passed.' : 'No published direct jobs.',
    )
  }
} finally {
  await browser.close()
}

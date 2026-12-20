// Start Next.js on localhost:3213 and run node tests/promo.mjs.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const url = process.argv.includes('--production')
  ? 'https://anti-jobster.vercel.app/promo'
  : 'http://localhost:' + (process.env.TEST_PORT || 3213) + '/promo'
try {
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 600,
      isMobile: width < 600,
      reducedMotion: width === 320 ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const response = await page.goto(url)
    assert.equal(response.status(), 200)
    await page.evaluate(() => document.fonts.ready)
    const checkWidth = async () =>
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
      )
    await checkWidth()
    await expect(page.getByText('Asian Lives Matter')).toBeVisible()
    if (width === 320)
      assert.equal(
        await page.locator('.sky').evaluate((el) => el.getAnimations({ subtree: true }).length),
        0,
      )
    const input = page.getByLabel('Promo code')
    await input.press('Enter')
    await expect(page.locator('#code-error')).toContainText('Enter a promo code')
    await input.fill('not a code')
    await page.getByRole('button', { name: 'Unlock free kit' }).click()
    await expect(page.locator('#code-error')).toContainText('didn’t match')
    await expect(page.locator('textarea')).toHaveCount(0)
    await input.fill(width === 1440 ? 'ASIANLIVES' : '  aSianLives  ')
    await input.press('Enter')
    await expect(page.getByText('Kit unlocked')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Interview prep kit' })).toBeFocused()
    await checkWidth()
    const answers = ['Situation', 'Task', 'Action', 'Result']
    for (const name of answers)
      await page
        .getByRole('textbox', { name: new RegExp(name) })
        .fill('My answer for ' + name + ' & <safe>\nAnother line.')
    if (width === 390) {
      await page.getByRole('button', { name: 'Start' }).click()
      await expect(page.getByRole('timer')).toContainText('1:29')
      await page.getByRole('button', { name: 'Pause' }).click()
      await page.getByRole('button', { name: 'Resume' }).click()
      await page.getByRole('button', { name: 'Reset timer' }).click()
      await expect(page.getByRole('timer')).toContainText('1:30')
    }
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download kit' }).click()
    const download = await downloading
    assert.equal(download.suggestedFilename(), 'anti-jobster-interview-kit.txt')
    const content = await readFile(await download.path(), 'utf8')
    for (const name of answers)
      assert.ok(content.includes('My answer for ' + name + ' & <safe>\nAnother line.'))
    for (const section of ['Practice prompts', 'Fictional example', 'Subject: Thank you'])
      assert.ok(content.includes(section))
    await page.evaluate(() => {
      window.print = () => {
        window.printCalled = true
      }
    })
    await page.getByRole('button', { name: 'Print' }).click()
    assert.equal(await page.evaluate(() => window.printCalled), true)
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('textarea').first()).not.toBeVisible()
    await expect(page.getByText('My answer for Action', { exact: false }).last()).toBeVisible()
    const pdf = await page.pdf({
      format: 'A4',
      margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' },
    })
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
    assert.equal(pages, 2)
    assert.deepEqual(errors, [])
    await page.close()
    console.log(
      'Passed ' +
        width +
        'px guest redemption, layout, completed worksheet, download and two-page print',
    )
  }
} finally {
  await browser.close()
}

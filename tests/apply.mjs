// CHROME_CHANNEL=chrome node tests/apply.mjs
// Mount the actual modal and form with a disposable browser and a mock API.
import { build } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const fixture = await build({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import {Modal} from './app/panels'
      import Apply from './app/apply/Apply'
      const root = createRoot(document.querySelector('main'))
      const close = () => root.render(null)
      window.show = (props) => root.render(
        <Modal title="Apply to company" close={close}>
          <Apply {...props} onSent={id => window.confirmed.push(id)} onClose={close} />
        </Modal>
      )
    `,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  jsx: 'automatic',
  format: 'iife',
  outdir: 'memory',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(4000)
  const failures = []
  page.on('pageerror', (err) => failures.push(err.message))
  await page.route('**/*', (route) =>
    route.request().url() === 'https://apply.invalid/'
      ? route.fulfill({
          contentType: 'text/html',
          body: '<meta name="viewport" content="width=device-width, initial-scale=1"><main></main>',
        })
      : route.abort(),
  )
  await page.goto('https://apply.invalid/')
  await page.addStyleTag({ content: await readFile('app/globals.css', 'utf8') })
  for (const [family, slug] of [
    ['Bricolage Grotesque Variable', 'bricolage-grotesque'],
    ['DM Sans Variable', 'dm-sans'],
  ]) {
    const font = await readFile(
      'node_modules/@fontsource-variable/' + slug + '/files/' + slug + '-latin-wght-normal.woff2',
    )
    await page.addStyleTag({
      content: `@font-face{font-family:"${family}";font-weight:100 900;src:url(data:font/woff2;base64,${font.toString('base64')});}`,
    })
  }
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await page.evaluate(() => {
    window.calls = []
    window.confirmed = []
    window.fetch = async (url, options) => {
      if (url !== '/api/network' || options.method !== 'POST') throw Error('Unexpected request')
      window.calls.push({ user: options.headers['x-seeker'], action: JSON.parse(options.body) })
      if (window.statusCode)
        return Response.json({ error: 'This job is closed.' }, { status: window.statusCode })
      if (window.delay)
        await new Promise((resolve) => {
          window.release = resolve
        })
      return Response.json({ threadId: 'confirmation-id' })
    }
  })

  const job = {
    company: 'Harbor Market',
    title: 'Weekend cashier',
    teamId: 'team-one',
    id: 'native-one',
  }
  const show = (props = {}) => page.evaluate((p) => window.show(p), { userId: 'one', job, ...props })
  const calls = () => page.evaluate(() => window.calls)
  const confirmed = () => page.evaluate(() => window.confirmed)
  const dialog = page.getByRole('dialog', { name: 'Apply to company' })
  const submit = page.getByRole('button', { name: 'Submit application' })
  const name = page.getByLabel('Display name', { exact: true })
  const note = page.getByLabel('Application note', { exact: true })
  const body = 'I have a year of experience helping customers at a farmers market.'
  await show()
  await expect(dialog).toContainText('Unverified company')
  await expect(dialog).toContainText('company owner and currently assigned recruiter')
  await expect(dialog).toContainText('saved jobs stay private')
  await expect(submit).toBeDisabled()
  await name.fill('  ')
  await note.fill(body)
  await expect(submit).toBeDisabled()
  await name.fill('  Pine  ')
  await expect(submit).toBeEnabled()
  await name.press('Enter')
  await expect(note).toBeFocused()
  await note.fill('x'.repeat(19) + '  ')
  await expect(dialog).toContainText('1 more character needed')
  await expect(submit).toBeDisabled()
  await note.fill('x'.repeat(20))
  await expect(submit).toBeEnabled()
  await expect(name).toHaveAttribute('maxlength', '60')
  await expect(note).toHaveAttribute('maxlength', '2000')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(await calls(), [])

  await show({ alias: 'Pine', job: { ...job, verified: true } })
  await expect(dialog).toContainText('Verified company')
  await expect(name).toHaveValue('Pine')
  await expect(name).not.toBeEditable()
  await expect(note).toHaveValue('')
  await note.fill(' ' + body + ' ')
  for (const [width, height] of [
    [320, 568],
    [390, 750],
    [800, 650],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(submit).toBeInViewport({ ratio: 1 })
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await note.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expect(note).toBeInViewport({ ratio: 1 })
  }
  await page.evaluate(() => {
    window.statusCode = 503
  })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('couldn’t confirm')
  await expect(note).toHaveValue(' ' + body + ' ')
  await page.evaluate(() => {
    window.statusCode = 0
    window.delay = true
  })
  await submit.click()
  await page.waitForFunction(() => !!window.release)
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled()
  await page.locator('form').evaluate((form) => form.requestSubmit())
  const attempts = await calls()
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[0], attempts[1])
  const { requestId, ...action } = attempts[0].action
  assert.match(requestId, /^[a-f0-9-]{36}$/)
  assert.equal(attempts[0].user, 'one')
  assert.deepEqual(action, { kind: 'apply', jobId: job.id, alias: 'Pine', body })
  await page.evaluate(() => window.release())
  await expect.poll(confirmed).toEqual(['confirmation-id'])
  await expect(note).not.toBeEditable()

  // A stale request deliberately ignores abort and must not navigate another user.
  await show({ userId: 'two' })
  await expect(name).toHaveValue('')
  await expect(note).toHaveValue('')
  await name.fill('Oak')
  await note.fill(body)
  await page.evaluate(() => {
    window.release = null
  })
  await submit.click()
  await page.waitForFunction(() => !!window.release)
  await show({ userId: 'three' })
  await expect(name).toHaveValue('')
  await page.evaluate(() => window.release())
  await expect(note).toHaveValue('')
  await name.fill('Rose')
  await note.fill(body)
  await page.evaluate(() => {
    window.statusCode = 410
  })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('This job is closed.')
  await note.fill(body + ' I’m available on Sundays.')
  await submit.click()
  await expect(page.getByRole('alert')).toBeVisible()
  const finalCalls = await calls()
  assert.notEqual(finalCalls.at(-2).action.requestId, finalCalls.at(-1).action.requestId)
  assert.deepEqual(await confirmed(), ['confirmation-id'])
  assert.deepEqual(failures, [])
  console.log(
    'Apply fixture passed. Consent, validation, existing alias, viewport checks, cancellation, retries, duplicate prevention and account switches.',
  )
} finally {
  await browser.close()
}

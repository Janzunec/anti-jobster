// CHROME_CHANNEL=chrome node tests/inbox.mjs
// Client-only fixture. No Next server, Clerk user, database or external requests.
// The tsx development dependency includes esbuild for in-memory TypeScript loading.
import { build as compileFixture } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const fixture = await compileFixture({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import Inbox,{useUnread} from './app/inbox/Inbox'
      const root=createRoot(document.querySelector('#root'))
      function App(props){
        const unread=useUnread(props.userId, props.team?.id)
        return <><output style={{position:"fixed",right:20,top:25}} id="badge">{unread}</output><Inbox {...props} onExit={()=>root.unmount()}/></>
      }
      window.showInbox=props=>root.render(<App {...props}/>)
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
const failures = []

const page = await browser.newPage({ viewport: { width: 1350, height: 850 }, serviceWorkers: 'block' })
page.setDefaultTimeout(4000)
page.on('pageerror', (err) => failures.push(err.message))
await page.route('**/*', async (route) => {
  if (route.request().url() === 'https://inbox.invalid/')
    return route.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width, initial-scale=1"><main><header>Inbox</header><div id="root"></div></main>',
    })
  return route.abort()
})
const contact = { jobId: 'native-one', title: 'Store assistant', company: 'Harbor Market' }
const team = { id: 'team-1', name: contact.company, role: 'recruiter', website: '', about: '' }
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const message = page.getByRole('textbox', { name: 'Message', exact: true })
const log = page.getByRole('log')
const show = (props) => page.evaluate((p) => window.showInbox(p), props)
const poll = () => page.evaluate(() => window.dispatchEvent(new Event('online')))
const badge = page.locator('#badge')
const layout = async () => {
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
  )
  const bounds = await button('Send message').boundingBox()
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width)
}
try {
  await page.goto('https://inbox.invalid/')
  await page.addStyleTag({ content: await readFile('app/globals.css', 'utf8') })
  for (const [family, slug] of [
    ['Bricolage Grotesque Variable', 'bricolage-grotesque'],
    ['DM Sans Variable', 'dm-sans'],
  ]) {
    const font = await readFile(
      'node_modules/@fontsource-variable/' + slug + '/files/' + slug + '-latin-wght-normal.woff2',
    )
    await page.addStyleTag({
      content:
        '@font-face{font-family:"' +
        family +
        '";font-weight:100 900;src:url(data:font/woff2;base64,' +
        font.toString('base64') +
        ');}',
    })
  }
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await page.evaluate((job) => {
    const now = () => new Date().toISOString()
    window.calls = []
    window.messages = []
    window.rows = []
    window.fetch = async (url, options) => {
      if (url !== '/api/network') throw Error('Unexpected request')
      const a = JSON.parse(options.body)
      window.calls.push(a)
      const ok = (body) => Response.json(body)
      const fail = (status) => Response.json({ error: 'Please retry.' }, { status })
      if (window.forbid === a.kind) return fail(403)
      if (window.pause === a.kind) {
        window.pause = null
        const stale = structuredClone(window.rows)
        await new Promise((resolve) => {
          window.release = resolve
        })
        return ok({ threads: stale })
      }
      const thread = window.rows[0]
      switch (a.kind) {
        case 'inbox':
          return ok({ threads: window.rows })
        case 'unread':
          return ok({ count: thread?.unread ? 1 : 0 })
        case 'thread':
          return thread ? ok({ thread, messages: window.messages }) : fail(403)
        case 'read':
          thread.unread = false
          return ok({ ok: true })
        case 'block':
          thread.blocked = a.blocked
          thread.canReply = !a.blocked
          return ok({ ok: true })
        case 'contact':
        case 'send':
          if (window.failOnce) {
            window.failOnce = false
            return fail(503)
          }
          if (!thread)
            window.rows.push({
              ...job,
              id: 't1',
              companyId: 'team-1',
              blocked: false,
              canReply: true,
              unread: false,
              updatedAt: now(),
              alias: a.alias,
            })
          window.rows[0].last = a.body
          window.messages.push({
            id: crypto.randomUUID(),
            body: a.body,
            side: a.teamId ? 'company' : 'seeker',
            sentAt: now(),
          })
          return ok({ threadId: window.rows[0].id })
        default:
          throw Error('Unexpected operation')
      }
    }
  }, contact)
  await show({ userId: 'one', contact })
  await expect(page.getByText('Unverified company.', { exact: true })).toBeVisible()
  await expect(button('Send message')).toBeDisabled()
  await page.getByLabel('Display name').fill('Pine')
  await page.getByLabel('First message').fill('   ')
  await expect(button('Send message')).toBeDisabled()
  await page.getByLabel('First message').fill('Is training available?')
  await layout()
  await page.evaluate(() => {
    window.failOnce = true
  })
  await button('Send message').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('First message')).toHaveValue('Is training available?')
  await button('Send message').click()
  await expect(log).toContainText('Is training available?')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const backgroundCount = await page.evaluate(() => window.calls.length)
  await poll()
  assert.equal(await page.evaluate(() => window.calls.length), backgroundCount)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => page.evaluate(() => window.calls.length)).toBeGreaterThan(backgroundCount)
  const attempts = await page.evaluate(() => window.calls.filter((a) => a.kind === 'contact'))
  assert.equal(attempts.length, 2)
  assert.equal(attempts[0].requestId, attempts[1].requestId)
  assert.deepEqual(Object.keys(attempts[0]).sort(), ['alias', 'body', 'jobId', 'kind', 'requestId'])
  await button('Block').click()
  await expect(button('Unblock')).toBeVisible()
  await expect(message).toHaveCount(0)
  await button('Unblock').click()
  await expect(message).toBeVisible()
  await message.fill('Never send this draft')
  await show({ userId: 'recruiter', team, contact })
  await expect(page.getByLabel('Display name')).toHaveCount(0)
  await expect(message).toHaveCount(0)
  await page.getByRole('searchbox').fill('Zzz')
  await expect(page.getByText('No matches')).toBeVisible()
  await button('Clear search').click()
  await button(/Pine/).click()
  await expect(message).toHaveValue('')
  await expect(button('Block')).toHaveCount(0)
  await message.fill('Yes, during your first week.')
  await message.press('Control+Enter')
  await expect(log).toContainText('Yes, during your first week.')
  const reply = await page.evaluate(() => window.calls.find((a) => a.kind === 'send'))
  assert.equal(reply.teamId, team.id)
  assert.equal(reply.threadId, 't1')
  await page.evaluate(() => {
    window.messages.at(-1).lastRead = true
  })
  await poll()
  await expect(log).toContainText('Seen')
  await page.setViewportSize({ width: 360, height: 720 })
  await page.evaluate(() => {
    window.rows[0].unread = true
  })
  await show({ userId: 'one' })
  await expect(badge).toHaveText('1')
  await button(/Harbor Market/).click()
  await expect(log).toContainText('Yes, during your first week.')
  await expect(badge).toHaveText('0')
  for (const width of [320, 390, 600, 800, 880, 881, 960, 1160, 360]) {
    await page.setViewportSize({ width, height: 720 })
    await layout()
    const field = await message.boundingBox()
    assert.ok(field && field.width > 118 && field.y + field.height <= 720)
  }
  await message.focus()
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { value: 325, configurable: true })
    visualViewport.dispatchEvent(new Event('resize'))
  })
  const keyboardSend = await button('Send message').boundingBox()
  assert.ok(keyboardSend && keyboardSend.y + keyboardSend.height <= 325)
  await page.evaluate(() => {
    delete visualViewport.height
    visualViewport.dispatchEvent(new Event('resize'))
  })
  await button('Back to conversations').click()
  await expect(log).toHaveCount(0)
  await show({ userId: 'one', contact })
  await expect(log).toContainText('Is training available?')
  await expect(page.getByLabel('Display name')).toHaveCount(0)
  await message.fill('Keep this private')
  // An old response deliberately ignores abort to exercise stale result isolation.
  await page.evaluate(() => {
    window.pause = 'inbox'
  })
  await poll()
  await page.waitForFunction(() => !!window.release)
  await page.evaluate(() => {
    window.rows = []
  })
  await show({ userId: 'another' })
  await expect(page.getByText('No messages yet')).toBeVisible()
  await page.evaluate(() => window.release())
  await expect(page.locator('main')).not.toContainText('Harbor Market')
  await expect(message).toHaveCount(0)
  await page.evaluate(() => {
    window.rows = [
      {
        id: 't1',
        company: 'Another employer',
        alias: 'Basil',
        title: 'Stock clerk',
        jobId: 'native-two',
        last: 'Hello',
        unread: false,
        updatedAt: new Date().toISOString(),
        canReply: true,
      },
    ]
  })
  await show({ userId: 'recruiter', team })
  await button(/Basil/).click()
  await message.fill('Draft')
  await page.evaluate(() => {
    window.forbid = 'thread'
  })
  await poll()
  await expect(page.getByText('Conversation unavailable')).toBeVisible()
  await expect(page.locator('main')).not.toContainText('Basil')
  await expect(message).toHaveCount(0)
  await page.evaluate(() => {
    window.forbid = null
  })
  await show({ userId: 'recruiter', team: { ...team, id: 'team-2' } })
  await button(/Basil/).click()
  await expect(message).toHaveValue('')
  await page.evaluate(() => {
    window.rows = []
    window.pause = 'thread'
    window.release = null
  })
  await poll()
  await expect(page.getByText('Conversation unavailable')).toBeVisible()
  await expect(message).toHaveCount(0)
  await button('Exit inbox').click()
  await expect(badge).toHaveCount(0)
  const before = await page.evaluate(() => window.calls.length)
  await poll()
  assert.equal(await page.evaluate(() => window.calls.length), before)
  assert.deepEqual(failures, [])
  console.log(
    'Inbox fixture passed. Contact and retry, blocked replies, team replies, mobile read and back, stale requests, scope changes, access loss and unmount cleanup.',
  )
} finally {
  await browser.close()
}

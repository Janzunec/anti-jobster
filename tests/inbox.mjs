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
        const leave=()=>window.trackExit ? window.exited=true : root.unmount()
        return <><output style={{position:"fixed",right:20,top:25}} id="badge">{unread}</output><Inbox {...props} onExit={leave} onDiscover={()=>window.discoveries++} onTeamInbox={props.ownsPost ? ()=>window.teamOpens++ : undefined}/></>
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
      const thread = window.rows.find((row) => row.id === a.threadId)
      const view = (row) => {
        if (!row.introduced) return row
        const { closed, optedOut, ...fields } = row
        const companyCanSend = !row.blocked && !row.pending && row.companyCanSend !== false
        const canReply = a.teamId ? companyCanSend : !row.blocked
        return { ...fields, companyCanSend, canReply }
      }
      switch (a.kind) {
        case 'inbox':
          return ok({ threads: window.rows.map(view) })
        case 'unread':
          return ok({ count: window.rows.filter((row) => row.unread).length })
        case 'thread':
          return thread
            ? ok({
                thread: view(thread),
                messages: window.messages.filter((m) => m.threadId === a.threadId),
              })
            : fail(403)
        case 'read':
          thread.unread = false
          return ok({ ok: true })
        case 'block':
          for (const row of window.rows) {
            if (row.companyId !== thread.companyId) continue
            row.blocked = a.blocked
            row.canReply = !a.blocked
          }
          return ok({ ok: true })
        case 'contact':
        case 'send':
          if (window.failOnce) {
            window.failOnce = false
            return fail(503)
          }
          if (a.kind === 'send' && (!thread || !view(thread).canReply)) return fail(409)
          if (a.kind === 'contact')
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
          const target = thread ?? window.rows.at(-1)
          target.last = a.body
          if (target.introduced && !a.teamId) target.pending = false
          window.messages.push({
            id: crypto.randomUUID(),
            threadId: target.id,
            body: a.body,
            side: a.teamId ? 'company' : 'seeker',
            sentAt: now(),
          })
          return ok({ threadId: target.id })
        default:
          throw Error('Unexpected operation')
      }
    }
  }, contact)
  await page.evaluate(() => {
    window.trackExit = true
    window.discoveries = 0
    window.teamOpens = 0
  })
  await show({ userId: 'one', directCount: 0 })
  await expect(page.getByText(/No direct jobs are available/)).toBeVisible()
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(button('Browse jobs')).toBeInViewport({ ratio: 1 })
  await button('Browse jobs').click()
  await show({ userId: 'one', directCount: 0, ownsPost: true })
  await expect(page.getByText(/Only your hiring team/)).toBeVisible()
  await button('Open team inbox').click()
  assert.equal(await page.evaluate(() => window.teamOpens), 1)
  await page.setViewportSize({ width: 1350, height: 850 })
  await show({ userId: 'one', directCount: 2 })
  await expect(page.getByText(/Open a job in Direct posts/)).toBeVisible()
  await expect(page.getByText('Message team')).toBeVisible()
  await button('Find direct jobs').click()
  assert.equal(await page.evaluate(() => window.discoveries), 2)
  await show({ userId: 'recruiter', team })
  await button('Back to Hiring').click()
  assert.equal(await page.evaluate(() => window.exited), true)
  await page.evaluate(() => {
    window.trackExit = false
  })
  await show({ userId: 'one', contact: { ...contact, verified: true } })
  await expect(page.getByText('Verified company.', { exact: true })).toBeVisible()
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
  await button('Applications').click()
  await expect(page.getByText('No applications yet')).toBeVisible()
  await button('Show all conversations').click()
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

  // An introduction sent from hiring opens the right thread, even if it is not first.
  const intro = { ...contact, jobId: 'native-intro', title: 'Weekend cashier' }
  const hiring = { userId: 'recruiter', team, initialThreadId: 'intro' }
  const candidate = { userId: 'one', contact: intro }
  const notice = page.getByRole('note', { name: 'Company introduction' })
  const waiting = page.getByText(/Waiting for a reply/)
  const paused = page.getByText(/Replies are off/)
  await page.evaluate(
    ({ intro, contact }) => {
      const sentAt = new Date().toISOString()
      const body = 'Would you like to hear more about our weekend role?'
      const common = {
        companyId: 'team-1',
        blocked: false,
        unread: false,
        updatedAt: sentAt,
        alias: 'Pine',
      }
      window.rows = [
        { ...common, ...contact, id: 't1', last: 'Yes, during your first week.', canReply: true },
        { ...common, ...intro, id: 'intro', last: body, introduced: true, pending: true },
      ]
      window.messages.push({ id: 'm1', threadId: 'intro', body, sentAt, side: 'company' })
      window.calls = []
    },
    { intro, contact },
  )
  await show(hiring)
  await expect(log).toContainText('weekend role')
  await expect(waiting).toBeVisible()
  await expect(message).toHaveCount(0)
  await expect(button('Block')).toHaveCount(0)
  await page.evaluate(() => {
    window.rows[1].optedOut = true
    window.rows[1].unread = true
  })
  await poll()
  await expect(waiting).toBeVisible()
  await expect(message).toHaveCount(0)
  await show(candidate)
  await expect(notice).toContainText('Replying lets this team follow up')
  await expect(page.getByText(/Unverified company/)).toBeVisible()
  await expect(log).toContainText('weekend role')
  await expect(page.getByLabel('Display name')).toHaveCount(0)
  await expect(badge).toHaveText('0')
  await layout()
  await message.fill('Discard when ignored')
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(log).toBeInViewport({ ratio: 0.9 })
  await page.setViewportSize({ width: 1280, height: 760 })
  await layout()
  await page.setViewportSize({ width: 360, height: 720 })
  await button('Ignore').click()
  await expect(button(/Weekend cashier/)).toContainText('Company introduction')
  await button(/Weekend cashier/).click()
  await expect(message).toHaveValue('')
  assert.equal(
    await page.evaluate(() => window.calls.some((a) => ['send', 'contact'].includes(a.kind))),
    false,
  )
  await button('Block').click()
  await expect(page.getByText(/blocked this company across all jobs/)).toBeVisible()
  await expect(log).toContainText('weekend role')
  await expect(notice).toHaveCount(0)
  await expect(message).toHaveCount(0)
  await button('Back to conversations').click()
  await button(/Store assistant/).click()
  await expect(log).toContainText('Is training available?')
  await expect(message).toHaveCount(0)
  await button('Unblock').click()
  await expect(message).toBeVisible()
  await button('Back to conversations').click()
  await button(/Weekend cashier/).click()
  await expect(notice).toBeVisible()
  await message.fill('Which days?')
  await button('Send message').click()
  await expect(log).toContainText('Which days?')
  await expect(notice).toHaveCount(0)
  const acceptance = await page.evaluate(() => window.calls.find((a) => a.kind === 'send'))
  assert.deepEqual(Object.keys(acceptance).sort(), ['body', 'kind', 'requestId', 'threadId'])
  assert.equal(acceptance.threadId, hiring.initialThreadId)
  await page.setViewportSize({ width: 1300, height: 780 })
  await show(hiring)
  await expect(log).toContainText('Which days?')
  await expect(message).toBeVisible()
  await expect(waiting).toHaveCount(0)
  await message.fill('Saturday and Sunday.')
  await button('Send message').click()
  await expect(log).toContainText('Saturday and Sunday.')
  await page.evaluate(() => {
    window.rows[1].closed = true
  })
  await show(candidate)
  await expect(log).toContainText('Saturday and Sunday.')
  await show(hiring)
  await expect(log).toContainText('Saturday and Sunday.')
  await expect(message).toBeVisible()
  // Follow an explicit server restriction without hiding the history.
  await page.evaluate(() => {
    window.rows[1].companyCanSend = false
  })
  await poll()
  await expect(paused).toBeVisible()
  await expect(message).toHaveCount(0)
  await show(candidate)
  await expect(page.getByText(/team can’t reply right now/)).toBeVisible()
  await message.fill('Thanks for letting me know.')
  await button('Send message').click()
  await expect(log).toContainText('Thanks for letting me know.')
  await show(hiring)
  await expect(paused).toBeVisible()
  await show({ ...hiring, initialThreadId: 't1' })
  await expect(log).toContainText('Is training available?')
  // Only an explicit submission has an application receipt. Ordinary messages never create one.
  const receipt = page.getByText('Application submitted', { exact: true })
  await expect(receipt).toHaveCount(0)
  const appliedAt = new Date().toISOString()
  await page.evaluate((sentAt) => {
    const body = 'I would like to apply for the store assistant position.'
    window.rows.forEach((row) => {
      row.verified = true
    })
    window.rows[0].appliedAt = sentAt
    window.rows[0].last = body
    window.messages.push({ id: 'm2', threadId: 't1', body, sentAt, side: 'seeker', application: true })
  }, appliedAt)
  await poll()
  await expect(receipt).toBeVisible()
  await expect(page.getByRole('status').filter({ has: receipt }).locator('time')).toHaveAttribute(
    'datetime',
    appliedAt,
  )
  await expect(log).toContainText('Application note')
  await expect(log).toContainText('store assistant position')
  await expect(page.getByText(/^Verified company/)).toBeVisible()
  await expect(button(/Store assistant/)).toContainText('Application')
  await button('Applications').click()
  await expect(button('Applications')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(/Weekend cashier/)).toHaveCount(0)
  await expect(button(/Store assistant/)).toBeVisible()
  await page.getByRole('searchbox').fill('weekend')
  await expect(page.getByText('No matches')).toBeVisible()
  await button('All').click()
  await expect(button(/Weekend cashier/)).toBeVisible()
  await page.setViewportSize({ width: 320, height: 568 })
  await show({ userId: 'one', contact })
  await expect(receipt).toBeVisible()
  await expect(log).toContainText('Application note')
  await expect(page.getByText(/^Verified company/)).toBeVisible()
  await layout()
  await expect(receipt).toBeInViewport({ ratio: 1 })
  await button('Back to conversations').click()
  await expect(button('Applications')).toHaveCount(0)
  await expect(button(/Store assistant/)).toContainText('Application')
  await show({ ...hiring, initialThreadId: 't1' })
  await message.fill('Private draft')
  await show({ ...hiring, initialThreadId: 'unknown' })
  await expect(page.getByText('Conversation unavailable')).toBeVisible()
  await expect(page.locator('main')).not.toContainText('Pine')
  await expect(message).toHaveCount(0)
  assert.equal(await page.evaluate(() => window.calls.some((a) => a.threadId === 'unknown')), false)

  await page.setViewportSize({ width: 360, height: 720 })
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
    'Inbox fixture passed. Empty inbox discovery, verified status, applications and filters, contact and retry, introductions, ignore, opt-out, closed roles, company blocking, team replies, mobile read and back, stale requests, scope changes, access loss and unmount cleanup.',
  )
} finally {
  await browser.close()
}

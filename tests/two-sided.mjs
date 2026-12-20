// Localhost only. Three disposable Clerk identities, no mail and no real recipients.
import { chromium, expect } from '@playwright/test'
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright'
import { createClerkClient } from '@clerk/backend'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
const url = 'http://localhost:3211'
const {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishableKey,
  CLERK_SECRET_KEY: secretKey,
  TEST_DATABASE_URL: db,
  SCREEN_DIR,
} = process.env
if (
  process.env.RUN_TEST_ACCOUNT !== '1' ||
  !publishableKey?.startsWith('pk_test_') ||
  !secretKey?.startsWith('sk_test_') ||
  !db ||
  !['localhost', '127.0.0.1'].includes(new URL(db).hostname) ||
  db !== process.env.DATABASE_URL ||
  process.env.AJNEON_DATABASE_URL
)
  throw Error('Run only with dedicated Clerk test and local PostgreSQL.')
const clerk = createClerkClient({ secretKey, publishableKey })
await clerkSetup({ publishableKey, secretKey, dotenv: false })
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const emails = []
let stage = 'startup'
const mark = (s) => {
  stage = s
  console.log('QA', s)
}
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' })
const click = async (p, name) => button(p, name).click()
const input = (p, name, text) => p.getByLabel(name).fill(text)
const nav = (p, name) => p.locator('nav').getByText(name, { exact: true }).click()
const company = 'Finch Cycle Works'
const role = 'Workshop Technician'
let owner, teamId, jobId
async function shot(p, name) {
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(300)
  const sizes = await p.evaluate(() => [innerWidth, document.documentElement.scrollWidth])
  assert.ok(sizes[0] >= sizes[1], name + ' overflow ' + sizes)
  if (!SCREEN_DIR) return
  await mkdir(SCREEN_DIR, { recursive: true })
  await p.screenshot({ path: SCREEN_DIR + '/' + name + '.png', fullPage: false, animations: 'disabled' })
}
async function account(target = url, phone = false) {
  const p = await browser.newPage(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport: { width: 1360, height: 910 }, deviceScaleFactor: 1.5 },
  )
  p.setDefaultTimeout(18000)
  await setupClerkTestingToken({ page: p })
  const email = 'two-sided-' + randomUUID() + '+clerk_test@example.com'
  emails.push(email)
  const password = randomUUID() + 'K8!'
  p.on('response', (r) => {
    if (r.url() === url + '/api/network' && !r.ok())
      console.log('Request', r.request().postDataJSON().kind, r.status())
  })
  await p.goto(target)
  if (target === url) {
    if (phone) {
      await click(p, 'Direct posts')
      await expect(p.locator('.jobCard')).toHaveAttribute('data-id', jobId)
      await click(p.locator('.jobCard'), 'Message')
    } else await p.locator('.account .btn').click()
  } else await p.getByText('Join a hiring team', { exact: true }).waitFor()
  await click(p, 'Create account')
  const prepared = p
    .waitForResponse((r) => new URL(r.url()).pathname.endsWith('/prepare_verification') && r.ok())
    .catch(() => null)
  await p.locator('input[name=emailAddress]').fill(email)
  const submit = () => p.locator('.cl-formButtonPrimary').first().click()
  if (await p.locator('input[name=password]').isVisible())
    await p.locator('input[name=password]').fill(password)
  await submit()
  if (
    (await p.locator('input[name=password]').isVisible()) &&
    !(await p.locator('input[name=password]').inputValue())
  ) {
    await p.locator('input[name=password]').fill(password)
    await submit()
  }
  await p
    .locator('input[autocomplete=one-time-code],input[name=code],input[data-index="0"]')
    .first()
    .waitFor()
  assert.ok(await prepared)
  await p.keyboard.type('424242')
  await p.locator('.cl-userButtonTrigger:visible').first().waitFor()
  return p
}
async function call(p, data) {
  return p.evaluate(async (body) => {
    const user = (await (await fetch('/api/state')).json()).userId
    const response = await fetch('/api/network', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-seeker': user },
      body: JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }, data)
}
try {
  assert.deepEqual(await (await fetch(url + '/api/health')).json(), {
    auth: 'configured',
    storage: 'ready',
  })
  mark('register owner')
  owner = await account()
  await button(owner, 'Hiring').waitFor()
  await shot(owner, '01-choice')
  await click(owner, 'Hiring')
  await input(owner, 'Your display name', 'Robin')
  await owner.locator('input[name=name]').fill(company)
  await input(
    owner,
    'About the company',
    'An independent bike repair and maintenance workshop in Portland.',
  )
  await owner.locator('form').getByRole('button', { name: 'Create company' }).click()
  await click(owner, 'Team')
  teamId = (await call(owner, { kind: 'teams' })).data.teams[0].id
  const tamper = await owner.evaluate(async () => {
    const user = (await (await fetch('/api/state')).json()).userId
    async function attempt(seeker, body) {
      return (
        await fetch('/api/network', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-seeker': seeker },
          body: JSON.stringify(body),
        })
      ).status
    }
    return Promise.all([
      attempt('other-user', { kind: 'teams' }),
      attempt(user, { kind: 'teams', userId: 'other-user' }),
    ])
  })
  assert.deepEqual(tamper, [403, 400])
  mark('create a single-use link')
  await click(owner, 'Invite recruiter')
  await input(owner, 'Recruiter’s display name', 'Sky')
  await click(owner, 'Create link')
  const link = await owner.getByLabel('Invitation link').inputValue()
  assert.ok(link.startsWith(url + '/#invite='))
  await click(owner, 'Done')
  mark('register invited recruiter and review company before joining')
  const recruiter = await account(link)
  await recruiter.getByText('Join as Sky · Recruiter').waitFor()
  await recruiter.getByText(company, { exact: true }).first().waitFor()
  assert.equal((await call(recruiter, { kind: 'teams' })).data.teams.length, 0)
  await shot(recruiter, '02-invite')
  await click(recruiter, 'Accept invitation')
  await recruiter.getByText('Recruiter', { exact: true }).first().waitFor()
  await owner.reload()
  await click(owner, 'Team')
  await button(owner, 'Remove Sky').waitFor()
  await shot(owner, '03-team')
  mark('assign and publish opening')
  await click(owner, 'Openings')
  await click(owner, 'New opening')
  await input(owner, 'Job title', role)
  await owner.locator('input[name=location]').fill('Portland, OR')
  await owner.getByLabel('Work arrangement').selectOption('On-site')
  await owner.getByLabel('Employment type').selectOption('Full-time')
  await input(owner, 'Pay (optional)', '$24 – $28 / hour')
  await input(
    owner,
    'Job description',
    'Repair bikes, set up workstations and help visitors get back on the road. Join our daytime workshop team. We provide training and tools.',
  )
  await input(owner, 'Skills (optional)', 'Repair, Assembly, Customer service')
  await owner.getByLabel('Assigned recruiter').selectOption({ label: 'Sky' })
  await click(owner, 'Save draft')
  await click(owner, 'Publish')
  await click(owner, 'Publish opening')
  await button(owner, 'Close opening').waitFor()
  jobId = (await call(owner, { kind: 'team', teamId })).data.openings[0].id
  await shot(owner, '04-published')
  mark('new mobile student, no prior work or degree')
  const seeker = await account(url, true)
  await click(seeker, 'Job seeker')
  await click(seeker, 'Student')
  await seeker.evaluate(() => window.scrollTo(0, 0))
  await shot(seeker, '05-student')
  await click(seeker, 'Next')
  await input(seeker, 'Target role', role)
  await input(seeker, 'Skills', 'Repair, Assembly, Customer service')
  await click(seeker, 'Next')
  await input(seeker, 'Preferred locations', 'Portland')
  await click(seeker, 'On-site')
  await click(seeker, 'Full-time')
  await click(seeker, 'Next')
  await button(seeker, 'Show my jobs').waitFor()
  await shot(seeker, '06-review')
  await click(seeker, 'Show my jobs')
  mark('guest direct message returns to the composer after signup and onboarding')
  await expect(seeker.getByLabel('First message')).toBeVisible()
  await expect(seeker.getByText(role).first()).toBeVisible()
  assert.equal((await call(recruiter, { kind: 'inbox', teamId })).data.threads.length, 0)
  await nav(seeker, 'Discover')
  await button(seeker, 'Direct posts').waitFor()
  if ((await seeker.locator('.jobCard').getAttribute('data-id')) !== jobId)
    await click(seeker, 'Direct posts')
  await expect(seeker.locator('.jobCard')).toHaveAttribute('data-id', jobId)
  await shot(seeker, '07-mobile-job')
  await click(seeker, 'Save')
  await nav(seeker, 'Saved')
  await seeker.locator('.rowPrimary').getByText(role).click()
  await button(seeker, 'Message team').waitFor()
  assert.equal((await call(recruiter, { kind: 'inbox', teamId })).data.threads.length, 0)
  mark('private save, candidate initiates explicit contact')
  await click(seeker, 'Message team')
  await input(seeker, 'Display name', 'River')
  await input(
    seeker,
    'First message',
    'Hi! I repair bikes at our campus workshop. Would you consider someone starting their first full-time job?',
  )
  await click(seeker, 'Send message')
  await expect(seeker.getByRole('log')).toContainText('campus workshop')
  await nav(recruiter, 'Inbox')
  await click(recruiter, /River/)
  await expect(recruiter.getByRole('log')).toContainText('campus workshop')
  mark('recruiter replies and seeker sees it via polling')
  const write = async (p, body) => {
    await p.getByRole('textbox', { name: 'Message', exact: true }).fill(body)
    await click(p, 'Send message')
  }
  await write(
    recruiter,
    'Absolutely. We train new technicians alongside a mentor. Which days can you come in?',
  )
  await expect(seeker.getByRole('log')).toContainText('a mentor', { timeout: 20000 })
  await write(seeker, 'I can come in any weekday after 9. Would Tuesday work?')
  await expect(recruiter.getByRole('log')).toContainText('Tuesday', { timeout: 20000 })
  await shot(recruiter, '08-recruiter-inbox')
  await shot(seeker, '09-mobile-inbox')
  mark('remove recruiter while conversation open')
  await click(owner, 'Team')
  await click(owner, 'Remove Sky')
  await click(owner, 'Remove recruiter')
  await expect(recruiter.getByText(/campus workshop|Tuesday|a mentor/)).toHaveCount(0, {
    timeout: 21000,
  })
  assert.equal((await call(recruiter, { kind: 'inbox', teamId })).status, 403)
  await nav(owner, 'Inbox')
  await click(owner, /River/)
  await expect(owner.getByRole('log')).toContainText('Tuesday')
  await write(owner, 'Tuesday works. Let’s start with a tour of the workshop.')
  await expect(seeker.getByRole('log')).toContainText('a tour', { timeout: 20000 })
  mark('reload retains candidate history, then switch to hiring and back')
  await seeker.reload()
  await nav(seeker, 'Inbox')
  await click(seeker, /Finch Cycle Works/)
  await expect(seeker.getByRole('log')).toContainText('a tour')
  await click(seeker, /^Switch workspace, Personal/)
  await click(seeker, 'Create or join a company')
  await click(seeker, 'Job seeker view')
  await nav(seeker, 'Saved')
  await expect(seeker.locator('.rowPrimary')).toContainText(role)
  mark('all two-sided flows passed')
} catch (e) {
  console.error(
    'Failure in',
    stage,
    e.name,
    e.message
      .split('\n')[0]
      .replace(/https?:\S+/g, '[url]')
      .replace(/[\w.+-]+@\S+/g, '[email]')
      .slice(0, 200),
  )
  console.error(
    'Selectors',
    e.message
      .match(/waiting for (?:getBy|locator)[^\n]*/)?.[0]
      ?.replace(/https?:\S+/g, '[url]')
      ?.slice(0, 130),
  )
  process.exitCode = 1
} finally {
  if (owner && teamId && jobId) await call(owner, { kind: 'close', teamId, jobId }).catch(() => {})
  await browser.close()
  for (const email of emails) {
    const users = await clerk.users.getUserList({ emailAddress: [email] })
    for (const u of users.data)
      if (u.emailAddresses.some((e) => e.emailAddress === email)) await clerk.users.deleteUser(u.id)
  }
  console.log('Temporary accounts cleaned', emails.length)
}

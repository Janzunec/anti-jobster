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
let owner, seeker, teamId, jobId
async function shot(p, name) {
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(300)
  const sizes = await p.evaluate(() => [innerWidth, document.documentElement.scrollWidth])
  assert.ok(sizes[0] >= sizes[1], name + ' overflow ' + sizes)
  if (!SCREEN_DIR) return
  const body = await p.locator('body').innerText()
  assert.ok(
    !emails.some((email) => body.includes(email)) && !body.includes('+clerk_test@'),
    'Test address visible',
  )
  assert.equal(
    await p.locator('input[name=emailAddress]:visible,input[name=password]:visible').count(),
    0,
  )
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
  const email = 'outreach-' + randomUUID() + '+clerk_test@example.com'
  emails.push(email)
  const password = randomUUID() + 'K8!'
  p.on('response', (r) => {
    if (r.url() === url + '/api/network' && !r.ok())
      console.log('Request', r.request().postDataJSON().kind, r.status())
  })
  await p.goto(target)
  if (target === url) {
    if (phone) await nav(p, 'Profile')
    const signup = button(p, /^(Role\s*\/\s*)?Sign up$/i).first()
    const accountButton = p
      .locator(phone ? '.mobileAccount .btn:visible' : '.account .btn:visible')
      .first()
    await signup.or(accountButton).first().waitFor()
    if (await signup.isVisible()) await signup.click()
    else await accountButton.click()
  } else await p.getByText('Join a hiring team', { exact: true }).waitFor()
  const create = button(p.getByRole('dialog'), /^(Create account|Sign up)$/i).first()
  const emailField = p.locator('input[name=emailAddress]')
  await emailField.or(create).first().waitFor()
  if (!(await emailField.isVisible())) await create.click()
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

const write = async (p, body) => {
  await p.getByRole('textbox', { name: 'Message', exact: true }).fill(body)
  await click(p, 'Send message')
  await expect(p.getByRole('log')).toContainText(body)
}
async function data(p, action) {
  const result = await call(p, action)
  assert.equal(result.status, 200, action.kind + ' request failed')
  return result.data
}
const personalState = () =>
  seeker.evaluate(async () => (await (await fetch('/api/state', { cache: 'no-store' })).json()).state)
const center = (locator) => locator.evaluate((el) => el.scrollIntoView({ block: 'center' }))
try {
  assert.deepEqual(await (await fetch(url + '/api/health')).json(), {
    auth: 'configured',
    storage: 'ready',
  })
  mark('new mobile student, no prior work or degree')
  seeker = await account(url, true)
  await click(seeker, 'Job seeker')
  await click(seeker, 'Student')
  await seeker.evaluate(() => window.scrollTo(0, 0))
  await click(seeker, 'Next')
  await input(seeker, 'Target role', role)
  await input(seeker, 'Skills', 'Repair, Assembly, Customer service')
  await click(seeker, 'Next')
  await input(seeker, 'Preferred locations', 'Portland')
  await click(seeker, 'On-site')
  await click(seeker, 'Full-time')
  await click(seeker, 'Next')

  mark('mobile preview and explicit sharing before the company exists')
  const preview = seeker.getByRole('group', { name: 'Recruiter card preview' })
  await expect(preview).toContainText(role)
  await expect(preview).toContainText('Repair')
  const consent = seeker.getByRole('checkbox', { name: 'Share my card with recruiters' })
  await expect(consent).not.toBeChecked()
  const original = await data(seeker, { kind: 'visibility' })
  assert.equal(original.enabled, false)
  await consent.check()
  await expect(button(seeker, 'Share & finish')).toBeEnabled()
  await center(seeker.getByRole('region', { name: 'Recruiter visibility' }))
  await shot(seeker, '10-mobile-consent')
  assert.equal((await data(seeker, { kind: 'visibility' })).enabled, false)
  await click(seeker, 'Share & finish')
  await seeker.locator('nav').getByText('Inbox', { exact: true }).waitFor()
  await expect
    .poll(async () => (await data(seeker, { kind: 'visibility' })).enabled, { timeout: 15000 })
    .toBe(true)
  const shared = await data(seeker, { kind: 'visibility' })
  const alias = shared.alias
  assert.ok(alias && !alias.includes('@'))
  assert.equal(shared.headline, role)
  await nav(seeker, 'Inbox')
  await expect(seeker.getByText('No messages yet')).toBeVisible()
  await shot(seeker, '11-mobile-empty-inbox')
  mark('register owner')
  owner = await account()
  await button(owner, 'Hiring').waitFor()
  await click(owner, 'Hiring')
  await input(owner, 'Your display name', 'Robin')
  await owner.locator('input[name=name]').fill(company)
  await owner.locator('input[name=website]').fill('https://finch-cycle.example')
  await input(
    owner,
    'About the company',
    'An independent bike repair and maintenance workshop in Portland.',
  )
  await owner.locator('form').getByRole('button', { name: 'Create company' }).click()
  await click(owner, 'Team')
  teamId = (await call(owner, { kind: 'teams' })).data.teams[0].id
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
  await click(recruiter, 'Accept invitation')
  await recruiter.getByText('Recruiter', { exact: true }).first().waitFor()
  await owner.reload()
  await click(owner, 'Team')
  await button(owner, 'Remove Sky').waitFor()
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

  mark('assigned recruiter finds only the opted-in card')
  await click(recruiter, 'Refresh workspace')
  const card = (p) => p.getByRole('article', { name: alias, exact: true })
  const directory = { kind: 'candidates', teamId, jobId }
  await expect(recruiter.getByRole('combobox', { name: 'Published opening' })).toHaveValue(jobId)
  await expect(card(recruiter)).toContainText(role)
  await expect(card(recruiter)).toContainText('Assembly')
  await expect(card(recruiter)).not.toContainText('Student')
  const { candidates } = await data(recruiter, directory)
  const person = candidates.find((c) => c.alias === alias)
  assert.ok(person && !person.threadId)
  assert.equal(candidates.length, 1, 'Use an isolated local test database for this scenario.')
  assert.ok(!JSON.stringify(person).includes('@'))
  await shot(recruiter, '12-recruiter-people')
  mark('send one in-app introduction, then open the same thread as owner')
  const intro =
    'Your repair and assembly skills stood out. Would you like to meet our workshop team in Portland?'
  await click(recruiter, 'Message ' + alias)
  await recruiter.getByRole('textbox', { name: 'First message', exact: true }).fill(intro)
  await shot(recruiter, '13-recruiter-introduction')
  await click(recruiter, 'Send introduction')
  await expect(recruiter.getByRole('log')).toContainText(intro)
  await expect(recruiter.getByText(/Waiting for a reply/)).toBeVisible()
  await expect(button(recruiter, 'Send message')).toHaveCount(0)
  const teamInbox = { kind: 'inbox', teamId }
  const [pending] = (await data(recruiter, teamInbox)).threads
  assert.ok(pending.introduced && pending.pending && !pending.canReply && !pending.appliedAt)
  const threadId = pending.id
  await click(owner, 'People')
  await click(owner, 'Open conversation with ' + alias)
  await expect(owner.getByRole('log')).toContainText(intro)
  assert.deepEqual(
    (await data(owner, teamInbox)).threads.map((t) => t.id),
    [threadId],
  )
  await expect(button(owner, 'Send message')).toHaveCount(0)

  mark('candidate opens the introduction and allows follow-up with a reply')
  await seeker.reload()
  await nav(seeker, 'Inbox')
  await click(seeker, /Finch Cycle Works/)
  await expect(seeker.getByRole('log')).toContainText(intro)
  await expect(seeker.getByRole('note', { name: 'Company introduction' })).toBeVisible()
  await shot(seeker, '14-mobile-introduction')
  const reply = 'I’d love to meet the team. I help repair bikes at our campus workshop.'
  await write(seeker, reply)
  await expect(recruiter.getByRole('log')).toContainText(reply, { timeout: 21000 })
  await expect(button(recruiter, 'Send message')).toBeVisible()
  const accepted = (await data(recruiter, teamInbox)).threads[0]
  assert.ok(accepted.id === threadId && accepted.canReply && !accepted.pending && !accepted.appliedAt)

  mark('a private save creates no application')
  await nav(seeker, 'Discover')
  await click(seeker, 'Direct posts')
  await expect(seeker.locator('.jobCard')).toHaveAttribute('data-id', jobId)
  await expect(button(seeker.locator('.jobCard'), 'Open chat')).toBeEnabled()
  await expect(button(seeker.locator('.jobCard'), 'Apply')).toBeEnabled()
  await shot(seeker, '15a-mobile-actions')
  const details = seeker.getByRole('dialog', { name: 'Job details' })
  await click(seeker, 'Details')
  await expect(button(details, 'Apply')).toBeVisible()
  await expect(button(details, 'Message team')).toBeVisible()
  await shot(seeker, '15-mobile-direct-job')
  await click(seeker, 'Close')
  await click(seeker, 'Save')
  await nav(seeker, 'Saved')
  await expect(button(seeker.locator('.rowContact'), 'Open chat')).toBeVisible()
  await expect(button(seeker.locator('.rowContact'), 'Apply')).toBeVisible()
  await seeker.locator('.rowPrimary').getByText(role).click()
  await expect
    .poll(
      async () =>
        (await personalState()).decisions.some((d) => d.jobId === jobId && d.choice === 'save'),
      { timeout: 12000 },
    )
    .toBe(true)
  assert.equal((await personalState()).applications.length, 0)
  assert.ok(!(await data(recruiter, teamInbox)).threads[0].appliedAt)
  await expect(button(details, 'Apply')).toBeEnabled()
  mark('apply with the same alias, with an explicit note')
  await click(details, 'Apply')
  const name = seeker.getByLabel('Display name', { exact: true })
  await expect(name).toHaveValue(alias)
  await expect(name).not.toBeEditable()
  const note =
    'I rebuilt three bikes with our campus repair club and would love to learn more from your technicians.'
  await seeker.getByLabel('Application note', { exact: true }).fill(note)
  await shot(seeker, '16-mobile-apply')
  await click(seeker, 'Submit application')
  const receipt = (p) => p.getByText('Application submitted', { exact: true }).first()
  await expect(seeker.getByRole('log')).toContainText(note)
  await expect(receipt(seeker)).toBeVisible()
  await shot(seeker, '17-mobile-application')
  await expect(recruiter.getByRole('log')).toContainText(note, { timeout: 21000 })
  await expect(recruiter.getByRole('log')).toContainText('Application note')
  await expect(receipt(recruiter)).toBeVisible()
  await click(recruiter, 'Applications')
  await expect(button(recruiter, /Workshop Technician/)).toContainText('Application', { timeout: 21000 })
  await shot(recruiter, '18-recruiter-applications')
  const submitted = await data(recruiter, { kind: 'thread', teamId, threadId })
  assert.ok(submitted.thread.appliedAt)
  assert.deepEqual(
    submitted.messages.filter((m) => m.application).map((m) => m.body),
    [note],
  )
  assert.deepEqual(
    (await data(owner, teamInbox)).threads.map((t) => t.id),
    [threadId],
  )
  await expect
    .poll(
      async () =>
        (await personalState()).applications.some((a) => a.jobId === jobId && a.stage === 'applied'),
      { timeout: 15000 },
    )
    .toBe(true)

  mark('hiding the card removes it from People without removing the conversation')
  await nav(owner, 'Hiring')
  await expect(card(owner)).toBeVisible()
  await nav(seeker, 'Profile')
  await expect(button(seeker, /^Switch workspace, Personal/).first()).toBeVisible()
  await click(seeker, 'Hide card')
  await expect(button(seeker, 'Preview card')).toBeVisible()
  assert.equal((await data(seeker, { kind: 'visibility' })).enabled, false)
  await click(owner, 'Refresh workspace')
  await expect(owner.getByText('No profiles to show yet')).toBeVisible()
  await expect(card(owner)).toHaveCount(0)
  assert.equal((await data(recruiter, directory)).candidates.length, 0)
  const followup = 'Thanks for applying. Are you free on Tuesday morning?'
  await write(recruiter, followup)
  await nav(seeker, 'Inbox')
  await click(seeker, /Finch Cycle Works/)
  await expect(seeker.getByRole('log')).toContainText(followup)
  await shot(seeker, '19-mobile-inbox')

  mark('revoke the assigned recruiter while their inbox is open')
  await click(owner, 'Team')
  await click(owner, 'Remove Sky')
  await click(owner, 'Remove recruiter')
  await expect(recruiter.getByRole('log')).toHaveCount(0, { timeout: 21000 })
  await expect(recruiter.getByText(/campus workshop|Tuesday morning|campus repair club/)).toHaveCount(0)
  for (const action of [teamInbox, directory, { kind: 'thread', teamId, threadId }]) {
    assert.equal((await call(recruiter, action)).status, 403)
  }
  assert.equal((await data(owner, { kind: 'thread', teamId, threadId })).messages.at(-1).body, followup)

  mark('review the owner verification form without submitting evidence')
  await click(owner, 'Company')
  const review = owner.getByRole('link', { name: 'Request verification' })
  await expect(review).toHaveAttribute('href', '/review')
  await shot(owner, '20-company-status')
  await review.click()
  await expect(owner.getByRole('heading', { name: 'Company verification' })).toBeVisible()
  await expect(owner.getByLabel('Evidence of representation')).toBeVisible()
  await expect(owner.getByRole('heading', { name: company })).toBeVisible()
  await shot(owner, '21-company-verification')
  mark('outreach and application flows passed')
} catch (e) {
  if (seeker && stage === 'a private save creates no application') {
    console.error(
      'QA focus controls',
      await seeker.locator('dialog button,.jobCard button').allTextContents(),
    )
  }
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
  if (seeker)
    await call(seeker, { kind: 'visibility' })
      .then(
        ({ data }) =>
          data.enabled &&
          call(seeker, {
            kind: 'setVisibility',
            version: data.version,
            enabled: false,
            headline: '',
            skills: [],
          }),
      )
      .catch(() => {})
  if (owner && teamId && jobId) await call(owner, { kind: 'close', teamId, jobId }).catch(() => {})
  await browser.close()
  for (const email of emails) {
    const users = await clerk.users.getUserList({ emailAddress: [email] })
    for (const u of users.data)
      if (u.emailAddresses.some((e) => e.emailAddress === email)) await clerk.users.deleteUser(u.id)
  }
  console.log('Temporary accounts cleaned', emails.length)
}

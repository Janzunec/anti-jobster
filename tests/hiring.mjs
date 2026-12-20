// CHROME_CHANNEL=chrome node tests/hiring.mjs
// Client-only Playwright fixture, with in-memory TSX loading via tsx's esbuild dependency.
// All requests are intercepted. No server, credentials, database or live company required.
import { build as compileFixture } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

const fixture = await compileFixture({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import Hiring from './app/hiring/Hiring'
      import WorkspaceSwitch from './app/workspace-switch'
      const root=createRoot(document.querySelector('#root'))
      window.show=(userId, inviteToken, team=null) => root.render(
        <main><header>Hiring</header><Hiring userId={userId} team={team} inviteToken={inviteToken}
          onTeam={t=>window.show(userId,undefined,t)}
          onInbox={threadId=>window.entered=threadId??'inbox'} onPersonal={()=>window.entered='personal'}/></main>
      )
      window.shell=(team,hiring)=>{
        const trigger=<WorkspaceSwitch team={team} hiring={hiring} onOpen={()=>window.entered='switch'}/>
        root.render(<>
          <aside><div className="brand">Anti-Jobster</div>{trigger}
            <nav className="signedNav"><button>Inbox</button></nav>
          </aside>
          <main><header className="soundHeader">{trigger}<div className="tools">
            <button type="button" className="soundSwitch">♫</button>
            {hiring ? <div className="mobileAccount"><button>Account</button></div> :
              <><button className="btn undo" aria-label="Undo">↺</button><button className="btn filters" aria-label="Filters">⚙</button></>}
          </div></header></main>
        </>)
      }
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
const page = await browser.newPage({ viewport: { width: 1360, height: 840 }, serviceWorkers: 'block' })
page.setDefaultTimeout(4000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const origin = 'https://hiring.invalid'
const token = 'a'.repeat(43)
const revoked = 'b'.repeat(43)
const stale = 'c'.repeat(43)
const expiry = new Date(Date.now() + 48 * 3600 * 1000).toISOString()
const company = { id: randomUUID(), name: 'North Station', website: '', about: '', role: 'owner' }
const recruiter = { name: 'Alex', id: randomUUID(), role: 'recruiter' }
const view = {
  team: company,
  members: [{ id: randomUUID(), name: 'Bea', role: 'owner' }, recruiter],
  openings: [],
  invites: [],
}
const jobId = 'native-' + randomUUID()
const secondJobId = 'native-' + randomUUID()
const person = {
  id: randomUUID(),
  alias: 'River',
  headline: 'Coach driver',
  skills: ['Driving', 'Safety', 'Repair', 'Transit', 'Planning', 'Inspection', 'Navigation'],
  evidence: ['Shared skill · Driving'],
  threadId: null,
}
const contacted = {
  id: randomUUID(),
  alias: 'Blue',
  headline: 'Driver',
  skills: ['Training'],
  evidence: [],
  threadId: randomUUID(),
}
let candidates = [person, contacted]
let denied = false,
  failSend = true,
  hold = false,
  release
const calls = []
let failDraft = true
await page.route('**/*', async (route) => {
  const req = route.request()
  if (req.url() === origin + '/')
    return route.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
    })
  if (req.url() !== origin + '/api/network') return route.abort()
  const a = req.postDataJSON()
  calls.push(a)
  const success = (json) => route.fulfill({ json })
  const fail = (error) => route.fulfill({ status: 403, json: { error } })
  const owner = req.headers()['x-seeker'] === 'owner'
  switch (a.kind) {
    case 'createTeam':
      return success(company)
    case 'preview':
      if (a.token === stale)
        return success({
          company: company.name,
          name: 'Alex',
          verified: true,
          expiresAt: new Date(0).toISOString(),
        })
      return a.token === token
        ? success({ company: company.name, name: 'Alex', expiresAt: expiry })
        : fail('Invitation expired or revoked.')
    case 'join':
      return success({ ...company, role: 'recruiter' })
    case 'team':
      return success(
        owner
          ? view
          : { ...view, team: { ...company, role: 'recruiter' }, members: [recruiter], invites: [] },
      )
    case 'candidates': {
      if (denied) return fail('Assignment removed.')
      if (hold) {
        hold = false
        await new Promise((resolve) => {
          release = resolve
        })
      }
      return success({ candidates: a.jobId === jobId ? candidates : [] })
    }
    case 'outreach': {
      if (failSend) {
        failSend = false
        return route.fulfill({ status: 503, json: { error: 'Please retry.' } })
      }
      person.threadId = randomUUID()
      return success({ threadId: person.threadId })
    }
    case 'saveOpening':
      if (failDraft) {
        failDraft = false
        return fail('Could not save this opening.')
      }
      view.openings = [
        { id: jobId, status: 'draft', publishedAt: null, ...view.openings[0], ...a.opening },
      ]
      break
    case 'assign':
      view.openings[0].assignee = a.assignee
      break
    case 'publish':
      Object.assign(view.openings[0], { status: 'published', publishedAt: new Date().toISOString() })
      break
    case 'close':
      view.openings[0].status = 'closed'
      break
    case 'invite':
      view.invites = [{ id: randomUUID(), name: a.name, expiresAt: expiry }]
      return success({ token: revoked })
    case 'cancelInvite':
      view.invites = view.invites.filter((i) => i.id !== a.inviteId)
      break
    case 'removeMember':
      view.members = view.members.filter((m) => m.id !== a.memberId)
      break
    case 'updateTeam':
      company.name = a.name
      return success(company)
    default:
      errors.push('Unknown action ' + a.kind)
      return fail('Unexpected action')
  }
  return success({ ok: true })
})
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const label = (name) => page.getByLabel(name)
const dialog = page.getByRole('dialog')
const layout = async () => {
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('section, article, dialog, div, fieldset')].some(
      (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
    ),
  )
  assert.equal(clipped, false, 'No clipped forms or panels')
}
try {
  await page.goto(origin)
  await page.addStyleTag({ content: await readFile('app/globals.css', 'utf8') })
  await page.addStyleTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: fixture.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await page.evaluate(() => window.show('owner'))
  await button('Job seeker view').click()
  assert.equal(await page.evaluate(() => window.entered), 'personal')
  await label('Your display name').fill('Bea')
  await label('Company name').fill(company.name)
  await layout()
  await page.locator('form').getByRole('button', { name: 'Create company' }).click()
  await expect(button('People')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Find candidates' })).toBeVisible()
  await expect(button('Job seeker view')).toHaveCount(0)
  await button('New opening').click()
  assert.deepEqual(calls[0], {
    kind: 'createTeam',
    displayName: 'Bea',
    name: company.name,
    website: '',
    about: '',
  })
  await label('Job title').fill('Bus driver')
  await label('Location').fill('Berlin')
  await label('Work arrangement').selectOption('On-site')
  await label('Employment type').selectOption('Full-time')
  await label('Job description').fill('Drive a local bus on the east route.')
  await label('Skills (optional)').fill('X'.repeat(51))
  await button('Save draft').click()
  await expect(page.getByRole('alert')).toContainText('50 characters')
  assert.equal(
    calls.some((a) => a.kind === 'saveOpening'),
    false,
  )
  await label('Skills (optional)').fill('Driving, Safety, Driving')
  await button('Save draft').click()
  await expect(page.getByRole('alert')).toContainText('Could not save')
  await expect(label('Job title')).toHaveValue('Bus driver')
  await button('Save draft').click()
  await button('People').click()
  await button('View openings').click()
  assert.equal(
    calls.some((a) => a.kind === 'candidates'),
    false,
  )
  await button('Publish').click()
  assert.equal(
    calls.some((a) => a.kind === 'publish'),
    false,
  )
  assert.deepEqual(view.openings[0].skills, ['Driving', 'Safety'])
  await button('Publish opening').click()
  await button('People').click()
  await expect(button('Message River')).toBeVisible()
  await layout()
  await button('Openings').click()
  await button('Close opening').click()
  await dialog.getByRole('button', { name: 'Close opening' }).click()
  await expect(button('Republish')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 680 })
  await layout()
  await button('Edit').click()
  await layout()
  await label('Job title').fill('City bus driver')
  await button('Save changes').click()
  await button('Republish').click()
  await button('Publish opening').click()
  await button(/Assign recruiter for City bus driver/).click()
  await label('Assigned recruiter').selectOption(recruiter.id)
  await button('Save assignment').click()
  await expect(button(/Current assignment Alex/)).toBeVisible()
  await layout()
  await button('Company').click()
  const review = page.getByRole('link', { name: 'Request verification' })
  await expect(review).toHaveAttribute('href', '/review')
  await layout()
  await button('Edit company').click()
  await label('Company name').fill('South Station')
  await button('Save company').click()
  await expect(page.getByRole('heading', { name: 'South Station', level: 2 })).toBeVisible()
  company.verified = true
  await button('Refresh workspace').click()
  await expect(page.getByText('Verified company', { exact: true }).first()).toBeVisible()
  await expect(review).toHaveCount(0)
  await button('People').click()
  await button('Message River').click()
  await expect(dialog).toContainText('South Station · Verified company')
  await button('Cancel').click()
  company.verified = false
  await button('Refresh workspace').click()
  await expect(page.getByText('Self-registered · Unverified company')).toBeVisible()
  await button('Team').click()
  await button('Invite recruiter').click()
  await label('Recruiter’s display name').fill('Chris')
  await button('Create link').click()
  await expect(label('Invitation link')).toHaveValue(origin + '/#invite=' + revoked)
  await layout()
  await button('Done').click()
  await button('Revoke invitation for Chris').click()
  await button('Revoke link').click()
  await expect(button('Revoke invitation for Chris')).toHaveCount(0)
  await button('Remove Alex').click()
  await button('Remove recruiter').click()
  await expect(button('Remove Alex')).toHaveCount(0)
  for (const a of calls.slice(1)) assert.equal(a.teamId, company.id)
  for (const a of calls.filter((a) => ['assign', 'publish', 'close'].includes(a.kind)))
    assert.equal(a.jobId, jobId)
  assert.equal(calls.filter((a) => a.kind === 'publish').length, 2)
  assert.equal(calls.filter((a) => a.kind === 'saveOpening').at(-1).opening.id, jobId)
  calls.length = 0
  await page.evaluate(() => window.show('recruiter'))
  await button('Join a team').click()
  await label('Invitation link').fill('https://other.invalid/#invite=' + token)
  await expect(page.getByRole('alert')).toContainText('complete invitation link')
  assert.deepEqual(calls, [])
  await label('Invitation link').fill(origin + '/#invite=' + revoked)
  await expect(page.getByRole('alert')).toContainText('expired or revoked')
  await label('Invitation link').fill(origin + '/#invite=' + stale)
  await expect(page.getByRole('alert')).toContainText('This invitation has expired')
  await expect(button('Accept invitation')).toBeDisabled()
  await expect(page.getByText('Verified company', { exact: true })).toBeVisible()
  await page.evaluate((t) => window.show('recruiter', t), token)
  await expect(page.getByText('Join as Alex · Recruiter')).toBeVisible()
  await expect(page.getByText('South Station')).toBeVisible()
  await layout()
  assert.deepEqual(
    calls.map((c) => c.kind),
    ['preview', 'preview', 'preview'],
  )
  await button('Accept invitation').click()
  await expect(button('People')).toHaveAttribute('aria-pressed', 'true')
  const role = page.getByRole('combobox', { name: 'Published opening' })
  const search = page.getByRole('searchbox', { name: 'Search people' })
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(button('Message River')).toBeVisible()
  assert.deepEqual(calls.slice(-3), [
    { kind: 'join', token },
    { kind: 'team', teamId: company.id },
    { kind: 'candidates', teamId: company.id, jobId },
  ])
  await expect(role).toHaveValue(jobId)
  await expect(page.getByRole('article', { name: 'River' })).toContainText('Shared skill · Driving')
  await layout()
  await button('+1 skill').click()
  await expect(page.getByText('Navigation', { exact: true })).toBeVisible()
  await button('Show fewer').click()
  await search.fill('COACH safety Navigation')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByText('Navigation', { exact: true })).toBeVisible()
  await search.fill('NoSuchSkill')
  await button('Clear search').click()
  await button('Open conversation with Blue').click()
  assert.equal(await page.evaluate(() => window.entered), contacted.threadId)
  await button('Message River').click()
  await expect(dialog).toContainText('South Station · Unverified company')
  await expect(dialog).toContainText('City bus driver')
  const message = page.getByRole('textbox', { name: 'First message', exact: true })
  const send = button('Send introduction')
  await message.fill('    ')
  await expect(send).toBeDisabled()
  await expect(message).toHaveAttribute('maxlength', '1200')
  await layout()
  const body = 'Would you like to hear about our Berlin route?'
  await message.fill(body)
  assert.equal(
    calls.some((a) => a.kind === 'outreach'),
    false,
  )
  await send.click()
  await expect(dialog.getByRole('alert')).toContainText('Please retry')
  await expect(message).toHaveValue(body)
  await send.click()
  await expect(dialog).toHaveCount(0)
  assert.equal(await page.evaluate(() => window.entered), person.threadId)
  const attempts = calls.filter((a) => a.kind === 'outreach')
  assert.equal(attempts.length, 2)
  assert.equal(typeof attempts[0].requestId, 'string')
  assert.deepEqual(attempts[1], attempts[0])
  assert.deepEqual(attempts[0], {
    kind: 'outreach',
    candidateId: person.id,
    teamId: company.id,
    jobId,
    body,
    requestId: attempts[0].requestId,
  })
  await focus()
  await expect(button('Open conversation with River')).toBeVisible()
  // Revoking consent or losing an assignment clears both the profile and unsent message.
  person.threadId = null
  await focus()
  await button('Message River').click()
  await message.fill('Unsaved text')
  candidates = [contacted]
  await focus()
  await expect(dialog).toHaveCount(0)
  await expect(button('Message River')).toHaveCount(0)
  candidates = [person, contacted]
  await focus()
  await button('Message River').click()
  await expect(message).toHaveValue('')
  denied = true
  await focus()
  await expect(page.getByRole('alert')).toContainText('Assignment removed')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(0)
  denied = false
  view.openings.push({ ...view.openings[0], id: secondJobId, title: 'Inspector' })
  await button('Refresh workspace').first().click()
  await expect(button('Message River')).toBeVisible()
  hold = true
  await focus()
  await expect.poll(() => typeof release).toBe('function')
  await role.selectOption(secondJobId)
  await expect(page.getByText('No profiles to show yet')).toBeVisible()
  release()
  await button('Refresh people').click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await role.selectOption(jobId)
  await expect(button('Message River')).toBeVisible()
  await button('Company').click()
  await expect(review).toHaveCount(0)
  await button('Openings').click()
  await expect(button('View City bus driver')).toBeVisible()
  for (const name of ['New opening', 'Edit', 'Close opening', 'Team'])
    await expect(button(name)).toHaveCount(0)
  await button('View City bus driver').click()
  await expect(dialog).toContainText('Drive a local bus')
  await expect(dialog.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await button('Go to inbox').first().click()
  assert.equal(await page.evaluate(() => window.entered), 'inbox')
  view.openings = []
  await button('Refresh workspace').click()
  await button('People').click()
  await expect(button('Check assignments')).toBeVisible()
  const longName = 'A'.repeat(90)
  for (const width of [320, 390, 880, 881, 1360]) {
    await page.setViewportSize({ width, height: 760 })
    for (const [team, hiring, name] of [
      [null, false, 'Personal'],
      [null, true, 'Hiring'],
      [{ ...company, name: longName }, true, longName],
    ]) {
      await page.evaluate(([t, h]) => window.shell(t, h), [team, hiring])
      const trigger = button('Switch workspace, ' + name)
      await expect(trigger).toHaveCount(1)
      await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
      await trigger.click()
      assert.equal(await page.evaluate(() => window.entered), 'switch')
      const box = await trigger.boundingBox()
      assert.ok(box.width >= 116 && box.height >= 44)
      const parent = await trigger.evaluate((el) => el.parentElement.tagName)
      assert.equal(parent, width <= 880 ? 'HEADER' : 'ASIDE')
      if (width <= 880) {
        assert.ok(box.width <= width * 0.42 + 0.5)
        const tools = await page.locator('.tools').boundingBox()
        assert.ok(box.x + box.width <= tools.x && tools.x + tools.width <= width)
        await expect(button(hiring ? 'Account' : 'Filters')).toBeVisible()
      }
      await expect(button('Inbox')).toBeVisible()
      if (team)
        assert.ok(await trigger.locator('strong').evaluate((el) => el.scrollWidth > el.clientWidth))
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Hiring fixture passed at 1360px and 320px, workspace switching from 320px through 1360px. Checked company, openings, recruiter access, invitation previews, People filters, private outreach retries and stale results.',
  )
} finally {
  await browser.close()
}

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
      const root=createRoot(document.querySelector('#root'))
      window.show=(userId, inviteToken, team=null) => root.render(
        <Hiring userId={userId} team={team} inviteToken={inviteToken}
          onTeam={t=>window.show(userId,undefined,t)}
          onInbox={()=>window.entered='inbox'} onPersonal={()=>window.entered='personal'}/>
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
const calls = []
let failDraft = true
await page.route('**/*', async (route) => {
  const req = route.request()
  if (req.url() === origin + '/')
    return route.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width, initial-scale=1"><main><header>Hiring</header><div id="root"></div></main>',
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
        return success({ company: company.name, name: 'Alex', expiresAt: new Date(0).toISOString() })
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
  await label('Your display name').fill('Bea')
  await label('Company name').fill(company.name)
  await layout()
  await page.locator('form').getByRole('button', { name: 'Create company' }).click()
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
  await button('Publish').click()
  assert.equal(
    calls.some((a) => a.kind === 'publish'),
    false,
  )
  assert.deepEqual(view.openings[0].skills, ['Driving', 'Safety'])
  await button('Publish opening').click()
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
  await button('Edit company').click()
  await label('Company name').fill('South Station')
  await button('Save company').click()
  await expect(page.getByRole('heading', { name: 'South Station', level: 2 })).toBeVisible()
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
  await page.evaluate((t) => window.show('recruiter', t), token)
  await expect(page.getByText('Join as Alex · Recruiter')).toBeVisible()
  await expect(page.getByText('South Station')).toBeVisible()
  await layout()
  assert.deepEqual(
    calls.map((c) => c.kind),
    ['preview', 'preview', 'preview'],
  )
  await button('Accept invitation').click()
  await expect(button('View City bus driver')).toBeVisible()
  assert.deepEqual(calls.slice(-2), [
    { kind: 'join', token },
    { kind: 'team', teamId: company.id },
  ])
  for (const name of ['New opening', 'Edit', 'Close opening', 'Team'])
    await expect(button(name)).toHaveCount(0)
  await button('View City bus driver').click()
  await expect(dialog).toContainText('Drive a local bus')
  await expect(dialog.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await button('Go to inbox').click()
  assert.equal(await page.evaluate(() => window.entered), 'inbox')
  await button('Job seeker view').click()
  assert.equal(await page.evaluate(() => window.entered), 'personal')
  assert.deepEqual(errors, [])
  console.log(
    'Hiring fixture passed at 1360px and 320px. Company setup, drafts, publishing, permissions, assignments, invite previews and explicit acceptance checked.',
  )
} finally {
  await browser.close()
}

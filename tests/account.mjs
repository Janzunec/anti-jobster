import { chromium, expect } from '@playwright/test'
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright'
import { createClerkClient } from '@clerk/backend'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
const url = 'http://localhost:3211'
const { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishableKey, CLERK_SECRET_KEY: secretKey } = process.env
if (
  !secretKey?.startsWith('sk_test_') ||
  !publishableKey?.startsWith('pk_test_') ||
  process.env.RUN_TEST_ACCOUNT !== '1'
)
  throw Error('Use an isolated development Clerk instance and opt in to one temporary test account.')
const email = 'aj-' + randomUUID() + '+clerk_test@example.com'
const password = randomUUID() + 'Z1!'
const client = createClerkClient({ secretKey, publishableKey })
await clerkSetup({ publishableKey, secretKey, dotenv: false })
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const p = await browser.newPage({ viewport: { width: 1360, height: 840 } })
p.setDefaultTimeout(11000)
await setupClerkTestingToken({ page: p })
p.on('response', (r) => {
  if (r.url() === url + '/api/state') console.log(r.request().method(), r.status())
})
const submit = () => p.locator('.cl-formButtonPrimary').first().click()
const signOut = async () => {
  await p.locator('.cl-userButtonTrigger:visible').click()
  await p.locator('.cl-userButtonPopoverActionButton__signOut').click()
  await expect(p.locator('.account .btn')).toBeVisible({ timeout: 15000 })
}
const api = async () => await p.evaluate(async () => await (await fetch('/api/state')).json())
const revision = async (n) => {
  await expect.poll(async () => (await api()).state?.revision, { timeout: 13000 }).toBe(n)
}
const nav = (name) => p.locator('nav').getByText(name).click()
const click = (s) => p.locator(s).first().click()
try {
  assert.equal((await p.request.get(url + '/api/state')).status(), 401)
  await p.goto(url)
  await click('.account .btn')
  await p.getByText('Create account', { exact: true }).click()
  // The verification field may render before Clerk has prepared the no-email code.
  const prepared = p
    .waitForResponse((r) => new URL(r.url()).pathname.endsWith('/prepare_verification') && r.ok())
    .catch(() => null)
  await p.locator('input[name=emailAddress]').fill(email)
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
  assert.ok(await prepared, 'Test verification must be ready before entering the code')
  await p.keyboard.type('424242')
  await p.locator('.cl-userButtonTrigger:visible').waitFor({ timeout: 15000 })
  await revision(0)
  console.log('Registered and verified a temporary Clerk user')
  await p.getByRole('button', { name: 'Job seeker', exact: true }).click()
  await p.getByRole('button', { name: 'Student', exact: true }).click()
  await p.getByRole('button', { name: 'Next', exact: true }).click()
  await p.getByLabel('Target role', { exact: true }).waitFor()
  await p.reload()
  await p.getByLabel('Target role', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Next', exact: true }).click()
  await p.getByRole('button', { name: 'Next', exact: true }).click()
  await p.getByRole('button', { name: 'Show my jobs', exact: true }).click()
  await revision(1)
  await p.waitForSelector('.jobCard')
  let dropped = false
  await p.route('**/api/state', async (route) => {
    if (route.request().method() === 'PATCH' && !dropped) {
      dropped = true
      const result = await route.fetch()
      assert.equal(result.status(), 200)
      return route.abort('failed')
    }
    return route.continue()
  })
  await click('.pass')
  await pageRetry()
  async function pageRetry() {
    await p.getByText('Retry', { exact: true }).click()
    await p.locator('.alert').waitFor({ state: 'hidden' })
  }
  await revision(2)
  await click('.undo')
  await revision(3)
  await p.unroute('**/api/state')
  console.log('Replayed lost acknowledgement once and undid the pass')
  const first = await p.locator('.jobCard').getAttribute('data-id')
  await click('.save')
  await click('.pass')
  await click('.undo')
  await revision(6)
  const { state, userId, gold } = await api()
  assert.equal(gold, false)
  assert.equal(state.decisions.length, 1)
  assert.equal(state.decisions[0].jobId, first)
  assert.equal(state.applications.length, 0)
  const status = await p.evaluate(
    async (user) =>
      Promise.all(
        [
          ['different-user', { revision: 3, change: { kind: 'resetPasses' } }],
          [user, { revision: 3, change: { kind: 'resetPasses', userId: 'other' } }],
          [user, { revision: 1, change: { kind: 'resetPasses' } }],
        ].map(
          async ([id, data]) =>
            (
              await fetch('/api/state', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'x-seeker': id },
                body: JSON.stringify(data),
              })
            ).status,
        ),
      ),
    userId,
  )
  assert.deepEqual(status, [403, 400, 409])
  await nav('Saved')
  await click('.rowActions .textBtn')
  await p.locator('textarea').fill('Demo note')
  await click('.modalFoot .yellow')
  await nav('Applications')
  await click('.rowActions .textBtn')
  await p.locator('select').selectOption('interviewing')
  await click('.modalFoot .yellow')
  await nav('Profile')
  await p.locator('input[placeholder*="Junior"]').fill('Technician')
  await p.locator('textarea').fill('Troubleshooting, Quality control')
  await click('.fields .btn.yellow')
  await click('.wide')
  await p.locator('input[placeholder="City, region or country"]').fill('McCarran')
  await click('.modalFoot .yellow')
  await revision(10)
  const before = await api()
  assert.equal(before.state.applications[0].stage, 'interviewing')
  assert.equal(before.state.profile.headline, 'Technician')
  assert.equal(before.state.filters.location, 'McCarran')
  console.log('Scoped writes, undo, separate tracking, filtering, revision and payload guards passed')
  await signOut()
  await expect(p.locator('.account')).toContainText('Guest mode')

  await expect
    .poll(async () => await p.evaluate(async () => (await fetch('/api/state')).status))
    .toBe(401)
  await click('.account .btn')
  await click('dialog .btn.ink')
  await p.locator('input[name=identifier]').fill(email)
  await submit()
  await p.locator('input[name=password]').fill(password)
  await submit()
  await p.locator('.cl-userButtonTrigger:visible').waitFor({ timeout: 15000 })
  await revision(10)
  assert.deepEqual((await api()).state, before.state)
  await expect(p.locator('.jobCard .where')).toContainText('McCarran')
  await nav('Applications')
  await expect(p.locator('.rowNotes')).toHaveText('Demo note')
  await signOut()
  console.log('Signed out, signed in and restored account and filtered deck')
} catch (err) {
  console.error(
    'Test failed:',
    err.name,
    err.message.split('\n')[0].replaceAll(email, '[test email]').replaceAll(password, '[redacted]'),
  )
  console.log(
    'Visible controls',
    await p
      .locator('input:visible')
      .evaluateAll((nodes) => nodes.map((x) => [x.name, x.autocomplete, x.type])),
  )
  console.log(
    'Visible errors',
    (await p.locator('.cl-formFieldErrorText,.cl-alertText,.alert').allTextContents()).map((s) =>
      s.replaceAll(email, '[test email]').slice(0, 100),
    ),
  )
  process.exitCode = 1
} finally {
  await browser.close()
  const users = await client.users.getUserList({ emailAddress: [email] })
  for (const u of users.data)
    if (u.emailAddresses.some((e) => e.emailAddress === email)) await client.users.deleteUser(u.id)
  console.log('Temporary Clerk test accounts cleaned:', users.data.length)
}

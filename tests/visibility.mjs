// CHROME_CHANNEL=chrome node tests/visibility.mjs
// Browser-only component check. All requests are intercepted in memory.
import { build as fixture } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const app = await fixture({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import Visibility from './app/visibility/Visibility'
      import Setup from './app/onboarding/Setup'
      import {emptyAnswers} from './app/onboarding/data'
      const root=createRoot(document.querySelector('#root'))
      let screen=0
      window.show=(userId,headline,skills)=>root.render(<main><div className="mainList">
        <Visibility userId={userId} headline={headline} skills={skills} />
      </div></main>)
      window.review=(headline,skills,owner='one')=>{
        window.finished=false
        window.choice=null
        const data={...emptyAnswers,headline,skills,currentTitle:'Private title',situation:'Student',locations:['Berlin'],
          step:4,revision:0,version:0,draft:null,shouldOnboard:true,completed:false}
        if (owner==='one') screen++
        root.render(<Setup userId={owner} key={screen} initial={data} onHire={()=>{}}
          onComplete={(_,optIn)=>{window.finished=true;window.choice=optIn??null}}/>)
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
const origin = 'https://visibility.invalid'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, serviceWorkers: 'block' })
page.setDefaultTimeout(4500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const cards = {
  one: { enabled: false, headline: '', skills: [], version: 0, alias: 'Candidate ABC123' },
  two: {
    enabled: true,
    headline: 'Technician',
    skills: ['Forklift'],
    version: 1,
    alias: 'Candidate XYZ987',
  },
}
const updates = []
const setups = []
let failure = 0
let blockSetup = false
await page.route('**/*', async (r) => {
  const req = r.request()
  if (req.url() === origin + '/')
    return r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
    })
  if (req.url() === origin + '/mark.svg')
    return r.fulfill({ contentType: 'image/svg+xml', body: await readFile('public/mark.svg') })
  if (req.url() !== origin + '/api/network' && req.url() !== origin + '/api/setup') return r.abort()
  const owner = req.headers()['x-seeker']
  const action = req.postDataJSON()
  if (req.url() === origin + '/api/setup') {
    setups.push(action)
    if (blockSetup) return r.fulfill({ status: 503, json: {} })
    return r.fulfill({
      json: {
        userId: owner,
        setup: {
          ...action.answers,
          step: action.step,
          version: action.version + 1,
          revision: action.complete ? 1 : 0,
          draft: action.complete ? null : action.answers,
          completed: action.complete,
          shouldOnboard: !action.complete,
        },
      },
    })
  }
  if (failure) {
    const status = failure
    failure = 0
    return r.fulfill({ status, json: { error: 'Fixture failure' } })
  }
  if (action.kind === 'setVisibility') {
    updates.push(action)
    if (action.version !== cards[owner].version)
      return r.fulfill({ status: 409, json: { error: 'Conflict' } })
    Object.assign(cards[owner], {
      enabled: action.enabled,
      headline: action.headline,
      skills: action.skills,
      version: action.version + 1,
    })
  } else if (JSON.stringify(action) !== '{"kind":"visibility"}') errors.push('Unexpected request')
  return r.fulfill({ json: cards[owner] })
})
const btn = (name) => page.getByRole('button', { name, exact: true })
const input = (name) => page.getByLabel(name, { exact: true })
const preview = page.getByRole('group', { name: 'Recruiter card preview' })
const checkbox = page.getByRole('checkbox', { name: 'Share my card with recruiters' })
const profile = (user = 'one', title = 'Junior designer') =>
  page.evaluate(([u, t]) => window.show(u, t, ['Figma']), [user, title])
const review = (title = 'Product designer') =>
  page.evaluate((t) => window.review(t, ['Figma', 'Research']), title)
const finish = async (label) => {
  await btn(label).click()
  await page.waitForFunction(() => window.finished)
  return page.evaluate(() => window.choice)
}
async function layout(button) {
  await btn(button).scrollIntoViewIfNeeded()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  const box = await btn(button).boundingBox()
  assert.ok(
    box &&
      box.x >= 0 &&
      box.x + box.width <= page.viewportSize().width &&
      box.y >= 0 &&
      box.y + box.height <= page.viewportSize().height,
  )
}

try {
  await page.goto(origin)
  await page.addStyleTag({ content: await readFile('app/globals.css', 'utf8') })
  await page.addStyleTag({ content: app.outputFiles.find((f) => f.path.endsWith('.css')).text })
  await page.addScriptTag({ content: app.outputFiles.find((f) => f.path.endsWith('.js')).text })
  await profile()
  await btn('Preview card').click()
  await expect(preview).toContainText('Candidate ABC123')
  await expect(preview).toContainText('Junior designer')
  await expect(preview).toContainText('Figma')
  await layout('Share card')
  for (const entry of [
    '',
    'person@example.org',
    'https://test.example',
    '555 123 6789',
    'dev.example',
  ]) {
    await input('Shared target role').fill(entry)
    await expect(btn('Share card')).toBeDisabled()
  }
  await input('Shared target role').fill('Frontend developer')
  await input('Shared skills').fill('a'.repeat(51))
  await expect(btn('Share card')).toBeDisabled()
  await input('Shared skills').fill('C++, Node.js, C++, CSS')
  await expect(preview.locator('li')).toHaveText(['C++', 'Node.js', 'CSS'])
  await page.setViewportSize({ width: 320, height: 568 })
  await layout('Share card')
  assert.equal(updates.length, 0)
  await btn('Share card').click()
  await btn('Hide card').waitFor()
  assert.deepEqual(updates, [
    {
      kind: 'setVisibility',
      version: 0,
      enabled: true,
      headline: 'Frontend developer',
      skills: ['C++', 'Node.js', 'CSS'],
    },
  ])
  await profile('one', 'Marketing associate')
  await expect(preview).toContainText('Frontend developer')
  await btn('Edit card').click()
  await expect(input('Shared target role')).toHaveValue('Frontend developer')
  await input('Shared target role').fill('Backend developer')
  await btn('Cancel').click()
  await expect(preview).toContainText('Frontend developer')
  assert.equal(updates.length, 1)
  await btn('Edit card').click()
  await input('Shared target role').fill('Software engineer')
  await btn('Save shared card').click()
  await btn('Hide card').waitFor()
  assert.equal(cards.one.headline, 'Software engineer')
  failure = 409
  await btn('Hide card').click()
  await expect(page.getByRole('alert')).toContainText('changed elsewhere')
  await expect(page.getByText('Off', { exact: true })).toHaveCount(0)
  await btn('Reload visibility').click()
  await btn('Hide card').click()
  await btn('Preview card').waitFor()
  assert.deepEqual(updates.at(-1), {
    kind: 'setVisibility',
    version: 2,
    enabled: false,
    headline: '',
    skills: [],
  })
  await profile('two')
  await expect(preview).toContainText('Candidate XYZ987')
  await expect(preview).not.toContainText('Candidate ABC123')

  await review()
  await expect(checkbox).not.toBeChecked()
  await expect(preview).toContainText('Candidate ABC123')
  await expect(preview).not.toContainText(/Private title|Student|Berlin/)
  await expect(preview.locator('li')).toHaveText(['Figma', 'Research'])
  await layout('Show my jobs')
  await checkbox.focus()
  await page.keyboard.press('Space')
  await layout('Share & finish')
  await btn('Edit goals').click()
  await input('Target role').fill('UX designer')
  await btn('Review').click()
  await expect(checkbox).not.toBeChecked()
  await expect(preview).toContainText('UX designer')
  await checkbox.check()
  blockSetup = true
  await btn('Share & finish').click()
  await page.getByRole('alert').waitFor()
  assert.equal(await page.evaluate(() => window.finished), false)
  blockSetup = false
  assert.deepEqual(await finish('Share & finish'), {
    version: 3,
    headline: 'UX designer',
    skills: ['Figma', 'Research'],
  })
  for (const payload of setups) {
    assert.deepEqual(Object.keys(payload).sort(), ['answers', 'complete', 'revision', 'step', 'version'])
    assert.doesNotMatch(JSON.stringify(payload), /optIn|visibility|alias|enabled/i)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await review('')
  await expect(checkbox).toBeDisabled()
  assert.equal(await finish('Show my jobs'), null)
  await review('person@example.org')
  await expect(checkbox).toBeDisabled()
  await expect(preview).toHaveCount(0)
  assert.equal(await finish('Show my jobs'), null)
  await review()
  await checkbox.check()
  await page.evaluate(() => window.review('Shift lead', ['Production'], 'two'))
  await page.getByText('See current card').click()
  await expect(preview).toContainText('Candidate XYZ987')
  await expect(page.getByText('Product designer', { exact: false })).toHaveCount(0)
  assert.equal(await finish('Show my jobs'), null)
  await review()
  await expect(checkbox).not.toBeChecked()
  assert.equal(await finish('Show my jobs'), null)
  failure = 503
  await review()
  await btn('Reload visibility').waitFor()
  assert.equal(await finish('Show my jobs'), null)
  cards.one.enabled = true
  cards.one.headline = 'Separate card'
  await review()
  await page.getByText('See current card').click()
  await expect(preview).toContainText('Separate card')
  await expect(checkbox).toHaveCount(0)
  assert.equal(await finish('Show my jobs'), null)
  assert.equal(updates.length, 3, 'Only explicit profile commands wrote visibility')
  assert.deepEqual(errors, [])
  console.log(
    'Passed visibility preview, validation, account switch, publish/edit/hide, conflict, private drafts and independent consent across desktop and mobile.',
  )
} finally {
  await browser.close()
}

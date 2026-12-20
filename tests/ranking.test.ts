import { checkCatalog, checks } from './ranking-check'
import test from 'node:test'
import assert from 'node:assert/strict'
import { reduceChange } from '../lib/changes'
import { matchesFilters, rankJobs } from '../lib/rank'
import { defaultFilters, emptyState, type Job, type State } from '../lib/types'
import { catalog, evaluate, forProfile, lexical, role, scenarios } from './ranking-fixture'

const pick = (id: string) => catalog.find((job) => job.id === id)!
const ids = (jobs: Job[], state: State = emptyState) => rankJobs(jobs, state).map((row) => row.job.id)
const choose = (job: Job, choice: 'pass' | 'save' | 'clear', state = emptyState) =>
  reduceChange(state, { kind: 'choose', jobId: job.id, choice }, job)

test('cold start keeps the first option, handles an empty catalog and never mutates the feed', () => {
  const snapshot = structuredClone(catalog)
  assert.deepEqual(ids([]), [])
  const cold = ids(catalog)
  assert.equal(cold[0], catalog[0].id)
  assert.equal(cold.length, catalog.length)
  assert.deepEqual(ids(catalog), cold)
  assert.deepEqual(catalog, snapshot)
})

test('same canonical URL, normalized role copies and previously seen roles are suppressed', () => {
  const original = pick('web')
  const sameRole = {
    ...original,
    id: 'web2',
    url: 'https://example.test/jobs/web2',
    title: '  FRONT-END DEVELOPER  ',
  }
  const sameLink = {
    ...original,
    id: 'web3',
    title: 'Web development role',
    url: original.url + '?utm_source=external',
  }
  const otherCity = {
    ...sameRole,
    id: 'web4',
    location: 'London',
    url: 'https://example.test/jobs/web4',
  }
  const jobs = [original, sameRole, sameLink, otherCity]
  assert.deepEqual(ids(jobs), [original.id, otherCity.id])
  for (const choice of ['save', 'pass'] as const) {
    assert.deepEqual(ids(jobs, choose(original, choice)), [otherCity.id])
  }
})

test('hard filters use explicit evidence, even when the profile would favor the excluded jobs', () => {
  const base = {
    ...pick('web'),
    company: 'Quartz',
    mode: 'Remote',
    location: 'Berlin, Germany',
    type: 'Full-time',
    salary: '€60k – €80k',
  }
  const filters = {
    ...defaultFilters,
    modes: ['Remote'],
    types: ['Full-time'],
    location: 'EU',
    hasSalary: true,
    exclude: 'contract, agency',
  }
  const variants = [
    { mode: 'Hybrid' },
    { mode: '' },
    { salary: '' },
    { location: 'Remote, US only' },
    { location: '' },
    { type: 'Contract' },
    { type: '' },
    { title: 'Agency Frontend Developer' },
    { summary: 'Full-time contract role.' },
  ].map((v, i) => ({ ...base, ...v, id: 'alt' + i, company: 'Brand' + i, url: base.url + i }))
  const candidate = { ...base, title: 'Permanent Front-end Developer' }
  assert.equal(matchesFilters(candidate, filters), true)
  for (const job of variants) assert.equal(matchesFilters(job, filters), false, job.id)
  assert.deepEqual(ids([...variants, candidate], { ...forProfile(scenarios[0].profile), filters }), [
    candidate.id,
  ])
})

test('query can combine case-insensitive terms from title, company, summary, skills and department', () => {
  const ui = { ...pick('ui'), company: 'Cedar' }
  const filters = { ...defaultFilters, query: 'ceDar ENGINEERing accessible React ui' }
  assert.equal(matchesFilters(ui, filters), true)
  assert.equal(matchesFilters(ui, { ...filters, query: filters.query + ' Kotlin' }), false)
  assert.equal(matchesFilters(ui, { ...filters, location: 'toRoNto' }), true)
})

test('missing metadata stays eligible without hard restrictions and cannot support an invented reason', () => {
  const sparse = role('unknown', 'Data Analyst', '', [], '', { location: '' })
  const [result] = rankJobs([sparse], forProfile(scenarios[2].profile))
  assert.equal(result.job.id, sparse.id)
  assert.doesNotMatch(result.reasons.join(' '), /remote|hybrid|tableau|python|\bSQL\b|\d+%/i)
  const [matched] = rankJobs([pick('analytics')], forProfile(scenarios[2].profile))
  assert.match(matched.reasons.join(' '), /Tableau|SQL|Python|Data Analyst/i)
  assert.doesNotMatch(matched.reasons.join(' '), /\d+%/)
})

test('recognizes transferable skills in adjacent occupations', () => {
  const candidates = ['ml', 'pm', 'acct', 'support', 'content', 'pd', 'bi'].map(pick)
  const ux = forProfile({ headline: 'UX Researcher', skills: ['Interviews', 'User research', 'Figma'] })
  assert.equal(ids(candidates, ux)[0], 'pd')
  assert.equal(ids(candidates, forProfile(scenarios[2].profile))[0], 'bi')
})

test('Go language skills do not point to go-to-market sales', () => {
  const sales = role(
    'gtm',
    'Go-to-Market Engineer',
    'Sales',
    [],
    'Go to market with our commercial team.',
  )
  const dev = role(
    'dev',
    'Backend Developer',
    'Engineering',
    ['Golang'],
    'Build a high throughput network service.',
  )
  const s = forProfile({ headline: '', skills: ['Go'] })
  assert.equal(ids([sales, dev], s)[0], dev.id)
  assert.equal(matchesFilters(sales, { ...defaultFilters, query: 'Go' }), false)
})

test('a junior React goal favors attainable work over principal-level keyword repetition', () => {
  const senior = role(
    'lead',
    'Principal Frontend Engineer',
    'Engineering',
    ['React', 'TypeScript', 'CSS'],
    'Own React architecture across the frontend organization and mentor junior engineers.',
  )
  const junior = role(
    'entry',
    'Junior UI Engineer',
    'Engineering',
    ['React', 'CSS'],
    'Build components with support from a mentor.',
  )
  const target = forProfile({
    headline: 'Junior Frontend Engineer',
    skills: ['React', 'TypeScript', 'CSS'],
  })
  assert.equal(ids([senior, junior], target)[0], junior.id)
})

test('a save or an application boosts similar roles, and undo reverses learning', () => {
  const seed = pick('analytics')
  const jobs = [pick('brand'), pick('support'), pick('bi'), seed]
  const saved = choose(seed, 'save')
  const applied = reduceChange(
    emptyState,
    { kind: 'track', jobId: seed.id, stage: 'applied', notes: '' },
    seed,
  )
  for (const state of [saved, applied]) {
    const order = ids(jobs, state)
    assert.equal(order[0], 'bi')
    assert.ok(!order.includes(seed.id))
    assert.equal(ids(jobs, { ...state, filters: { ...defaultFilters, learn: false } })[0], 'brand')
  }
  assert.deepEqual(rankJobs(jobs, choose(seed, 'clear', saved)), rankJobs(jobs, emptyState))
  assert.equal(saved.applications.length, 0)
  assert.equal(applied.decisions.length, 0)
})

test('a pass with no snapshot demotes similar work and can be reset', () => {
  const seed = pick('analytics')
  const jobs = [pick('bi'), pick('growth'), pick('pd'), seed]
  const passed = choose(seed, 'pass')
  assert.equal(passed.decisions[0].snapshot, null)
  assert.notEqual(ids(jobs, passed)[0], 'bi')
  assert.ok(!ids(jobs, passed).includes(seed.id))
  assert.deepEqual(ids(jobs, reduceChange(passed, { kind: 'resetPasses' })), ids(jobs))
})

test('distinct employers are surfaced when equally relevant work would repeat', () => {
  const jobs = ['Berlin', 'Toronto', 'Paris', 'London', 'Dublin'].map((location, i) => ({
    ...pick('web'),
    location,
    company: i === 4 ? 'Pine' : 'Birch',
    id: 'w' + i,
    url: 'https://example.test/' + i,
  }))
  const ranked = rankJobs(jobs, forProfile(scenarios[0].profile))
  assert.equal(new Set(ranked.slice(0, 3).map((row) => row.job.company)).size, 2)
})

test('irrelevant identity attributes have no effect on order or reasons', () => {
  const base = choose(pick('web'), 'save', forProfile(scenarios[0].profile))
  const first = {
    ...base,
    userId: 'a',
    profile: { ...base.profile, name: 'Ara', age: 19, gender: 'female', photo: 'a.png' },
  }
  const second = {
    ...base,
    userId: 'b',
    profile: { ...base.profile, name: 'Cai', age: 61, gender: 'male', photo: 'b.png' },
  }
  assert.deepEqual(rankJobs(catalog, first), rankJobs(catalog, second))
})

// Compare identical candidate pools with no filters, separately from hard eligibility checks.
// Always report the token comparison, including cases where it wins.
for (const suite of [
  { name: 'development', profiles: scenarios, jobs: catalog },
  { name: 'separate check', profiles: checks, jobs: checkCatalog },
]) {
  test('offline relevance on ' + suite.name + ' fixtures against feed and token overlap', (t) => {
    const { profiles, jobs } = suite
    const available = new Set(jobs.map((j) => j.id))
    assert.equal(available.size, jobs.length)
    for (const { grades } of profiles) {
      for (const id of Object.keys(grades)) assert.ok(available.has(id), id)
    }
    const metrics = {
      feed: evaluate((rows) => rows, profiles, jobs),
      overlap: evaluate(lexical, profiles, jobs),
      personalized: evaluate(
        (rows, p) => rankJobs(rows, forProfile(p)).map((r) => r.job),
        profiles,
        jobs,
      ),
    }
    for (const [name, { ndcg5, precision3 }] of Object.entries(metrics)) {
      t.diagnostic(name + ' nDCG@5=' + ndcg5.toFixed(3) + ' Precision@3=' + precision3.toFixed(3))
    }
    assert.ok(metrics.personalized.ndcg5 > metrics.feed.ndcg5)
    assert.ok(metrics.personalized.precision3 > metrics.feed.precision3)
    assert.ok(metrics.personalized.ndcg5 >= 0.8, 'large regression on the fixed editorial fixture')
  })
}

test('private history never alters the next account’s order or evidence on the same job objects', () => {
  const anonymous = rankJobs(catalog, emptyState)
  const personal = rankJobs(catalog, choose(pick('web'), 'save', forProfile(scenarios[0].profile)))
  assert.notDeepEqual(anonymous, personal)
  assert.deepEqual(rankJobs(catalog, emptyState), anonymous)
})

test('prior saves can inform recommendations after an opening leaves the current feed', () => {
  const previous = pick('analytics')
  const jobs = [pick('acct'), pick('bi')]
  const saved = choose(previous, 'save')
  assert.equal(ids(jobs, saved)[0], 'bi')
  const withoutLearning = { ...saved, filters: { ...defaultFilters, learn: false } }
  assert.deepEqual(ids(jobs, withoutLearning), ids(jobs))
  const oldPass = choose(previous, 'pass')
  assert.deepEqual(ids(jobs, oldPass), ids(jobs))
})

test('whole skill names and short country codes do not match substrings', () => {
  const web = { ...pick('web'), location: 'Austin, Texas' }
  assert.equal(matchesFilters(web, { ...defaultFilters, query: 'Java' }), false)
  assert.equal(matchesFilters(web, { ...defaultFilters, location: 'US' }), false)
  assert.equal(
    matchesFilters(
      { ...web, location: 'Austin, USA' },
      { ...defaultFilters, location: 'United States' },
    ),
    true,
  )
  const cpp = { ...web, skills: ['C++'] }
  assert.equal(matchesFilters(cpp, { ...defaultFilters, query: 'C++' }), true)
  assert.equal(matchesFilters(cpp, { ...defaultFilters, query: 'C#' }), false)
})

test('links with distinct requisition parameters are distinct applications', () => {
  const first = { ...pick('web'), url: 'https://example.test/jobs?job=123' }
  const second = { ...pick('ui'), url: 'https://example.test/jobs?job=124' }
  assert.deepEqual(ids([first, second]), [first.id, second.id])
})

test('the same opening saved and later tracked produces a single implicit signal', () => {
  const job = pick('analytics')
  const track = (state: State) =>
    reduceChange(state, { kind: 'track', jobId: job.id, stage: 'applied', notes: 'private note' }, job)
  const onlyTracked = rankJobs(catalog, track(emptyState))
  const alsoSaved = rankJobs(catalog, track(choose(job, 'save')))
  assert.deepEqual(onlyTracked, alsoSaved)
  assert.doesNotMatch(JSON.stringify(alsoSaved), /private note/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Prisma } from '../generated/prisma/client'
import { NetworkError } from '../lib/network'
import type { Job } from '../lib/types'
import { eligibleCard, visibility } from '../lib/visibility'

const job = (title: string, fields: Partial<Job> = {}): Job => ({
  id: 'native-' + randomUUID(),
  title,
  company: 'Harbor Studio',
  department: '',
  source: 'Anti-Jobster',
  location: 'Berlin, Germany',
  mode: 'Hybrid',
  type: 'Full-time',
  skills: [],
  salary: '',
  posted: null,
  url: '',
  summary: '',
  ...fields,
})
const card = (headline: string, skills: string[] = []) => ({ headline, skills, filters: {}, prefs: {} })

test('whole role aliases cover service, healthcare, trades and technical vacancies', () => {
  const examples = [
    ['Customer service representative', 'Customer support agent'],
    ['Warehouse operative', 'Warehouse associate'],
    ['Retail sales associate', 'Shop assistant'],
    ['RN', 'Registered Nurse'],
    ['Maintenance electrician', 'Electrician'],
    ['Frontend software engineer', 'Software engineer'],
    ['Sr front-end developer', 'Senior frontend engineer'],
    ['Junior Front End Developer', 'Frontend engineer'],
    ['Senior full-stack software engineer', 'Full stack developer'],
    ['Site reliability engineer', 'SRE'],
    ['User experience researcher', 'UX researcher'],
    ['Machine learning engineer', 'ML developer'],
    ['Serveur de café', 'Serveur de cafe'],
    ['Pomočnik kuharja', 'Pomočnik kuharja'],
  ]
  for (const [title, headline] of examples)
    assert.deepEqual(eligibleCard(job(title), card(headline)), ['Target role · ' + headline], title)
})

test('related fields, generic words, snippets of prose or coincidental tokens are insufficient', () => {
  const misses = [
    ['Go-to-Market engineer', 'Go developer', 'Go'],
    ['Go to market partnerships', 'Accountant', 'Golang'],
    ['JavaScript engineer', 'Java engineer', 'Java'],
    ['NoSQL developer', 'Database administrator', 'SQL'],
    ['C++ developer', 'C# engineer', 'C#'],
    ['Senior account manager', 'Product manager', 'manager'],
    ['Data analyst', 'Data engineer', 'Data'],
    ['Product designer', 'Product manager', ''],
    ['Warehouse manager', 'Warehouse worker', 'worker'],
    ['Driving instructor', 'Bus driver', ''],
    ['Assistant manager', 'Assistant', ''],
    ['Kitchen designer', 'Kitchen staff', ''],
    ['Junior graphic designer', 'Senior graphic designer', ''],
    ['Engineering manager', 'Engineer', ''],
    ['Nurse practitioner', 'Nurse aide', ''],
  ]
  for (const [title, headline, skill] of misses) {
    const opening = job(title, { summary: headline + ' ' + skill, company: headline, department: skill })
    assert.deepEqual(eligibleCard(opening, card(headline, skill ? [skill] : [])), [], title)
  }
  assert.deepEqual(
    eligibleCard(
      job('Office clerk', { skills: ['Go to market', 'React.js', 'JavaScript', 'C++'] }),
      card('Driver', ['Go', 'Java', 'C']),
    ),
    [],
  )
})

test('explicit shared skills use original labels, deduplicate aliases and never score people', () => {
  const posting = job('Backend Developer', {
    skills: ['Golang', 'Node.js', 'PostgreSQL', 'JavaScript', 'Rust'],
  })
  assert.deepEqual(
    eligibleCard(posting, card('Backend engineer', ['Go', 'Golang', 'NodeJS', 'JS', 'Rust'])),
    ['Target role · Backend engineer', 'Shared skills · Go, NodeJS, JS'],
  )
  assert.deepEqual(eligibleCard(job('Golang developer'), card('Web engineer', ['Go'])), [
    'Shared skill · Go',
  ])
  assert.deepEqual(eligibleCard(job('Technical writer', { skills: ['C#'] }), card('Trainer', ['C#'])), [
    'Shared skill · C#',
  ])
  assert.deepEqual(
    eligibleCard(
      job('Hotel receptionist', { skills: ['Customer service'] }),
      card('Cashier', ['Customer support']),
    ),
    ['Shared skill · Customer support'],
  )
  assert.deepEqual(
    eligibleCard(job('Office manager', { skills: ['Scheduling'] }), card('Dispatcher', ['Scheduling'])),
    ['Shared skill · Scheduling'],
  )
})

test('all saved filters and setup restrictions apply together, and places are alternatives', () => {
  const opening = job('Bike mechanic', { salary: '€44,000 per year', skills: ['Repair'] })
  const matching = {
    ...card('Bike mechanic', ['Repair']),
    filters: {
      query: 'harbor repair',
      exclude: 'manager, supervisor',
      hasSalary: true,
      location: 'EU',
      types: ['Full-time', 'Internship'],
      modes: ['Hybrid', 'Remote'],
    },
    prefs: { modes: ['On-site', 'Hybrid'], types: ['Full-time'], locations: ['Prague', 'Berlin'] },
  }
  assert.deepEqual(eligibleCard(opening, matching), [
    'Target role · Bike mechanic',
    'Shared skill · Repair',
  ])
  for (const filters of [
    { query: 'car' },
    { exclude: 'harbor' },
    { location: 'US' },
    { types: ['Part-time'] },
    { modes: ['On-site'] },
  ])
    assert.deepEqual(eligibleCard(opening, { ...matching, filters }), [])
  for (const prefs of [
    { modes: ['Remote'] },
    { types: ['Internship'] },
    { locations: ['London', 'Prague'] },
  ])
    assert.deepEqual(eligibleCard(opening, { ...matching, prefs }), [])
  for (const missing of [{ location: '' }, { type: '' }, { mode: '' }, { salary: 'Competitive' }])
    assert.deepEqual(eligibleCard({ ...opening, ...missing }, matching), [])
  const sparse = job('Bike mechanic', { location: '', type: '', mode: '' })
  assert.deepEqual(eligibleCard(sparse, card('Bike mechanic')), ['Target role · Bike mechanic'])
  const ny = job('Bike mechanic', { location: 'New York City' })
  assert.deepEqual(eligibleCard(ny, { ...card('Bike mechanic'), prefs: { locations: ['NYC'] } }), [
    'Target role · Bike mechanic',
  ])
})

test('unrelated private setup fields cannot influence visibility or evidence', () => {
  const opening = job('Bus driver')
  const shared = card('Bus driver')
  const evidence = eligibleCard(opening, shared)
  for (const prefs of [
    { roles: ['Engineer'], education: 'Private', situation: 'Student' },
    { situation: 'Unemployed', experience: 'Experienced', currentTitle: 'Private' },
  ])
    assert.deepEqual(eligibleCard(opening, { ...shared, prefs }), evidence)
})

test('malformed constraints fail closed without taking down other cards', () => {
  const opening = job('Plumber')
  const valid = card('Plumber')
  for (const filters of [
    null,
    [],
    true,
    { modes: 'Hybrid' },
    { types: ['Full-time', 'Unknown'] },
    { location: 123 },
  ])
    assert.deepEqual(eligibleCard(opening, { ...valid, filters }), [])
  for (const prefs of [
    null,
    ['Germany'],
    { modes: 'Hybrid' },
    { locations: [''] },
    { locations: [{ city: 'Berlin' }] },
  ])
    assert.deepEqual(eligibleCard(opening, { ...valid, prefs }), [])
  assert.deepEqual(eligibleCard(opening, valid), ['Target role · Plumber'])
})

test('invalid shared fields are rejected before touching storage', async () => {
  for (const values of [
    { headline: '   ' },
    { headline: 'person@example.org' },
    { headline: 'https://example.test' },
    { headline: 'Technician 123-456-7890' },
    { skills: ['contact@example.org'] },
    { skills: ['x'.repeat(51)] },
    { skills: Array(25).fill('Driving') },
  ]) {
    const input = { enabled: true, version: 0, headline: 'Dispatcher', skills: [], ...values }
    await assert.rejects(
      visibility({} as Prisma.TransactionClient, input),
      (e) => e instanceof NetworkError && e.status === 400,
    )
  }
})

test(
  'PostgreSQL visibility defaults, per-user CAS, rotation, scoped preferences and erasure',
  {
    skip: !process.env.TEST_DATABASE_URL && 'Requires a disposable migrated local PostgreSQL database',
  },
  async () => {
    const url = process.env.TEST_DATABASE_URL!
    assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname))
    const previous = process.env.DATABASE_URL
    process.env.DATABASE_URL = url
    const { asSeeker } = await import('../lib/store')
    const userId = 'visibility_' + randomUUID()
    const rollback = new Error('Rollback synthetic user')
    try {
      await assert.rejects(
        asSeeker(userId, async (tx) => {
          const snapshot = async () =>
            (
              await tx.$queryRaw<{ nonce: string; filters: unknown; prefs: unknown }[]>`
        SELECT nonce,filters,prefs FROM aj_card WHERE user_id=aj_actor()`
            )[0]
          const initial = await visibility(tx)
          assert.ok(initial.alias)
          assert.deepEqual(initial, {
            enabled: false,
            headline: '',
            skills: [],
            version: 0,
            alias: initial.alias,
          })
          assert.deepEqual(await visibility(tx), initial)
          const before = await snapshot()
          const enable = { enabled: true, headline: 'Driver', skills: ['Navigation'], version: 0 }
          const shared = await visibility(tx, enable)
          assert.deepEqual(shared, { ...enable, alias: initial.alias, version: 1 })
          const first = await snapshot()
          assert.notEqual(first.nonce, before.nonce)
          assert.deepEqual(first.filters, {})
          assert.deepEqual(first.prefs, { modes: [], types: [], locations: [] })
          await assert.rejects(
            visibility(tx, enable),
            (e) => e instanceof NetworkError && e.status === 409,
          )
          assert.deepEqual(await snapshot(), first)
          const filters = { exclude: 'overnight', modes: ['Hybrid'] }
          const prefs = { modes: ['Remote', 'Hybrid'], types: ['Contract'], locations: ['London'] }
          const saved = {
            ...prefs,
            situation: 'Employed',
            education: 'Private',
            currentTitle: 'Private',
            roles: ['Private'],
          }
          await tx.seeker.create({ data: { userId, preferences: filters } })
          await tx.$executeRaw`INSERT INTO "SeekerSetup" ("userId",version,step,preferences)
        VALUES(aj_actor(),1,4,${JSON.stringify(saved)}::jsonb)`
          const latest = await visibility(tx)
          const changed = await visibility(tx, {
            ...enable,
            version: latest.version,
            headline: 'Route planner',
          })
          assert.equal(changed.alias, initial.alias)
          const updated = await snapshot()
          assert.deepEqual(updated.filters, filters)
          assert.deepEqual(updated.prefs, prefs)
          assert.notEqual(first.nonce, updated.nonce)
          const hidden = await visibility(tx, { ...enable, enabled: false, version: changed.version })
          assert.deepEqual(hidden, { ...initial, version: changed.version + 1 })
          const cleared = await snapshot()
          assert.notEqual(cleared.nonce, updated.nonce)
          assert.deepEqual(cleared.filters, {})
          assert.deepEqual(cleared.prefs, {})
          assert.deepEqual(await visibility(tx), hidden)
          throw rollback
        }),
        (e) => e === rollback,
      )
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL
      else process.env.DATABASE_URL = previous
    }
  },
)

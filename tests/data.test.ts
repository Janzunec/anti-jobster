import test from 'node:test'
import assert from 'node:assert/strict'
import { boards, parseFeed, fetchBoard } from '../lib/feeds'
import { mutation, reduceChange } from '../lib/changes'
import { emptyState } from '../lib/types'

const item = {
  title: 'Packing Associate',
  id: 101,
  absolute_url: 'https://job-boards.greenhouse.io/factory/jobs/101',
  location: { name: 'Boston, MA' },
  content:
    '&lt;p&gt;Position summary&lt;/p&gt;&lt;p&gt;As a member of our warehouse team, you will prepare boxes for shipment.&lt;/p&gt;&lt;p&gt;B Shift: 6pm - 6am&lt;/p&gt;',
  updated_at: '2026-03-19',
}
const parsed = parseFeed({ jobs: [item] }, boards[0])[0]
test('Greenhouse decodes descriptions and keeps unknown pay, type and original posting date missing', () => {
  assert.equal(parsed.location, 'Boston, MA')
  assert.equal(parsed.salary, '')
  assert.equal(parsed.type, '')
  assert.equal(parsed.posted, null)
  assert.deepEqual(parsed.shifts, ['B Shift: 6pm - 6am'])
  assert.match(parsed.summary, /warehouse/)
  assert.doesNotMatch(parsed.description, /&lt;/)
})
test('Ashby preserves location alternatives, workplace and pay', () => {
  const job = parseFeed(
    {
      jobs: [
        {
          title: 'Customer service',
          id: 'ab',
          location: 'London',
          secondaryLocations: [{ location: 'Leeds' }],
          applyUrl: 'https://jobs.ashbyhq.com/example/ab/apply',
          compensation: { scrapeableCompensationSalarySummary: '£30K - £35K' },
          employmentType: 'PartTime',
          workplaceType: 'Hybrid',
          descriptionPlain: 'Be a friendly voice for customers.',
        },
      ],
    },
    boards[1],
  )[0]
  assert.equal(job.source, 'Ashby')
  assert.equal(job.type, 'Part-time')
  assert.equal(job.salary, '£30K – £35K')
  assert.equal(job.location, 'London • Leeds')
  assert.equal(job.mode, 'Hybrid')
})
test('Filters duplicate, expired, malformed, hidden and unsafe listing links', () => {
  const roles = parseFeed(
    {
      jobs: [
        item,
        item,
        { ...item, id: 2, isListed: false },
        { ...item, id: 3, application_deadline: '1999-01-01' },
        { ...item, id: 4, absolute_url: 'javascript:void(0)' },
        { ...item, id: 5, absolute_url: 'https://other.invalid/apply' },
        null,
      ],
    },
    boards[0],
  )
  assert.deepEqual(roles, [parsed])
})
test('Feed outage is explicit. Last good data has a bounded fallback window and keeps its timestamp', async (t) => {
  const board = { ...boards[0], key: 'testboard' }
  const unavailable = async () => new Response('', { status: 503 })
  const miss = await fetchBoard(board, unavailable)
  assert.equal(miss.failed, true)
  const fresh = await fetchBoard(board, async () => Response.json({ jobs: [item] }))
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 3600000)
  const stale = await fetchBoard(board, unavailable)
  assert.equal(stale.stale, true)
  assert.equal(stale.time, fresh.time)
  assert.equal(stale.jobs.length, 1)
  t.mock.method(Date, 'now', () => now + 8 * 86400000)
  assert.equal((await fetchBoard(board, unavailable)).failed, true)
})
test('Schema rejects identity fields, forged snapshots and invalid notes', () => {
  const change = { kind: 'choose', jobId: parsed.id, choice: 'save' }
  const valid = (change: object) => mutation.safeParse({ revision: 2, change }).success
  assert.ok(valid(change))
  assert.ok(!valid({ ...change, userId: 'other' }))
  assert.ok(!valid({ ...change, snapshot: parsed }))
  assert.ok(!valid({ kind: 'track', stage: 'offer', notes: 'x'.repeat(2001), jobId: parsed.id }))
})
test('Saves and job tracking are independent, including removal and reset', () => {
  const jobId = parsed.id
  const saved = reduceChange(emptyState, { kind: 'choose', jobId, choice: 'save' }, parsed)
  assert.equal(saved.applications.length, 0)
  const logged = reduceChange(saved, { kind: 'track', jobId, stage: 'applied', notes: 'test' }, parsed)
  const unsaved = reduceChange(logged, { kind: 'choose', jobId, choice: 'clear' })
  assert.equal(unsaved.applications.length, 1)
  const reset = reduceChange(unsaved, { kind: 'resetPasses' })
  assert.deepEqual(reset.applications, logged.applications)
  assert.equal(emptyState.decisions.length, 0)
})

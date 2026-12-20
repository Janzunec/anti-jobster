import test from 'node:test'
import assert from 'node:assert/strict'
import { rankJobs } from '../lib/rank'
import { setupMutation, emptyAnswers, defaultSetup, type SetupData } from '../lib/setup'
import { emptyState, type Job } from '../lib/types'

function job(id: string, title: string, patch: Partial<Job> = {}): Job {
  return {
    id,
    title,
    source: 'test',
    posted: null,
    company: id,
    summary: '',
    department: '',
    location: '',
    mode: '',
    type: '',
    skills: [],
    salary: '',
    url: 'https://public.example/' + id,
    ...patch,
  }
}
function setup(patch: Partial<SetupData>): SetupData {
  return { ...defaultSetup, completed: true, shouldOnboard: false, step: 4, ...patch }
}

test('A student can finish without employment, a degree, skills, or a target role', () => {
  const answers = { ...emptyAnswers, situation: 'Student' as const }
  assert.equal(
    setupMutation.safeParse({ revision: 0, version: 1, step: 4, answers, complete: true }).success,
    true,
  )
  const jobs = [job('1', 'Analyst'), job('2', 'Senior architect'), job('3', 'Intern')]
  assert.deepEqual(rankJobs(jobs, emptyState, setup(answers)), rankJobs(jobs, emptyState))
  for (const situation of [
    'Unemployed',
    'Employed',
    'Returning to work',
    'First job',
    'Changing careers',
  ] as const) {
    assert.deepEqual(rankJobs(jobs, emptyState, setup({ situation })), rankJobs(jobs, emptyState))
  }
})

test('Strict setup payloads reject identity injection, unsupported choices and oversized lists', () => {
  const body = { revision: 0, version: 0, step: 2, answers: emptyAnswers, complete: false }
  for (const payload of [
    { ...body, userId: 'other' },
    { ...body, complete: true },
    { ...body, step: 5 },
    { ...body, version: -1 },
  ])
    assert.equal(setupMutation.safeParse(payload).success, false)
  for (const field of [
    { userId: 'other' },
    { skills: Array(25).fill('X') },
    { education: 'Z'.repeat(101) },
    { roles: ['Barista', 'barista'] },
    { modes: ['Office'] },
    { experience: 'CEO' },
    { availability: ['Sometimes'] },
    { types: ['Employee'] },
    { locations: ['A', 'B', 'C', 'D', 'E'] },
  ])
    assert.equal(
      setupMutation.safeParse({ ...body, answers: { ...emptyAnswers, ...field } }).success,
      false,
    )
})

test('A career changer’s target outranks their current title and secondary roles', () => {
  const jobs = [job('1', 'Account Executive'), job('2', 'Data Analyst'), job('3', 'UX Researcher')]
  const profile = { headline: 'UX Researcher', skills: ['Communication'] }
  const data = setup({
    ...profile,
    currentTitle: 'Account Executive',
    situation: 'Changing careers',
    roles: ['Data analyst'],
  })
  const ranked = rankJobs(jobs, { ...emptyState, profile }, data)
  assert.deepEqual(
    ranked.map((r) => r.job.id),
    ['3', '2', '1'],
  )
  assert.match(ranked[1].reasons.join(' '), /Also on your list/)
  assert.match(ranked[2].reasons.join(' '), /background/)
})

test('Each soft preference promotes a listing without excluding missing data or overriding hard filters', () => {
  const jobs = [
    job('1', 'Staff technician'),
    job('2', 'Junior technician', {
      location: 'Seattle, WA',
      type: 'Part-time',
      mode: 'Hybrid',
      skills: ['Electrical training'],
      shifts: ['Night Shift: weekends'],
      salary: '$24/hr',
    }),
  ]
  const preferences: Partial<SetupData>[] = [
    { education: 'Electrical training' },
    { locations: ['Seattle'] },
    { types: ['Part-time'] },
    { modes: ['Hybrid'] },
    { availability: ['Nights'] },
    { availability: ['Weekends'] },
    { experience: 'Getting started' },
    { preferPay: true },
  ]
  for (const patch of preferences) {
    const ranked = rankJobs(jobs, emptyState, setup(patch))
    assert.deepEqual(
      ranked.map((r) => r.job.id),
      ['2', '1'],
      JSON.stringify(patch),
    )
    assert.ok(ranked[0].reasons.length)
    assert.equal(ranked[1].reasons.length, 0)
    assert.deepEqual(
      rankJobs(jobs, emptyState, { ...defaultSetup, draft: { ...emptyAnswers, ...patch } }),
      rankJobs(jobs, emptyState),
    )
  }
  const filters = { ...emptyState.filters, exclude: 'Junior' }
  assert.deepEqual(
    rankJobs(jobs, { ...emptyState, filters }, setup({ modes: ['Hybrid'] })).map((r) => r.job.id),
    ['1'],
  )
})

test('Schedule preferences distinguish overnight and daytime shifts from explicit negatives', () => {
  const jobs = [
    job('days', 'Specialist', { shifts: ['E Shift: Monday - Friday 8am-5pm, no weekends'] }),
    job('nights', 'Associate', { shifts: ['B Shift: 6:00pm – 6:00am, Sunday – Tuesday'] }),
    job('evening', 'Associate', { shifts: ['Shift: 3 pm to 11 pm Monday - Friday'] }),
  ]
  const expected = { Weekends: 'nights', Nights: 'nights', Daytime: 'days', Evenings: 'evening' }
  for (const time of ['Weekends', 'Nights', 'Daytime', 'Evenings'] as const) {
    const ranked = rankJobs(jobs, emptyState, setup({ availability: [time] }))
    assert.equal(ranked[0].job.id, expected[time])
    assert.deepEqual(
      ranked.slice(1).map((r) => r.reasons),
      [[], []],
    )
  }
})

test('Distinct native openings never collapse into similar imports or one another', () => {
  const first = job('external-1', 'Assembler', { company: 'Test', location: 'London' })
  const second = { ...first, id: 'native-a' }
  const third = { ...first, id: 'native-b' }
  const jobs = [first, second, third, { ...second }]
  assert.deepEqual(
    rankJobs(jobs, emptyState).map((r) => r.job.id),
    [first.id, second.id, third.id],
  )
  for (const picked of [first, second, third]) {
    const decisions = [{ jobId: picked.id, choice: 'save' as const, snapshot: picked }]
    const ranked = rankJobs(jobs, { ...emptyState, decisions })
    assert.equal(ranked.length, 2)
    assert.ok(ranked.every((r) => r.job.id !== picked.id))
  }
})

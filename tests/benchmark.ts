// Run "node --import tsx tests/benchmark.ts" for a reproducible offline measurement.
// Add --live to also measure the public employer feed. No accounts or user data are queried.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { reduceChange } from '../lib/changes'
import { checkCatalog, checks } from './ranking-check'
import { rankJobs } from '../lib/rank'
import type { Job } from '../lib/types'
import { catalog, evaluate, forProfile, lexical, scenarios } from './ranking-fixture'

function synthetic(count: number): Job[] {
  const cities = [
    'Toronto',
    'London',
    'Denver',
    'Tokyo',
    'San Francisco',
    'Lisbon',
    'New York',
    'Los Angeles',
    'Seattle',
    'Austin',
    'Dublin',
  ]
  return Array.from({ length: count }, (_, i) => {
    const source = catalog[i % catalog.length]
    return {
      ...source,
      id: 'test-' + i,
      company: 'Company ' + (i % 23),
      location: cities[i % cities.length],
      summary:
        source.summary +
        ' Partner closely with colleagues across teams and help us improve the customer experience.',
      url: 'https://example.test/jobs/' + i,
      mode: ['Remote', 'Hybrid', 'On-site', ''][i % 4],
      type: i % 7 === 0 ? 'Contract' : 'Full-time',
    }
  })
}

function timings(label: string, jobs: Job[]) {
  // Start without any prior feed indexing. Reuse job objects for the subsequent swipes.
  let state = forProfile(scenarios[0].profile)
  const start = performance.now()
  let rows = rankJobs(jobs, state)
  const firstMs = performance.now() - start
  const samples: number[] = []
  const initial = rows.length
  assert.ok(initial >= 120, 'Not enough distinct jobs to measure 120 successive swipes')
  for (let i = 0; i < 120; i++) {
    const current = rows[0].job
    const t = performance.now()
    const choice = i % 4 === 0 ? 'save' : 'pass'
    state = reduceChange(state, { kind: 'choose', jobId: current.id, choice }, current)
    rows = rankJobs(jobs, state)
    const elapsed = performance.now() - t
    // Twenty conditioning swipes followed by 100 measured reranks.
    if (i >= 20) samples.push(elapsed)
    assert.ok(!rows.some((r) => r.job.id === current.id))
  }
  samples.sort((a, b) => a - b)
  return {
    label,
    jobs: jobs.length,
    initial,
    firstMs: +firstMs.toFixed(2),
    n: samples.length,
    p50Ms: +samples[49].toFixed(2),
    p95Ms: +samples[94].toFixed(2),
    maxMs: +samples[99].toFixed(2),
  }
}

async function main() {
  console.log(process.version, process.platform, process.arch)
  console.log(
    'Node main-thread elapsed time, measured with performance.now(). No fetch, React, rendering, animation or database latency included.',
  )
  if (process.argv.includes('--live')) {
    const { getFeeds } = await import('../lib/feeds')
    const { jobs, sources } = await getFeeds()
    const feed = jobs.map(({ description, ...job }) => job)
    console.log(sources.filter((s) => s.status === 'live').length, 'live sources')
    if (feed.length < 120) console.warn('Public benchmark skipped. Fewer than 120 jobs available.')
    else console.table([timings('public feed', feed)])
  }
  console.table([1000, 5000].map((n) => timings('synthetic', synthetic(n))))
  report('Development set', scenarios, catalog)
  report('Separate check', checks, checkCatalog)
}

function report(name: string, profiles: typeof scenarios, candidates: Job[]) {
  console.log(
    name,
    '– editorial labels only.',
    profiles.length,
    'profiles,',
    candidates.length,
    'jobs. Macro mean over 12 seeded feed permutations. No active filters.',
  )
  const base = evaluate((jobs) => jobs, profiles, candidates)
  const overlap = evaluate(lexical, profiles, candidates)
  const ranked = evaluate(
    (jobs, p) => rankJobs(jobs, forProfile(p)).map((r) => r.job),
    profiles,
    candidates,
  )
  console.table(
    ranked.rows.map((r, i) => ({
      role: r.role,
      overlapNdcg5: +overlap.rows[i].ndcg5.toFixed(3),
      rankedNdcg5: +r.ndcg5.toFixed(3),
      overlapP3: +overlap.rows[i].precision3.toFixed(3),
      rankedP3: +r.precision3.toFixed(3),
    })),
  )
  console.table(
    [base, overlap, ranked].map((r, i) => ({
      method: ['feed', 'token overlap', 'ranker'][i],
      ndcg5: +r.ndcg5.toFixed(3),
      precision3: +r.precision3.toFixed(3),
    })),
  )
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

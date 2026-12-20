import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { asSeeker, Conflict, NotAvailable, readState, writeChange } from '../lib/store'
import { emptyState, type Job } from '../lib/types'
test(
  'Prisma atomically resolves concurrent writes, retries, rollback and deliberate account switching',
  {
    skip: !process.env.TEST_DATABASE_URL && 'Requires a disposable migrated test database',
  },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
    const a = 'user_' + randomUUID(),
      b = 'user_' + randomUUID()
    const job: Job = {
      id: 'linear-abc',
      title: 'Technician',
      location: 'Boston',
      company: 'Linear',
      posted: null,
      url: 'https://jobs.ashbyhq.com/example/test',
      source: 'Ashby',
      summary: 'Work',
      mode: '',
      type: '',
      department: '',
      salary: '',
      skills: ['Manufacturing'],
    }
    const save = { kind: 'choose', jobId: job.id, choice: 'save' } as const
    const key = randomUUID()
    try {
      await assert.rejects(
        asSeeker('', async () => {}),
        /Missing identity/,
      )
      await assert.rejects(writeChange(a, 0, save), NotAvailable)
      assert.deepEqual(await readState(a), emptyState)
      assert.equal(await writeChange(a, 0, save, job, key), 1)
      assert.equal(await writeChange(a, 0, save, job, key), 1)
      assert.deepEqual(await readState(b), emptyState)
      await writeChange(b, 0, { ...save, choice: 'pass' }, job)
      assert.equal((await readState(a)).decisions[0].choice, 'save')
      assert.equal((await readState(b)).decisions[0].choice, 'pass')
      const unSave = { ...save, choice: 'clear' } as const
      const results = await Promise.allSettled([writeChange(a, 1, unSave), writeChange(a, 1, unSave)])
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
      assert.ok(results.some((r) => r.status === 'rejected' && r.reason instanceof Conflict))
      await assert.rejects(writeChange(a, 0, save, job, key), Conflict)
      assert.equal((await readState(a)).decisions.length, 0)
      assert.equal((await readState(a)).revision, 2)
    } finally {
      for (const id of [a, b])
        await asSeeker(id, (tx) => tx.seeker.deleteMany({ where: { userId: id } }))
    }
  },
)

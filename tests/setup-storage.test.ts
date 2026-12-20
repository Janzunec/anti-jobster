import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { asSeeker, Conflict, readState, writeChange } from '../lib/store'
import { loadSetup, saveSetup, defaultSetup, emptyAnswers } from '../lib/setup'

const connectionString = process.env.TEST_DATABASE_URL
test(
  'Setup drafts, completion, editor conflicts, legacy profiles, and private rows',
  { skip: !connectionString && 'Requires a disposable migrated test database' },
  async () => {
    delete process.env.AJNEON_DATABASE_URL
    process.env.DATABASE_URL = connectionString
    const a = 'user_' + randomUUID()
    const b = 'user_' + randomUUID()
    const pool = new Pool({ connectionString, max: 1 })
    const answers = {
      ...emptyAnswers,
      situation: 'Student' as const,
      headline: 'Technician',
      skills: ['Soldering'],
      locations: ['London'],
    }
    const start = { answers, version: 0, revision: 0, step: 2, complete: false }
    try {
      assert.deepEqual(await loadSetup(a), defaultSetup)
      await writeChange(b, 0, { kind: 'profile', profile: { headline: 'Artist', skills: ['Drawing'] } })
      const legacy = await loadSetup(b)
      assert.equal(legacy.shouldOnboard, false)
      assert.equal(legacy.completed, false)
      assert.equal(legacy.headline, 'Artist')
      assert.deepEqual(legacy.skills, ['Drawing'])

      const two = await Promise.allSettled([saveSetup(a, start), saveSetup(a, start)])
      assert.equal(two.filter((t) => t.status === 'fulfilled').length, 1)
      assert.ok(two.some((t) => t.status === 'rejected' && t.reason instanceof Conflict))
      const draft = await loadSetup(a)
      assert.equal(draft.shouldOnboard, true)
      assert.equal(draft.step, 2)
      assert.equal(draft.version, 1)
      assert.deepEqual(draft.draft, answers)
      assert.equal((await readState(a)).profile.headline, '')
      assert.equal((await loadSetup(b)).draft, null)

      const finish = { ...start, version: 1, step: 4, complete: true }
      const saved = await saveSetup(a, finish)
      assert.equal(saved.revision, 1)
      assert.equal(saved.completed, true)
      assert.equal(saved.shouldOnboard, false)
      assert.equal(saved.draft, null)
      assert.deepEqual(await loadSetup(a), saved)
      assert.deepEqual((await readState(a)).profile, { headline: 'Technician', skills: ['Soldering'] })
      await assert.rejects(saveSetup(a, finish), Conflict)

      await saveSetup(a, {
        ...start,
        version: 2,
        revision: 1,
        answers: { ...answers, locations: ['Dublin'] },
      })
      const resumed = await loadSetup(a)
      assert.deepEqual(resumed.locations, ['London'])
      assert.deepEqual(resumed.draft?.locations, ['Dublin'])
      assert.equal(resumed.shouldOnboard, false)
      await writeChange(a, 1, { kind: 'profile', profile: { headline: 'Engineer', skills: ['C++'] } })
      await assert.rejects(saveSetup(a, { ...finish, version: 3, revision: 1 }), Conflict)
      const canonical = await loadSetup(a)
      assert.equal(canonical.headline, 'Engineer')
      assert.deepEqual(canonical.draft?.skills, ['C++'])
      assert.equal(canonical.draft?.headline, 'Engineer')

      // Deliberately omit the application predicate to exercise PostgreSQL.
      await asSeeker(b, async (tx) => {
        const rows = await tx.$queryRaw`SELECT "userId" FROM "SeekerSetup" WHERE "userId"=${a}`
        assert.deepEqual(rows, [])
        assert.equal(await tx.$executeRaw`UPDATE "SeekerSetup" SET "version"=42 WHERE "userId"=${a}`, 0)
        assert.equal(await tx.$executeRaw`DELETE FROM "SeekerSetup" WHERE "userId"=${a}`, 0)
      })
      const inactive = await pool.query(
        'SELECT row_security_active(oid) AS active, relforcerowsecurity AS forced FROM pg_class WHERE oid=$1::regclass',
        ['public."SeekerSetup"'],
      )
      assert.deepEqual(inactive.rows, [{ active: true, forced: true }])
      assert.equal((await pool.query('SELECT * FROM "SeekerSetup" WHERE "userId"=$1', [a])).rowCount, 0)
      await assert.rejects(
        pool.query('INSERT INTO "SeekerSetup" ("userId","version","step","draft") VALUES ($1,1,1,$2)', [
          b,
          '{}',
        ]),
        { code: '42501' },
      )
      assert.deepEqual(await loadSetup(a), canonical)
      await asSeeker(a, (tx) => tx.seeker.deleteMany({ where: { userId: a } }))
      await asSeeker(a, async (tx) => {
        assert.deepEqual(await tx.$queryRaw`SELECT * FROM "SeekerSetup" WHERE "userId"=${a}`, [])
      })
    } finally {
      await pool.end()
      for (const userId of [a, b])
        await asSeeker(userId, (tx) => tx.seeker.deleteMany({ where: { userId } }))
    }
  },
)

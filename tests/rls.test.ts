import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool, type PoolClient } from 'pg'

// Use a disposable, migrated database with the restricted runtime login.
// Never default to the app's DATABASE_URL or the migration credentials.
const connectionString = process.env.TEST_DATABASE_URL
const tables = ['Seeker', 'Decision', 'Application'] as const
const insert = {
  Seeker: 'INSERT INTO "Seeker" ("userId", "updatedAt") VALUES ($1, now())',
  Decision: `INSERT INTO "Decision" ("userId","jobId",choice,snapshot,"updatedAt")
             VALUES ($1,$2,'save','{}',now())`,
  Application: `INSERT INTO "Application" ("userId","jobId",stage,snapshot,"updatedAt")
                VALUES ($1,$2,'applied','{}',now())`,
}

async function denied(client: PoolClient, statement: string, args: string[]) {
  await client.query('SAVEPOINT forbidden')
  await assert.rejects(client.query(statement, args), { code: '42501', message: /row-level security/i })
  await client.query('ROLLBACK TO SAVEPOINT forbidden')
  await client.query('RELEASE SAVEPOINT forbidden')
}

test(
  'PostgreSQL isolates seeker data independently of API query predicates',
  {
    skip: !connectionString && 'Set TEST_DATABASE_URL to run RLS checks',
  },
  async (t) => {
    // Force consecutive requests to reuse a single pooled connection.
    const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 })
    const id = () => 'user_' + randomUUID().replaceAll('-', '')
    const [a, b, outsider] = [id(), id(), id()]
    const job = 'figma-123'

    async function transaction(user: string | null, fn: (client: PoolClient) => Promise<void>) {
      const c = await pool.connect()
      try {
        await c.query('BEGIN')
        if (user !== null) await c.query("SELECT set_config('app.user_id', $1, true)", [user])
        await fn(c)
        await c.query('COMMIT')
      } catch (error) {
        await c.query('ROLLBACK')
        throw error
      } finally {
        c.release()
      }
    }

    async function visible(c: PoolClient, expected: string[]) {
      for (const table of tables) {
        const { rows } = await c.query(`SELECT "userId" FROM "${table}" WHERE "userId" IN ($1,$2)`, [
          a,
          b,
        ])
        assert.deepEqual(
          rows.map((row) => row.userId),
          expected,
          table,
        )
      }
    }

    try {
      await transaction(null, async (c) => {
        for (const table of tables) {
          const {
            rows: [role],
          } = await c.query(
            `
          SELECT row_security_active(oid) AS active, relforcerowsecurity AS forced,
                 has_table_privilege(oid, 'TRUNCATE') AS can_truncate,
                 pg_get_userbyid(relowner) = current_user AS owner
          FROM pg_class WHERE oid = $1::regclass`,
            [`public."${table}"`],
          )
          assert.deepEqual(
            role,
            { active: true, forced: true, can_truncate: false, owner: false },
            table,
          )
        }
        await denied(c, insert.Seeker, [outsider])
      })

      for (const user of [a, b]) {
        await transaction(user, async (c) => {
          await c.query(insert.Seeker, [user])
          await c.query(insert.Decision, [user, job])
          await c.query(insert.Application, [user, job])
        })
      }

      await t.test(
        'both owners can write their own rows but cannot access or transfer others',
        async () => {
          for (const user of [a, b]) {
            const other = user === a ? b : a
            await transaction(user, async (c) => {
              await visible(c, [user])
              for (const table of tables) {
                const update = `UPDATE "${table}" SET "updatedAt" = now() WHERE "userId" = $1`
                assert.equal((await c.query(update, [user])).rowCount, 1)
                assert.equal((await c.query(update, [other])).rowCount, 0)
                assert.equal(
                  (await c.query(`DELETE FROM "${table}" WHERE "userId" = $1`, [other])).rowCount,
                  0,
                )
                await denied(c, insert[table], table === 'Seeker' ? [outsider] : [other, 'figma-456'])
                await denied(c, `UPDATE "${table}" SET "userId" = $1 WHERE "userId" = $2`, [
                  outsider,
                  user,
                ])
              }
            })
          }
        },
      )

      await t.test('unbound and explicitly empty identities fail closed after commit', async () => {
        for (const user of [null, '']) {
          await transaction(user, async (c) => {
            await visible(c, [])
            for (const table of tables) {
              await denied(c, insert[table], table === 'Seeker' ? [outsider] : [a, 'figma-789'])
              const result = await c.query(`DELETE FROM "${table}" WHERE "userId" IN ($1,$2)`, [a, b])
              assert.equal(result.rowCount, 0)
            }
          })
        }
      })

      await t.test('rollback clears pooled identity and reverses the write', async () => {
        await assert.rejects(
          transaction(a, async (c) => {
            assert.equal((await c.query('DELETE FROM "Seeker" WHERE "userId" = $1', [a])).rowCount, 1)
            throw new Error('forced rollback')
          }),
          /forced rollback/,
        )
        await transaction(null, (c) => visible(c, []))
        await transaction(a, (c) => visible(c, [a]))
      })

      await t.test('deleting one seeker cascades only to their own rows', async () => {
        await transaction(a, async (c) => {
          await c.query('DELETE FROM "Seeker" WHERE "userId" = $1', [a])
          await visible(c, [])
        })
        await transaction(b, (c) => visible(c, [b]))
      })
    } finally {
      try {
        for (const user of [a, b]) {
          await transaction(user, async (c) => {
            await c.query('DELETE FROM "Seeker" WHERE "userId" = $1', [user])
          })
        }
      } finally {
        await pool.end()
      }
    }
  },
)

import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { verifyConnections, bindLegacyTeam } from '../scripts/orgs.mjs'
import { testOrganizations } from './org-authority'

const { TEST_DATABASE_URL: runtimeUrl, TEST_DIRECT_URL: ownerUrl } = process.env
test(
  'Organization migration preserves membership IDs and checks the same roster through restricted RLS',
  {
    skip:
      (!runtimeUrl || !ownerUrl) && 'Requires disposable local TEST_DIRECT_URL and TEST_DATABASE_URL',
  },
  async () => {
    for (const url of [runtimeUrl!, ownerUrl!]) {
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname))
    }
    const owner = new Client({ connectionString: ownerUrl, connectionTimeoutMillis: 5000 })
    const runtime = new Client({ connectionString: runtimeUrl, connectionTimeoutMillis: 5000 })
    const team = randomUUID()
    const actor = 'user_' + randomUUID()
    const recruiter = 'user_' + randomUUID()
    const first = randomUUID()
    const second = randomUUID()
    const sdk = testOrganizations()
    try {
      await owner.connect()
      await runtime.connect()
      await verifyConnections(owner, runtime)
      await assert.rejects(verifyConnections(runtime, owner))
      await owner.query('INSERT INTO aj_team(id,owner_id,name) VALUES ($1,$2,$3)', [
        team,
        actor,
        'Postgres test team',
      ])
      await owner.query(
        `INSERT INTO aj_member(id,team_id,owner_id,user_id,name,role)
      VALUES ($1,$2,$3,$3,'Owner','owner'), ($4,$2,$3,$5,'Recruiter','recruiter')`,
        [first, team, actor, second, recruiter],
      )
      const check = async () =>
        (
          await owner.query(
            `SELECT t.clerk_org_id,m.id,m.clerk_membership_id FROM aj_team t JOIN aj_member m ON m.team_id=t.id WHERE t.id=$1 ORDER BY m.role`,
            [team],
          )
        ).rows

      const before = await check()
      await assert.rejects(
        bindLegacyTeam(owner, runtime, team, {
          ...sdk,
          add: async () => {
            throw Error('interrupted')
          },
        }),
        /interrupted/,
      )
      assert.deepEqual(await check(), before)
      assert.equal(await bindLegacyTeam(owner, runtime, team, sdk), true)
      const after = await check()
      assert.deepEqual(
        after.map((m) => m.id),
        [first, second],
      )
      assert.equal(after[0].clerk_org_id, sdk.orgs[0].id)
      assert.deepEqual(
        after.map((m) => m.clerk_membership_id),
        sdk.rows.map((m) => m.id),
      )
      assert.equal((await runtime.query('SELECT id FROM aj_team WHERE id=$1', [team])).rowCount, 0)
      await sdk.remove(sdk.orgs[0].id, recruiter, sdk.rows[1].id)
      assert.equal(await bindLegacyTeam(owner, runtime, team, sdk), false)
      assert.deepEqual(await check(), after)
      assert.deepEqual(sdk.operations, ['create', 'add', 'remove'])
    } finally {
      try {
        await owner.query('DELETE FROM aj_member WHERE team_id=$1 AND owner_id=$2', [team, actor])
        await owner.query('DELETE FROM aj_team WHERE id=$1 AND owner_id=$2', [team, actor])
      } finally {
        await Promise.allSettled([runtime.end(), owner.end()])
      }
    }
  },
)

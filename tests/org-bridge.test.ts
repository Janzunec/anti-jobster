import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { NetworkError, type Team } from '../lib/network'
import type { Prisma } from '../generated/prisma/client'
import {
  authorize,
  authorizedTeams,
  bindNew,
  bindJoined,
  removeRecruiter,
  renameTeam,
} from '../lib/org-bridge'
import { testOrganizations } from './org-authority'
import { asSeeker } from '../lib/store'

const deny = (task: Promise<unknown>) =>
  assert.rejects(task, (e: unknown) => e instanceof NetworkError && e.status === 403)
function fixture(role: Team['role'] = 'owner'): Team {
  return { id: randomUUID(), role, name: 'Test organization', website: '', about: '' }
}

test('A mixed team list exposes exact live bindings only and never falls back to stale links', async () => {
  const sdk = testOrganizations()
  const actor = 'user_first'
  const own = fixture()
  const invited = fixture('recruiter')
  const legacy = fixture()
  const partial = fixture()
  const owner = await sdk.create(own.id, own.name, actor)
  const other = await sdk.create(invited.id, invited.name, 'user_second')
  const recruiter = await sdk.add(other.orgId, actor)
  const rows = [
    { id: own.id, role: 'owner', ...owner },
    { id: invited.id, role: 'recruiter', orgId: other.orgId, membershipId: recruiter },
    { id: legacy.id, role: 'owner', orgId: null, membershipId: null },
    { id: partial.id, role: 'owner', orgId: owner.orgId, membershipId: null },
  ]
  const tx = { $queryRaw: async () => rows } as unknown as Prisma.TransactionClient
  const teams = [own, invited, legacy, partial, { ...invited, role: 'owner' as const }]
  assert.deepEqual(await authorizedTeams(tx, actor, teams, sdk), [own, invited])
  assert.deepEqual(await authorizedTeams(tx, actor, teams, undefined), [legacy])
  await sdk.remove(other.orgId, actor, recruiter)
  await sdk.add(other.orgId, actor)
  assert.deepEqual(await authorizedTeams(tx, actor, teams, sdk), [own])
  sdk.outage(true)
  assert.deepEqual(await authorizedTeams(tx, actor, [], sdk), [])
  await assert.rejects(
    authorizedTeams(tx, actor, teams, sdk),
    (e: unknown) => e instanceof NetworkError && e.status === 503,
  )
})

test(
  'Real restricted transaction binds owner and one-use invite, rejecting stale roles, IDs and authority',
  {
    skip: !process.env.TEST_DATABASE_URL && 'Requires migrated local TEST_DATABASE_URL',
  },
  async () => {
    assert.ok(
      ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(process.env.TEST_DATABASE_URL!).hostname),
    )
    delete process.env.AJNEON_DATABASE_URL
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
    const owner = 'user_' + randomUUID(),
      recruiter = 'user_' + randomUUID(),
      team = fixture(),
      sdk = testOrganizations()
    const rollback = new Error('Rollback synthetic fixture')
    await assert.rejects(
      asSeeker(owner, async (tx) => {
        const actor = async (id: string) => tx.$queryRaw`SELECT set_config('app.user_id',${id},true)`
        await tx.$executeRaw`INSERT INTO aj_team(id,owner_id,name) VALUES (${team.id}::uuid,aj_actor(),${team.name})`
        await tx.$executeRaw`INSERT INTO aj_member(team_id,owner_id,user_id,name,role) VALUES(${team.id}::uuid,aj_actor(),aj_actor(),'Owner','owner')`
        await authorize(tx, owner, team.id, undefined)
        await deny(authorize(tx, owner, team.id, sdk))
        await deny(bindNew(tx, recruiter, team.id, team.name, sdk))
        await bindNew(tx, owner, team.id, team.name, sdk)
        await deny(bindNew(tx, owner, team.id, team.name, sdk))
        await deny(authorize(tx, owner, team.id, undefined))
        await authorize(tx, owner, team.id, sdk)
        await renameTeam(tx, team.id, 'New name', sdk)
        assert.equal(sdk.orgs[0].name, 'New name')
        assert.deepEqual(await authorizedTeams(tx, owner, [team], sdk), [team])
        const token = randomBytes(32).toString('hex')
        await tx.$executeRaw`INSERT INTO aj_invite(team_id,owner_id,name,digest) VALUES(${team.id}::uuid,aj_actor(),'Test recruiter',${token})`
        await actor(recruiter)
        const [claimed] = await tx.$queryRaw<{ id: string }[]>`SELECT aj_accept_invite(${token}) AS id`
        assert.equal(claimed.id, team.id)
        await deny(bindJoined(tx, recruiter, team.id, undefined))
        sdk.rows[0].role = 'org:member'
        await deny(bindJoined(tx, recruiter, team.id, sdk))
        sdk.rows[0].role = 'org:admin'
        await bindJoined(tx, recruiter, team.id, sdk)
        await deny(bindJoined(tx, recruiter, team.id, sdk))
        await authorize(tx, recruiter, team.id, sdk)
        await deny(authorize(tx, owner, team.id, sdk))
        await deny(renameTeam(tx, team.id, 'Wrong', sdk))
        const [member] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM aj_member WHERE team_id=${team.id}::uuid AND user_id=aj_actor()`
        await deny(removeRecruiter(tx, team.id, member.id, sdk))
        await actor(owner)
        await deny(removeRecruiter(tx, team.id, randomUUID(), sdk))
        await deny(removeRecruiter(tx, team.id, member.id, undefined))
        await removeRecruiter(tx, team.id, member.id, sdk)
        await actor(recruiter)
        await deny(authorize(tx, recruiter, team.id, sdk))
        await sdk.add(sdk.orgs[0].id, recruiter)
        await deny(authorize(tx, recruiter, team.id, sdk))
        assert.deepEqual(await authorizedTeams(tx, recruiter, [{ ...team, role: 'recruiter' }], sdk), [])
        throw rollback
      }),
      (e) => e === rollback,
    )
  },
)

import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { NetworkError } from '../lib/network'
import { testOrganizations } from './org-authority'
import { productionOrganizations, projectTeam } from '../scripts/orgs.mjs'

const deny = (task: Promise<unknown>, status = 403) =>
  assert.rejects(task, (e: unknown) => e instanceof NetworkError && e.status === status)
const owner = 'user_origin'
const recruiter = 'user_new'
const name = 'Fixture Foods'

test('Clerk ownership binds to private UUID and exact creator even with duplicate names', async () => {
  const api = testOrganizations()
  const key = randomUUID()
  const first = await api.create(key, name, owner)
  const other = await api.create(randomUUID(), name, owner)
  assert.notEqual(first.orgId, other.orgId)
  assert.deepEqual(await api.create(key, 'Changed name', owner), first)
  await deny(api.create(key, name, 'user_other'))
  await deny(api.verify(other.orgId, owner, 'owner', first.membershipId))
  await deny(api.verify(first.orgId, owner, 'recruiter', first.membershipId))
  await deny(api.verify(first.orgId, owner, 'owner', null))
  await deny(api.verify(null, owner, 'owner', first.membershipId))
  await deny(api.remove(first.orgId, owner, first.membershipId))
  assert.deepEqual(api.operations, ['create', 'create'])
  assert.deepEqual(api.orgs[0].privateMetadata, { antiJobsterTeamId: key })
  await api.rename(first.orgId, 'Second Foods')
  assert.equal(api.orgs[0].name, 'Second Foods')
  assert.equal(api.orgs[1].name, name)
  api.orgs.push({ ...api.orgs[0], id: 'org_duplicate' })
  await deny(api.create(key, name, owner))
})

test('Every team check observes Clerk revocations, role changes and recreated membership IDs', async () => {
  const api = testOrganizations()
  const { orgId } = await api.create(randomUUID(), name, owner)
  const key = await api.add(orgId, recruiter)
  assert.equal(await api.add(orgId, recruiter), key)
  assert.deepEqual(api.operations, ['create', 'add'])
  await api.verify(orgId, recruiter, 'recruiter', key)
  await deny(api.verify(orgId, recruiter, 'owner', key))
  await deny(api.verify(orgId, 'user_other', 'recruiter', key))
  const row = api.rows.find((m) => m.id === key)!
  row.role = 'org:admin'
  await deny(api.verify(orgId, recruiter, 'recruiter', key))
  await deny(api.remove(orgId, recruiter, key))
  await deny(api.add(orgId, recruiter))
  row.role = 'org:member'
  await api.remove(orgId, recruiter, key)
  await api.remove(orgId, recruiter, key)
  await deny(api.verify(orgId, recruiter, 'recruiter', key))
  const replacement = await api.add(orgId, recruiter)
  assert.notEqual(replacement, key)
  await deny(api.verify(orgId, recruiter, 'recruiter', key))
  await deny(api.remove(orgId, recruiter, key))
  await api.verify(orgId, recruiter, 'recruiter', replacement)
  api.outage(true)
  await deny(api.verify(orgId, recruiter, 'recruiter', replacement), 503)
  await assert.rejects(
    api.memberships(recruiter),
    (e: unknown) => e instanceof NetworkError && e.status === 503 && !e.message.includes('sensitive'),
  )
})

test('Multi-company results page through memberships without collapsing or promoting roles', async () => {
  const api = testOrganizations()
  const owned = await api.create(randomUUID(), name, owner)
  const invited = await api.create(randomUUID(), name, recruiter)
  const unsupported = await api.create(randomUUID(), name, owner)
  const key = await api.add(invited.orgId, owner)
  api.rows.find((row) => row.id === unsupported.membershipId)!.role = 'org:unexpected'
  assert.deepEqual(
    await api.memberships(owner),
    new Map([
      [owned.orgId, { role: 'owner', membershipId: owned.membershipId }],
      [invited.orgId, { role: 'recruiter', membershipId: key }],
    ]),
  )
  await deny(api.verify(unsupported.orgId, owner, 'owner', unsupported.membershipId))
})

test('New organizations and recruiter seats respect conservative no-upgrade caps', async () => {
  const api = testOrganizations()
  const { orgId } = await api.create(randomUUID(), name, owner)
  for (let i = 1; i < 20; i++) await api.add(orgId, 'user_' + i)
  assert.equal(api.rows.length, 20)
  await deny(api.add(orgId, 'user_extra'), 429)
  for (let i = 1; i < 100; i++) await api.create(randomUUID(), name, 'user_' + i)
  await deny(api.create(randomUUID(), name, 'user_additional'), 429)
  assert.equal(api.orgs.length, 100)
})

test('Only explicitly enabled production builds can run the migration helper', () => {
  assert.equal(productionOrganizations({}), false)
  assert.equal(productionOrganizations({ VERCEL_ENV: 'production' }), false)
  assert.equal(productionOrganizations({ AJ_CLERK_ORGS: 'true', VERCEL_ENV: 'production' }), false)
  assert.equal(productionOrganizations({ AJ_CLERK_ORGS: 'enabled', VERCEL_ENV: 'preview' }), false)
  assert.equal(productionOrganizations({ AJ_CLERK_ORGS: 'enabled', VERCEL_ENV: 'production' }), true)
})

test('Interrupted Clerk backfill resumes by ID, never rebinding or restoring a removed recruiter', async () => {
  const api = testOrganizations()
  const team = { id: randomUUID(), name, owner_id: owner, clerk_org_id: null }
  const roster = [
    { id: randomUUID(), role: 'owner', user_id: owner, clerk_membership_id: null },
    { id: randomUUID(), role: 'recruiter', user_id: recruiter, clerk_membership_id: null },
  ]
  await assert.rejects(projectTeam(team, roster.slice(1), api))
  await assert.rejects(projectTeam(team, [...roster, roster[1]], api))
  await assert.rejects(projectTeam(team, Array(21).fill(roster[1]), api))
  assert.deepEqual(api.operations, [])
  const plan = await projectTeam(team, roster, api)
  assert.ok(plan)
  assert.deepEqual(await projectTeam(team, roster, api), plan)
  assert.deepEqual(api.operations, ['create', 'add'])
  const bound = { ...team, clerk_org_id: plan.orgId }
  const members = roster.map((m) => ({ ...m, clerk_membership_id: plan.bindings.get(m.id) }))
  await api.remove(plan.orgId, recruiter, members[1].clerk_membership_id!)
  assert.equal(await projectTeam(bound, members, api), null)
  await assert.rejects(projectTeam(bound, roster, api))
  await assert.rejects(projectTeam(team, members, api))
  assert.deepEqual(api.operations, ['create', 'add', 'remove'])
})

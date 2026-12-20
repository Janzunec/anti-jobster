import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

test('Installed Clerk SDK uses scoped organization endpoints and private UUID metadata only', async (t) => {
  // Patch the HTTP boundary before loading Clerk. No real instance, keys or network.
  const calls: { path: string; method: string; query: URLSearchParams; body: unknown }[] = []
  const team = randomUUID()
  const origin = 'https://clerk.integration.invalid'
  const org = {
    id: 'org_fixture',
    object: 'organization',
    name: 'Fixture',
    max_allowed_memberships: 20,
    created_by: 'user_owner',
    private_metadata: { antiJobsterTeamId: team },
  }
  const member = (userId: string, role: string) => ({
    id: 'orgmem_' + userId,
    object: 'organization_membership',
    organization: org,
    role,
    permissions: [],
    public_user_data: { user_id: userId, identifier: 'fixture' },
  })
  const owner = member('user_owner', 'org:admin')
  const recruiter = member('user_rec', 'org:member')
  const result = [
    { data: [], total_count: 0 },
    org,
    { data: [owner], total_count: 1 },
    { data: [owner], total_count: 1 },
    recruiter,
    { data: [recruiter], total_count: 1 },
    { data: [recruiter], total_count: 1 },
    { data: [recruiter], total_count: 1 },
    recruiter,
  ]
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    const url = new URL(path)
    assert.equal(url.origin, origin)
    calls.push({
      path: url.pathname,
      method: init.method!,
      query: url.searchParams,
      body: init.body ? JSON.parse(String(init.body)) : null,
    })
    return Response.json(result.shift())
  })
  const { createClerkClient } = await import('@clerk/backend')
  const { clerkAuthority } = await import('../lib/organizations')
  const sdk = createClerkClient({
    secretKey: 'sk_test_fixture',
    apiUrl: origin,
    telemetry: { disabled: true },
  })
  const authority = clerkAuthority(() => sdk)
  const created = await authority.create(team, org.name, 'user_owner')
  assert.deepEqual(created, { orgId: org.id, membershipId: owner.id })
  assert.deepEqual(calls[1].body, {
    name: org.name,
    created_by: 'user_owner',
    max_allowed_memberships: 20,
    private_metadata: { antiJobsterTeamId: team },
  })
  assert.equal(calls[2].query.get('user_id'), 'user_owner')
  const id = await authority.add(org.id, 'user_rec')
  assert.equal(id, recruiter.id)
  assert.deepEqual(calls[4].body, { user_id: 'user_rec', role: 'org:member' })
  await authority.verify(org.id, 'user_rec', 'recruiter', id)
  assert.equal(calls[5].query.get('user_id'), 'user_rec')
  assert.deepEqual((await authority.memberships('user_rec')).get(org.id), {
    role: 'recruiter',
    membershipId: id,
  })
  await authority.remove(org.id, 'user_rec', id)
  assert.equal(result.length, 0)
  assert.deepEqual(
    calls.map((c) => c.method + ' ' + c.path),
    [
      'GET /v1/organizations',
      'POST /v1/organizations',
      'GET /v1/organizations/org_fixture/memberships',
      'GET /v1/organizations/org_fixture/memberships',
      'POST /v1/organizations/org_fixture/memberships',
      'GET /v1/organizations/org_fixture/memberships',
      'GET /v1/users/user_rec/organization_memberships',
      'GET /v1/organizations/org_fixture/memberships',
      'DELETE /v1/organizations/org_fixture/memberships/user_rec',
    ],
  )
})

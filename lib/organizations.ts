import { createClerkClient, type OrganizationMembership } from '@clerk/nextjs/server'
import { NetworkError, type Team } from './network'

export const clerkOrganizationsEnabled = process.env.AJ_CLERK_ORGS === 'enabled'
const organizationLimit = 100
const memberLimit = 20
type Role = Team['role']
type Binding = { membershipId: string; role: Role }
export type OrganizationAuthority = {
  create(teamId: string, name: string, ownerId: string): Promise<{ orgId: string; membershipId: string }>
  memberships(userId: string): Promise<Map<string, Binding>>
  verify(orgId: string | null, userId: string, role: Role, membershipId: string | null): Promise<void>
  hasOwner?(orgId: string, userId: string): Promise<boolean>
  add(orgId: string, userId: string): Promise<string>
  remove(orgId: string, userId: string, membershipId: string): Promise<void>
  rename(orgId: string, name: string): Promise<void>
}

type Client = ReturnType<typeof createClerkClient>
type ClerkAPI = {
  users: Pick<Client['users'], 'getOrganizationMembershipList'>
  organizations: Pick<
    Client['organizations'],
    | 'getOrganizationList'
    | 'createOrganization'
    | 'updateOrganization'
    | 'getOrganizationMembershipList'
    | 'createOrganizationMembership'
    | 'deleteOrganizationMembership'
  >
}
const denied = (): never => {
  throw new NetworkError(403, 'This company membership is no longer available.')
}
const unavailable = (): never => {
  throw new NetworkError(503, 'Couldn’t verify company access. Please retry.')
}
function capacity(): never {
  throw new NetworkError(429, 'This workspace has reached the 20-member limit.')
}
function validOrg(id: string | null): asserts id is string {
  if (!id || !/^org_[a-zA-Z0-9_-]{1,124}$/.test(id)) denied()
}
function validUser(id: string) {
  if (!/^user_[a-zA-Z0-9_-]{1,123}$/.test(id)) denied()
}
function roleOf(member: OrganizationMembership): Role | undefined {
  return member.role === 'org:admin' ? 'owner' : member.role === 'org:member' ? 'recruiter' : undefined
}

async function call<T>(task: () => Promise<T>) {
  try {
    return await task()
  } catch (e) {
    if (e instanceof NetworkError) throw e
    // Clerk response bodies can contain identifiers. Never send or log them.
    const status = (e as { status?: number } | null)?.status
    if (status === 404) return denied()
    if (status === 429) throw new NetworkError(429, 'Company access is busy. Please retry shortly.')
    if (status === 422 || status === 400)
      throw new NetworkError(400, 'Clerk couldn’t accept this company or membership change.')
    return unavailable()
  }
}

function memberId(member: OrganizationMembership, orgId: string, userId: string, role: Role) {
  if (
    !member.id ||
    member.organization?.id !== orgId ||
    member.publicUserData?.userId !== userId ||
    roleOf(member) !== role
  )
    denied()
  return member.id
}

// This adapter is server-only. Callers must also verify the team, role and
// membership ID stored by the app. A Clerk role alone never grants assignments.
export function clerkAuthority(getClient: () => ClerkAPI): OrganizationAuthority {
  async function find(orgId: string, userId: string) {
    validOrg(orgId)
    validUser(userId)
    const result = await call(() =>
      getClient().organizations.getOrganizationMembershipList({
        organizationId: orgId,
        userId: [userId],
        limit: 2,
      }),
    )
    if (result.totalCount !== result.data.length || result.data.length > 1) unavailable()
    if (!result.data.length) return null
    const row = result.data[0]
    if (row.publicUserData?.userId !== userId || row.organization?.id !== orgId) denied()
    return row
  }
  return {
    async memberships(userId) {
      validUser(userId)
      const result = new Map<string, Binding>()
      let offset = 0
      do {
        const page = await call(() =>
          getClient().users.getOrganizationMembershipList({ userId, limit: 100, offset }),
        )
        if (
          !Number.isInteger(page.totalCount) ||
          page.totalCount < 0 ||
          (!page.data.length && offset < page.totalCount)
        )
          unavailable()
        for (const member of page.data) {
          const key = member.organization?.id
          const role = roleOf(member)
          if (!role) continue
          // The user-scoped endpoint may omit publicUserData.
          if (
            (member.publicUserData && member.publicUserData.userId !== userId) ||
            !key ||
            !member.id ||
            result.has(key)
          )
            unavailable()
          result.set(key, { role, membershipId: member.id })
        }
        offset += page.data.length
        if (offset >= page.totalCount) break
      } while (true)
      return result
    },
    async verify(orgId, userId, role, membershipId) {
      validOrg(orgId)
      if (!membershipId || (role !== 'owner' && role !== 'recruiter')) denied()
      const current = await find(orgId, userId)
      if (!current || memberId(current, orgId, userId, role) !== membershipId) denied()
    },
    async hasOwner(orgId, userId) {
      const current = await find(orgId, userId)
      return !!current && roleOf(current) === 'owner'
    },
    async create(teamId, name, ownerId) {
      validUser(ownerId)
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(teamId)) denied()
      // The caller holds the shared creation lock. Recover a previous API
      // success after a DB rollback only by its backend-only immutable UUID.
      const list = await call(() =>
        getClient().organizations.getOrganizationList({ limit: organizationLimit }),
      )
      if (list.totalCount > organizationLimit) throw new NetworkError(429, 'Organization limit reached.')
      if (list.totalCount !== list.data.length) unavailable()
      const matches = list.data.filter((org) => org.privateMetadata?.antiJobsterTeamId === teamId)
      if (matches.length > 1) denied()
      if (!matches.length && list.totalCount >= organizationLimit)
        throw new NetworkError(429, 'Organization limit reached.')
      const org =
        matches[0] ??
        (await call(() =>
          getClient().organizations.createOrganization({
            name,
            createdBy: ownerId,
            maxAllowedMemberships: memberLimit,
            privateMetadata: { antiJobsterTeamId: teamId },
          }),
        ))
      validOrg(org.id)
      if (org.createdBy !== ownerId || org.privateMetadata?.antiJobsterTeamId !== teamId) denied()
      if (!(org.maxAllowedMemberships > 0 && org.maxAllowedMemberships <= memberLimit)) unavailable()
      const owner = await find(org.id, ownerId)
      if (!owner) return denied()
      return { orgId: org.id, membershipId: memberId(owner, org.id, ownerId, 'owner') }
    },
    async add(orgId, userId) {
      validOrg(orgId)
      validUser(userId)
      // An invite is redeemed inside a locked DB transaction. A lost
      // response is safe to retry for this exact user, never a new admin.
      const list = await call(() =>
        getClient().organizations.getOrganizationMembershipList({
          organizationId: orgId,
          limit: memberLimit,
        }),
      )
      if (list.totalCount > memberLimit) capacity()
      if (list.totalCount !== list.data.length) unavailable()
      const prior = list.data.find((m) => m.publicUserData?.userId === userId)
      if (prior) return memberId(prior, orgId, userId, 'recruiter')
      if (list.totalCount >= memberLimit) capacity()
      const created = await call(() =>
        getClient().organizations.createOrganizationMembership({
          organizationId: orgId,
          userId,
          role: 'org:member',
        }),
      )
      return memberId(created, orgId, userId, 'recruiter')
    },
    async remove(orgId, userId, membershipId) {
      const current = await find(orgId, userId)
      if (!current) return // Already gone in Clerk. Clean up the projection.
      if (memberId(current, orgId, userId, 'recruiter') !== membershipId) denied()
      await call(() =>
        getClient().organizations.deleteOrganizationMembership({ organizationId: orgId, userId }),
      )
    },
    async rename(orgId, name) {
      validOrg(orgId)
      await call(() => getClient().organizations.updateOrganization(orgId, { name }))
    },
  }
}

let client: Client | undefined
export const organizations = clerkAuthority(() => {
  const secretKey = process.env.CLERK_SECRET_KEY
  if (!clerkOrganizationsEnabled || !secretKey) return unavailable()
  if (
    [process.env.VERCEL_ENV, process.env.VERCEL_TARGET_ENV].includes('production') &&
    !secretKey.startsWith('sk_live_')
  )
    return unavailable()
  return (client ??= createClerkClient({ secretKey }))
})

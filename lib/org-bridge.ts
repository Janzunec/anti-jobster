import type { Prisma } from '../generated/prisma/client'
import { NetworkError, type Team } from './network'
import { clerkOrganizationsEnabled, organizations, type OrganizationAuthority } from './organizations'

type Tx = Prisma.TransactionClient
type Policy = OrganizationAuthority | undefined
type Binding = {
  id: string
  role: Team['role']
  ownerId: string
  orgId: string | null
  membershipId: string | null
}
export const defaultPolicy = clerkOrganizationsEnabled ? organizations : undefined

function denied(): never {
  throw new NetworkError(403, 'This workspace or membership is unavailable.')
}
function checkWrite(count: number) {
  if (count !== 1) throw new NetworkError(409, 'Membership changed. Refresh your workspaces.')
}
function legacy(row: Pick<Binding, 'orgId' | 'membershipId'>) {
  // An old deployment or a removed feature flag cannot reauthorize a
  // previously linked team via its stale Neon projection.
  return row.orgId === null && row.membershipId === null
}

async function binding(tx: Tx, userId: string, teamId: string) {
  const [row] = await tx.$queryRaw<Binding[]>`
    SELECT t.id,m.role,t.owner_id AS "ownerId",t.clerk_org_id AS "orgId",m.clerk_membership_id AS "membershipId"
    FROM aj_team t JOIN aj_member m ON m.team_id=t.id AND m.owner_id=t.owner_id
    WHERE t.id=${teamId}::uuid AND m.user_id=aj_actor() AND m.user_id=${userId}`
  return row || denied()
}

// These checks supplement RLS and per-opening assignment checks. Never expose
// external IDs or authority responses on the app's public Team type.
export async function authorize(tx: Tx, userId: string, teamId: string, authority: Policy) {
  const row = await binding(tx, userId, teamId)
  if (!authority && legacy(row)) return
  if (!authority || !row.orgId || !row.membershipId) return denied()
  await authority.verify(row.orgId, userId, row.role, row.membershipId)
}

export async function authorizedTeams(
  tx: Tx,
  userId: string,
  teams: Team[],
  authority: Policy,
): Promise<Team[]> {
  if (!teams.length) return []
  const rows = await tx.$queryRaw<Binding[]>`
    SELECT t.id,m.role,t.owner_id AS "ownerId",t.clerk_org_id AS "orgId",m.clerk_membership_id AS "membershipId"
    FROM aj_team t JOIN aj_member m ON m.team_id=t.id AND m.owner_id=t.owner_id
    WHERE m.user_id=aj_actor() AND m.user_id=${userId}`
  const byId = new Map(rows.map((row) => [row.id, row]))
  const live =
    authority && rows.some((r) => r.orgId && r.membershipId) ? await authority.memberships(userId) : null
  return teams.filter((team) => {
    const row = byId.get(team.id)
    if (!row || row.role !== team.role) return false
    if (!authority) return legacy(row)
    if (!row.orgId || !row.membershipId) return false
    const membership = live?.get(row.orgId)
    return membership?.role === row.role && membership.membershipId === row.membershipId
  })
}

async function record(tx: Tx, teamId: string, membershipId: string) {
  if (!membershipId) denied()
  checkWrite(
    await tx.$executeRaw`UPDATE aj_member SET clerk_membership_id=${membershipId}
    WHERE team_id=${teamId}::uuid AND user_id=aj_actor() AND clerk_membership_id IS NULL`,
  )
}

// Called only after inserting the team + owner in a transaction holding
// the shared organization creation lock.
export async function bindNew(tx: Tx, userId: string, teamId: string, name: string, authority: Policy) {
  const row = await binding(tx, userId, teamId)
  if (row.role !== 'owner' || row.ownerId !== userId || !legacy(row)) return denied()
  if (!authority) return
  const created = await authority.create(teamId, name, userId)
  if (!created.orgId) denied()
  checkWrite(
    await tx.$executeRaw`UPDATE aj_team SET clerk_org_id=${created.orgId}
    WHERE id=${teamId}::uuid AND owner_id=aj_actor() AND clerk_org_id IS NULL`,
  )
  await record(tx, teamId, created.membershipId)
}

// The one-use invite must already have been claimed by this exact actor
// in the same team-locked transaction. No arbitrary user or role input.
export async function bindJoined(tx: Tx, userId: string, teamId: string, authority: Policy) {
  const row = await binding(tx, userId, teamId)
  if (row.role !== 'recruiter' || row.ownerId === userId || row.membershipId !== null) return denied()
  if (!authority && legacy(row)) return
  if (!authority || !row.orgId) return denied()
  const ownerActive = authority.hasOwner
    ? await authority.hasOwner(row.orgId, row.ownerId)
    : (await authority.memberships(row.ownerId)).get(row.orgId)?.role === 'owner'
  if (!ownerActive) return denied()
  await record(tx, teamId, await authority.add(row.orgId, userId))
}

// The caller has already authorized the owner under the team lock. Re-scope
// both IDs locally to ensure the target is a recruiter from the same company.
export async function removeRecruiter(tx: Tx, teamId: string, memberId: string, authority: Policy) {
  const [row] = await tx.$queryRaw<
    { userId: string; orgId: string | null; membershipId: string | null }[]
  >`
    SELECT m.user_id AS "userId", t.clerk_org_id AS "orgId",m.clerk_membership_id AS "membershipId"
    FROM aj_team t JOIN aj_member m ON m.team_id=t.id AND m.owner_id=t.owner_id
    WHERE t.id=${teamId}::uuid AND t.owner_id=aj_actor() AND m.id=${memberId}::uuid
      AND m.role='recruiter' AND m.user_id<>aj_actor()`
  if (!row) return denied()
  if (!authority && legacy(row)) return
  if (!authority || !row.orgId || !row.membershipId) return denied()
  await authority.remove(row.orgId, row.userId, row.membershipId)
}

export async function renameTeam(tx: Tx, teamId: string, name: string, authority: Policy) {
  const [row] = await tx.$queryRaw<Pick<Binding, 'orgId' | 'membershipId'>[]>`
    SELECT t.clerk_org_id AS "orgId",m.clerk_membership_id AS "membershipId"
    FROM aj_team t JOIN aj_member m ON m.team_id=t.id AND m.user_id=t.owner_id
    WHERE t.id=${teamId}::uuid AND t.owner_id=aj_actor() AND m.role='owner'`
  if (!row) return denied()
  if (!authority && legacy(row)) return
  if (!authority || !row.orgId || !row.membershipId) return denied()
  await authority.rename(row.orgId, name)
}

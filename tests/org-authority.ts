import { randomUUID } from 'node:crypto'
import { clerkAuthority } from '../lib/organizations'

// Only the remote transport is substituted. Tests exercise the production
// ownership, freshness and role checks without credentials, users or requests.
export function testOrganizations() {
  type Org = {
    id: string
    name: string
    createdBy?: string
    maxAllowedMemberships: number
    privateMetadata: Record<string, unknown>
  }
  type Row = { id: string; organization: Org; role: string; publicUserData: { userId: string } }
  const orgs: Org[] = []
  const rows: Row[] = []
  const operations: string[] = []
  let offline = false
  const page = <T>(values: T[], limit = 100, offset = 0) => {
    if (offline) throw Error('Upstream error with sensitive details')
    return { data: values.slice(offset, offset + limit), totalCount: values.length }
  }
  function enlist(organization: Org, userId: string, role: string) {
    const member = { id: 'orgmem_' + randomUUID(), organization, role, publicUserData: { userId } }
    rows.push(member)
    return member
  }
  function getOrg(orgId: string) {
    const org = orgs.find((o) => o.id === orgId)
    if (!org) throw { status: 404 }
    return org
  }
  const sdk = {
    organizations: {
      async getOrganizationList({ limit }: { limit: number }) {
        return page(orgs, limit)
      },
      async createOrganization(params: Omit<Org, 'id'>) {
        if ('publicMetadata' in params || Object.keys(params.privateMetadata).length !== 1)
          throw Error('Unexpected public or private data')
        const org = { ...params, id: 'org_' + randomUUID() }
        orgs.push(org)
        operations.push('create')
        enlist(org, org.createdBy!, 'org:admin')
        return org
      },
      async getOrganizationMembershipList({
        organizationId,
        userId,
        limit,
      }: {
        organizationId: string
        userId?: string[]
        limit?: number
      }) {
        getOrg(organizationId)
        return page(
          rows.filter(
            (row) =>
              row.organization.id === organizationId &&
              (!userId || userId.includes(row.publicUserData.userId)),
          ),
          limit,
        )
      },
      async createOrganizationMembership({
        organizationId,
        userId,
        role,
      }: {
        organizationId: string
        userId: string
        role: string
      }) {
        operations.push('add')
        return enlist(getOrg(organizationId), userId, role)
      },
      async deleteOrganizationMembership({
        organizationId,
        userId,
      }: {
        organizationId: string
        userId: string
      }) {
        const index = rows.findIndex(
          (row) => row.organization.id === organizationId && row.publicUserData.userId === userId,
        )
        if (index < 0) throw { status: 404 }
        operations.push('remove')
        return rows.splice(index, 1)[0]
      },
      async updateOrganization(orgId: string, { name }: { name: string }) {
        operations.push('rename')
        return Object.assign(getOrg(orgId), { name })
      },
    },
    users: {
      async getOrganizationMembershipList({ userId, offset }: { userId: string; offset: number }) {
        // A single row per page exercises every page of the user's teams.
        return page(
          rows.filter((row) => row.publicUserData.userId === userId),
          1,
          offset,
        )
      },
    },
  }
  return {
    ...clerkAuthority(() => sdk as unknown as ReturnType<Parameters<typeof clerkAuthority>[0]>),
    orgs,
    rows,
    operations,
    outage: (value: boolean) => {
      offline = value
    },
  }
}

import { databaseUrl } from './database.mjs'
import { PrismaPg } from '@prisma/adapter-pg'
import { Prisma, PrismaClient } from '../generated/prisma/client'
import { defaultFilters, emptyState, type Change, type Job, type State } from './types'
import { filterSchema } from './changes'

type Tx = Prisma.TransactionClient
const globalDB = globalThis as typeof globalThis & { antiJobster?: PrismaClient }
function client() {
  const connectionString = databaseUrl()
  if (!connectionString) throw Error('Postgres unavailable')
  return (globalDB.antiJobster ??= new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: 3,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 10000,
    }),
  }))
}

// Use an interactive transaction so the RLS identity and the queries use the
// same pooled connection. set_config(..., true) expires at commit or rollback.
export async function asSeeker<T>(id: string, task: (tx: Tx) => Promise<T>) {
  if (!id || id.length > 128) throw Error('Missing identity')
  return client().$transaction(
    async (tx) => {
      const [role] = await tx.$queryRaw<{ permitted: boolean }[]>`
      SELECT set_config('app.user_id', ${id}, true)::text AS identity,
        set_config('TimeZone', 'UTC', true) AS timezone,
        NOT (rolsuper OR rolbypassrls OR rolcreaterole)
        AND pg_has_role(current_user, 'anti_jobster_member', 'USAGE')
        AND row_security_active('"Seeker"') AND row_security_active('"Decision"')
        AND row_security_active('"Application"') AND row_security_active('"SeekerSetup"')
        AND row_security_active('aj_team') AND row_security_active('aj_member') AND row_security_active('aj_invite')
        AND row_security_active('aj_opening') AND row_security_active('aj_thread')
        AND row_security_active('aj_review_event') AND row_security_active('aj_card')
        AND row_security_active('aj_block') AND row_security_active('aj_meter')
        AND row_security_active('aj_message') AND row_security_active('aj_receipt') AS permitted
      FROM pg_roles WHERE rolname=current_user`
      if (!role?.permitted) throw Error('Restricted DB login required')
      return task(tx)
    },
    { maxWait: 10000, timeout: 10000, isolationLevel: 'ReadCommitted' },
  )
}

export async function readState(userId: string): Promise<State> {
  return asSeeker(userId, async (tx) => {
    // A shared lock keeps all of the included reads at the same revision.
    await tx.$queryRaw`SELECT revision FROM "Seeker" WHERE "userId"=${userId} FOR SHARE`
    const row = await tx.seeker.findUnique({
      where: { userId },
      include: {
        choices: { orderBy: { updatedAt: 'desc' } },
        applications: { orderBy: { updatedAt: 'desc' } },
      },
    })
    if (!row) return emptyState
    return {
      revision: row.revision,
      profile: { headline: row.headline, skills: row.skills },
      filters: filterSchema.parse({ ...defaultFilters, ...(row.preferences as object) }),
      decisions: row.choices.map(({ jobId, choice, snapshot }) => ({
        jobId,
        choice,
        snapshot: snapshot as Job | null,
      })),
      applications: row.applications.map(({ jobId, stage, notes, snapshot, createdAt }) => ({
        jobId,
        stage,
        notes,
        snapshot: snapshot as Job,
        createdAt: createdAt.toISOString(),
      })),
    }
  })
}
export class Conflict extends Error {}
export class NotAvailable extends Error {}
export async function writeChange(
  userId: string,
  revision: number,
  c: Change,
  job?: Job,
  requestId?: string,
) {
  return asSeeker(userId, async (tx) => {
    if (c.kind === 'filters')
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended(${'card:' + userId},0))`
    if (!revision) await tx.seeker.createMany({ data: [{ userId }], skipDuplicates: true })
    const update = await tx.seeker.updateMany({
      where: { userId, revision },
      data: {
        revision: { increment: 1 },
        lastRequest: requestId || null,
        ...(c.kind === 'profile' ? c.profile : {}),
        ...(c.kind === 'filters' ? { preferences: c.filters } : {}),
      },
    })
    if (!update.count) {
      // A retry can follow a committed change whose HTTP response was lost.
      // Only acknowledge the same request at the immediately following revision.
      const last = await tx.seeker.findUnique({
        where: { userId },
        select: { revision: true, lastRequest: true },
      })
      if (requestId && last?.lastRequest === requestId && last.revision === revision + 1)
        return last.revision
      throw new Conflict()
    }
    if (c.kind === 'choose' || c.kind === 'track') {
      const jobId = c.jobId
      const where = { userId_jobId: { userId, jobId } }
      if (c.kind === 'choose') {
        if (c.choice === 'clear') await tx.decision.deleteMany({ where: { userId, jobId } })
        else {
          if (!job || job.id !== jobId) throw new NotAvailable()
          const data = { choice: c.choice, snapshot: c.choice === 'save' ? job : Prisma.DbNull }
          await tx.decision.upsert({ where, create: { userId, jobId, ...data }, update: data })
        }
      } else if (c.stage === 'clear') await tx.application.deleteMany({ where: { userId, jobId } })
      else {
        const data = { stage: c.stage, notes: c.notes }
        const existing = await tx.application.updateMany({ where: { userId, jobId }, data })
        if (!existing.count) {
          const snapshot =
            job?.id === jobId ? job : ((await tx.decision.findUnique({ where }))?.snapshot as Job | null)
          if (!snapshot) throw new NotAvailable()
          await tx.application.create({ data: { userId, jobId, snapshot, ...data } })
        }
      }
    } else if (c.kind === 'resetPasses')
      await tx.decision.deleteMany({ where: { userId, choice: 'pass' } })
    return revision + 1
  })
}

import { eligibleCard, visibility } from './visibility'
import {
  authorize,
  authorizedTeams,
  bindNew,
  bindJoined,
  removeRecruiter,
  renameTeam,
  defaultPolicy,
} from './org-bridge'
import type { OrganizationAuthority } from './organizations'
import type { Job } from './types'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { Prisma } from '../generated/prisma/client'
import { asSeeker } from './store'
import { modes, types } from './changes'
import {
  NetworkError,
  type Team,
  type Thread,
  type Opening,
  type Member,
  type Invite,
  type Message,
} from './network'

const text = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !s.includes('\0'))
const uuid = z.uuid()
const jobId = z.string().regex(/^native-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const company = {
  name: text(90, 2),
  website: text(240).refine((s) => {
    if (s === '') return true
    try {
      const u = new URL(s)
      return u.protocol === 'https:' && !u.username && !u.password
    } catch {
      return false
    }
  }),
  about: text(1200),
}
const opening = z.strictObject({
  id: jobId.optional(),
  title: text(120, 2),
  location: text(120, 2),
  mode: z.enum(modes),
  type: z.enum(types),
  salary: text(100),
  description: text(5000, 20),
  skills: z.array(text(50, 1)).max(20),
  assignee: uuid.nullable(),
})
const teamId = uuid
const thread = { teamId: uuid.optional(), threadId: uuid }
const mail = { requestId: uuid, body: text(2000, 1) }
export const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('teams') }),
  z.strictObject({ kind: z.literal('visibility') }),
  z.strictObject({
    kind: z.literal('setVisibility'),
    enabled: z.boolean(),
    version: z.int().nonnegative(),
    headline: text(100),
    skills: z.array(text(50, 1)).max(24),
  }),
  z.strictObject({ kind: z.literal('candidates'), teamId, jobId }),
  z.strictObject({
    kind: z.literal('outreach'),
    teamId,
    jobId,
    candidateId: z.string().regex(/^[a-f0-9]{64}$/),
    body: text(1200, 1),
    requestId: uuid,
  }),
  z.strictObject({
    kind: z.literal('apply'),
    jobId,
    alias: text(60, 1),
    body: text(2000, 20),
    requestId: uuid,
  }),
  z.strictObject({ kind: z.literal('myContacts') }),
  z.strictObject({ kind: z.literal('createTeam'), ...company, displayName: text(60, 1) }),
  z.strictObject({ kind: z.literal('preview'), token }),
  z.strictObject({ kind: z.literal('join'), token }),
  z.strictObject({ kind: z.literal('team'), teamId }),
  z.strictObject({ kind: z.literal('updateTeam'), teamId, ...company }),
  z.strictObject({ kind: z.literal('invite'), teamId, name: text(60, 1) }),
  z.strictObject({ kind: z.literal('cancelInvite'), teamId, inviteId: uuid }),
  z.strictObject({ kind: z.literal('removeMember'), teamId, memberId: uuid }),
  z.strictObject({ kind: z.literal('assign'), teamId, jobId, assignee: uuid.nullable() }),
  z.strictObject({ kind: z.literal('saveOpening'), teamId, opening }),
  z.strictObject({ kind: z.literal('publish'), teamId, jobId }),
  z.strictObject({ kind: z.literal('close'), teamId, jobId }),
  z.strictObject({ kind: z.literal('inbox'), teamId: uuid.optional() }),
  z.strictObject({ kind: z.literal('unread'), teamId: uuid.optional() }),
  z.strictObject({ kind: z.literal('thread'), ...thread }),
  z.strictObject({ kind: z.literal('read'), ...thread, lastMessageId: uuid }),
  z.strictObject({ kind: z.literal('send'), ...thread, ...mail }),
  z.strictObject({ kind: z.literal('contact'), jobId, alias: text(60, 1), ...mail }),
  z.strictObject({ kind: z.literal('block'), threadId: uuid, blocked: z.boolean() }),
])
type Tx = Prisma.TransactionClient
type Action = z.infer<typeof actionSchema>
const sql = Prisma.sql
function forbidden(): never {
  throw new NetworkError(403, 'This workspace or conversation is unavailable. Check your access.')
}
function invalidLink(): never {
  throw new NetworkError(
    410,
    'This invitation is invalid, expired or already used. Check your workspaces or ask the owner for a new link.',
  )
}
function limited(message: string): never {
  throw new NetworkError(429, message)
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

async function lock(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended(${key},0))`
}
const teamQuery = sql`SELECT c.id,c.name,c.about,c.website,c.verified,m.role FROM aj_team c
   JOIN aj_member m ON m.team_id=c.id AND m.user_id=aj_actor()`
async function membership(tx: Tx, id: string) {
  const [team] = await tx.$queryRaw<Team[]>(sql`${teamQuery} WHERE c.id=${id}::uuid`)
  return team || forbidden()
}
async function viewTeam(tx: Tx, team: Team) {
  const owner = team.role === 'owner',
    id = team.id
  const members = await tx.$queryRaw<Member[]>`SELECT id,name,role FROM aj_member
   WHERE team_id=${id}::uuid AND (owner_id=aj_actor() OR user_id=aj_actor()) ORDER BY role,name`
  const openings = await tx.$queryRaw<
    Opening[]
  >`SELECT j.id,title,location,mode,type,salary,description,skills,assignee,status,published AS "publishedAt"
   FROM aj_opening j JOIN aj_member m ON m.team_id=j.team_id
   WHERE m.user_id=aj_actor() AND j.team_id=${id}::uuid AND (m.role='owner' OR j.assignee=m.id)
   ORDER BY j.created DESC`
  const invites = owner
    ? await tx.$queryRaw<Invite[]>`SELECT id,name,expires AS "expiresAt" FROM aj_invite
   WHERE team_id=${id}::uuid AND owner_id=aj_actor() AND expires>now() ORDER BY expires DESC`
    : []
  return { team, members, openings, invites }
}

async function manage(
  tx: Tx,
  a: Exclude<Extract<Action, { teamId: string }>, { kind: 'outreach' | 'candidates' }>,
  authority: OrganizationAuthority | undefined,
) {
  const id = a.teamId

  const team = await membership(tx, id)
  if (a.kind === 'team') return viewTeam(tx, team)
  if (team.role !== 'owner') forbidden()
  const where = sql`team_id=${id}::uuid AND owner_id=aj_actor()`
  let changed = 0
  if (a.kind === 'updateTeam') {
    if (team.name !== a.name) await renameTeam(tx, id, a.name, authority)
    await tx.$executeRaw`UPDATE aj_team SET name=${a.name},website=${a.website},about=${a.about}
     WHERE id=${id}::uuid AND owner_id=aj_actor()`
    return membership(tx, id)
  }
  if (a.kind === 'invite') {
    await tx.$executeRaw(sql`DELETE FROM aj_invite WHERE ${where} AND expires<=now()`)
    const [counts] = await tx.$queryRaw<{ n: number }[]>(sql`SELECT
      ((SELECT count(*) FROM aj_invite WHERE ${where})+(SELECT count(*) FROM aj_member WHERE ${where}))::int n`)
    if (counts.n >= 20) limited('This workspace has reached 19 recruiters and pending invitations.')
    const token = randomBytes(32).toString('base64url')
    await tx.$executeRaw`INSERT INTO aj_invite(team_id,owner_id,name,digest)
     VALUES(${id}::uuid,aj_actor(),${a.name},${digest(token)})`
    return { token }
  }
  if (a.kind === 'cancelInvite')
    changed = await tx.$executeRaw(sql`DELETE FROM aj_invite WHERE ${where} AND id=${a.inviteId}::uuid`)
  if (a.kind === 'removeMember') await removeRecruiter(tx, id, a.memberId, authority)
  if (a.kind === 'removeMember')
    changed = await tx.$executeRaw(
      sql`DELETE FROM aj_member WHERE ${where} AND id=${a.memberId}::uuid AND role='recruiter'`,
    )
  if (a.kind === 'assign' || a.kind === 'saveOpening') {
    const who = a.kind === 'assign' ? a.assignee : a.opening.assignee
    if (
      who &&
      !(await tx.$queryRaw<unknown[]>(sql`SELECT 1 FROM aj_member WHERE ${where} AND id=${who}::uuid`))
        .length
    )
      forbidden()
    if (a.kind === 'assign')
      changed = await tx.$executeRaw(
        sql`UPDATE aj_opening SET assignee=${who}::uuid WHERE ${where} AND id=${a.jobId}`,
      )
    else {
      const j = a.opening
      const fields = sql`${j.title},${j.location},${j.mode},${j.type},${j.salary},${j.description},${j.skills}::text[],${who}::uuid`
      if (j.id)
        changed = await tx.$executeRaw(
          sql`UPDATE aj_opening SET (title,location,mode,type,salary,description,skills,assignee)=(${fields}) WHERE ${where} AND id=${j.id}`,
        )
      else {
        const [count] = await tx.$queryRaw<{ n: number }[]>(
          sql`SELECT count(*)::int n FROM aj_opening WHERE ${where}`,
        )
        if (count.n >= 100) limited('This company has reached 100 openings. Edit an existing one.')
        changed =
          await tx.$executeRaw(sql`INSERT INTO aj_opening(team_id,owner_id,title,location,mode,type,salary,description,skills,assignee)
         VALUES (${id}::uuid,aj_actor(),${fields})`)
      }
    }
  }
  if (a.kind === 'publish' || a.kind === 'close') {
    await lock(tx, 'job:' + a.jobId)
    const status = a.kind === 'publish' ? 'published' : 'closed'
    changed = await tx.$executeRaw(sql`UPDATE aj_opening SET status=${status},
     published=CASE WHEN ${status}='published' THEN coalesce(published,now()) ELSE published END
     WHERE ${where} AND id=${a.jobId}`)
  }
  if (!changed) forbidden()
  return { ok: true }
}

// Always scope the requested mailbox separately from RLS. A seeker may
// legitimately have access to several unrelated company workspaces.
function inboxScope(teamId?: string) {
  return teamId
    ? sql`t.team_id=${teamId}::uuid AND t.seeker<>aj_actor() AND EXISTS
   (SELECT FROM aj_opening j JOIN aj_member m ON j.team_id=m.team_id
    WHERE j.id=t.job_id AND m.user_id=aj_actor() AND (m.role='owner' OR m.id=j.assignee))`
    : sql`t.seeker=aj_actor()`
}
const threadQuery = sql`SELECT t.id,t.team_id AS "companyId",t.job_id AS "jobId",t.company,t.title,t.alias,
 COALESCE((SELECT c.verified FROM aj_team c WHERE c.id=t.team_id AND c.name=t.company),false) verified,
 last.body AS "last",last.sent AS "updatedAt",t.blocked, t.pending,t.introduced_by IS NOT NULL AS introduced,
 NOT t.blocked AND (NOT t.pending OR t.seeker=aj_actor()) AS "canReply",
 NOT t.blocked AND NOT t.pending AS "companyCanSend",
 (SELECT sent FROM aj_message WHERE thread_id=t.id AND application LIMIT 1) AS "appliedAt",
 EXISTS(SELECT FROM aj_message incoming WHERE incoming.thread_id=t.id AND
    incoming.side=CASE WHEN t.seeker=aj_actor() THEN 'company' ELSE 'seeker' END AND incoming.seq>coalesce(r.seq,0)) AS unread
 FROM aj_thread t JOIN LATERAL
 (SELECT body,sent FROM aj_message WHERE thread_id=t.id ORDER BY seq DESC LIMIT 1) last ON true
 LEFT JOIN aj_receipt r ON r.thread_id=t.id AND r.reader=aj_actor()`

async function writeMessage(
  tx: Tx,
  id: string,
  side: 'seeker' | 'company',
  a: Extract<Action, { body: string }>,
) {
  const [prior] = await tx.$queryRaw<
    { thread: string; body: string; application: boolean }[]
  >`SELECT thread_id AS thread,body,application FROM aj_message
   WHERE sender=aj_actor() AND request_id=${a.requestId}::uuid`
  if (prior) {
    if (prior.thread !== id || prior.body !== a.body || prior.application !== (a.kind === 'apply'))
      throw new NetworkError(409, 'Message changed. Refresh the conversation.')
    return { threadId: id }
  }
  const [rate] = await tx.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int n FROM aj_message WHERE sender=aj_actor() AND sent>now()-interval '1 minute'`
  if (rate.n >= 20) limited('Please wait a minute before sending more messages.')
  await tx.$executeRaw`INSERT INTO aj_message(thread_id,sender,side,body,request_id,application)
   VALUES(${id}::uuid,aj_actor(),${side},${a.body},${a.requestId}::uuid,${a.kind === 'apply'})`
  if (side === 'seeker')
    await tx.$executeRaw`UPDATE aj_thread SET pending=false WHERE id=${id}::uuid AND seeker=aj_actor() AND pending`
  return { threadId: id }
}
type Direct = {
  team: string
  title: string
  company: string
  verified: boolean
  mode: string
  type: string
  location: string
  skills: string[]
  salary: string
  summary: string
  published: Date
}
async function currentJob(tx: Tx, id: string): Promise<Job> {
  const [job] = await tx.$queryRaw<
    Direct[]
  >`SELECT j.team_id AS team,j.title,c.name AS company,c.verified,
  j.mode,j.type,j.location,j.skills,j.salary,left(j.description,320) AS summary,j.published
  FROM aj_opening j JOIN aj_team c ON c.id=j.team_id WHERE j.id=${id} AND j.status='published'`
  if (!job) throw new NetworkError(410, 'This opening is no longer available.')
  const { team, published, ...fields } = job
  return {
    ...fields,
    id,
    teamId: team,
    source: 'Anti-Jobster',
    department: '',
    url: 'https://anti-jobster.vercel.app/#opening=' + id,
    posted: published.toISOString(),
  }
}
async function contact(tx: Tx, a: Extract<Action, { kind: 'contact' | 'apply' }>) {
  await lock(tx, 'job:' + a.jobId)
  const job = await currentJob(tx, a.jobId)
  const team = job.teamId!
  const [state] = await tx.$queryRaw<{ staff: boolean; blocked: boolean }[]>`
  SELECT aj_staff(${team}::uuid,aj_actor()) AS staff, EXISTS(SELECT FROM aj_block WHERE team_id=${team}::uuid AND seeker=aj_actor()) AS blocked`
  if (state.staff)
    throw new NetworkError(410, 'You belong to this company. Open your team inbox instead.')
  if (state.blocked)
    throw new NetworkError(409, 'You blocked this company. Unblock it in your inbox first.')
  const [existing] = await tx.$queryRaw<
    { id: string; alias: string }[]
  >`SELECT id,alias FROM aj_thread WHERE seeker=aj_actor() AND job_id=${a.jobId}`
  if (existing) {
    const [prior] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM aj_message WHERE thread_id=${existing.id}::uuid AND sender=aj_actor() AND request_id=${a.requestId}::uuid AND body=${a.body} AND application=${a.kind === 'apply'}`
    if (prior) return { threadId: existing.id }
    if (a.kind === 'contact')
      throw new NetworkError(409, 'A conversation already exists. Open your inbox to reply.')
    if (existing.alias !== a.alias)
      throw new NetworkError(409, 'This conversation changed. Reopen the job to use its display name.')
    if (
      (
        await tx.$queryRaw<
          unknown[]
        >`SELECT 1 FROM aj_message WHERE thread_id=${existing.id}::uuid AND application`
      ).length
    )
      throw new NetworkError(409, 'Already submitted. Open your inbox to view the application.')
  }
  let id = existing?.id
  if (!id) {
    const [rate] = await tx.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::int n FROM aj_thread WHERE seeker=aj_actor() AND introduced_by IS NULL AND created>now()-interval '1 hour'`
    if (rate.n >= 10)
      limited('You can start up to ten conversations in an hour. Please try again later.')
    const [created] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO aj_thread(team_id,job_id,seeker,alias,company,title)
    VALUES(${team}::uuid,${a.jobId},aj_actor(),${a.alias},${job.company},${job.title}) RETURNING id`
    id = created.id
  }
  const result = await writeMessage(tx, id, 'seeker', a)
  if (a.kind === 'apply') {
    // No private tracker fields are copied to the application. Preserve
    // existing private notes when adding a confirmed receipt.
    await tx.$executeRaw`INSERT INTO "Seeker"("userId",revision,"updatedAt") VALUES(aj_actor(),1,now())
     ON CONFLICT ("userId") DO UPDATE SET revision="Seeker".revision+1,"lastRequest"=null,"updatedAt"=now()`
    await tx.$executeRaw`INSERT INTO "Application"("userId","jobId",stage,snapshot,"updatedAt")
    VALUES(aj_actor(),${job.id},'applied',${JSON.stringify(job)}::jsonb,now())
    ON CONFLICT ("userId","jobId") DO UPDATE SET "updatedAt"=now(),snapshot=excluded.snapshot`
  }
  return result
}

type Projection = {
  person: string
  alias: string
  headline: string
  skills: string[]
  filters: unknown
  prefs: unknown
  id: string
  threadId: string | null
}
async function discover(
  tx: Tx,
  userId: string,
  a: Extract<Action, { kind: 'candidates' | 'outreach' }>,
  authority: OrganizationAuthority | undefined,
) {
  const sending = a.kind === 'outreach'
  if (sending) await lock(tx, 'job:' + a.jobId)
  const job = await currentJob(tx, a.jobId)
  if (job.teamId !== a.teamId) forbidden()
  const [member] = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM aj_opening j JOIN aj_member m ON m.team_id=j.team_id WHERE j.id=${a.jobId}
   AND m.user_id=aj_actor() AND (m.role='owner' OR j.assignee=m.id)`
  if (!member) forbidden()
  await tx.$queryRaw`SELECT set_config('app.opening_id',${a.jobId},true)`
  // A different opaque identifier for each role and sharing revision. Existing
  // in-app aliases, activity and other jobs do not affect inclusion or order.
  const projection = sql`SELECT c.user_id AS person,c.alias,c.headline,c.skills,c.filters,c.prefs,t.id AS "threadId",
   encode(sha256(convert_to(c.nonce::text||${a.jobId},'UTF8')),'hex') AS id
   FROM aj_card c LEFT JOIN aj_thread t ON t.job_id=${a.jobId} AND t.seeker=c.user_id
   WHERE c.enabled AND c.user_id<>aj_actor()`
  if (!sending) {
    const cards = await tx.$queryRaw<Projection[]>(sql`${projection} ORDER BY c.alias,c.nonce`)
    const candidates = cards.flatMap((c) => {
      const evidence = eligibleCard(job, c)
      if (!evidence.length) return []
      const { id, alias, headline, skills, threadId } = c
      return [{ id, alias, headline, skills, evidence, threadId }]
    })
    return { candidates }
  }
  function gone(): never {
    throw new NetworkError(409, 'This introduction is no longer available. Refresh People.')
  }
  const select = async () =>
    (
      await tx.$queryRaw<Projection[]>(sql`SELECT * FROM (${projection}) pool WHERE id=${a.candidateId}`)
    )[0]
  const before = await select()
  if (!before) gone()
  await lock(tx, 'card:' + before.person)
  // Recheck identity, membership, restrictions, blocks and opt-in while the
  // same consent lock is held by all writers, including preference updates.
  await authorize(tx, userId, a.teamId, authority)
  const c = await select()
  if (!c || !eligibleCard(job, c).length) gone()
  if (c.threadId) {
    const [prior] = await tx.$queryRaw<
      unknown[]
    >`SELECT 1 FROM aj_message WHERE sender=aj_actor() AND thread_id=${c.threadId}::uuid AND request_id=${a.requestId}::uuid AND body=${a.body}`
    if (prior) return { threadId: c.threadId }
    throw new NetworkError(409, 'This conversation already exists. Open the existing chat from People.')
  }
  const [counts] = await tx.$queryRaw<{ actor: number; team: number }[]>`
   SELECT count(*) FILTER(WHERE actor=aj_actor())::int actor,count(*) FILTER(WHERE team_id=${a.teamId}::uuid)::int team
   FROM aj_meter WHERE created>now()-interval '24 hours'`
  if (counts.actor >= 20 || counts.team >= 10)
    limited('Daily introduction limit reached. Try again later.')
  // The partial unique index covers all assignments and a second job without
  // revealing any other job or the status of an unrelated conversation.
  const [created] = await tx.$queryRaw<
    { id: string }[]
  >`INSERT INTO aj_thread(team_id,job_id,seeker,alias,company,title,introduced_by,intro_request,pending)
  VALUES(${a.teamId}::uuid,${a.jobId},${c.person},${c.alias},${job.company},${job.title},aj_actor(),${a.requestId}::uuid,true)
  ON CONFLICT DO NOTHING RETURNING id`
  if (!created) gone()
  await tx.$executeRaw`INSERT INTO aj_meter(team_id,actor) VALUES(${a.teamId}::uuid,aj_actor())`
  return writeMessage(tx, created.id, 'company', a)
}

async function mailbox(
  tx: Tx,
  a: Extract<Action, { kind: 'thread' | 'inbox' | 'unread' | 'block' | 'send' | 'read' }>,
) {
  const teamId = a.kind === 'block' ? undefined : a.teamId
  if (teamId) {
    await membership(tx, teamId)
  }
  const scope = inboxScope(teamId)
  if (a.kind === 'unread') {
    const [result] = await tx.$queryRaw<{ count: number }[]>(
      sql`SELECT count(*)::int AS count FROM (${threadQuery} WHERE ${scope}) inbox WHERE unread`,
    )
    return result
  }
  if (a.kind === 'inbox') {
    const threads = await tx.$queryRaw<Thread[]>(
      sql`${threadQuery} WHERE ${scope} ORDER BY last.sent DESC`,
    )
    return { threads }
  }
  const id = a.threadId,
    side = teamId ? 'company' : 'seeker'
  if (a.kind === 'block') {
    const [subject] = await tx.$queryRaw<
      { company: string }[]
    >`SELECT team_id AS company FROM aj_thread WHERE id=${id}::uuid AND seeker=aj_actor()`
    if (!subject) forbidden()
    await lock(tx, 'team:' + subject.company)
  }
  if (a.kind === 'send' || a.kind === 'block') await lock(tx, 'thread:' + id)
  const [thread] = await tx.$queryRaw<Thread[]>(sql`${threadQuery} WHERE ${scope} AND t.id=${id}::uuid`)
  if (!thread) forbidden()
  if (a.kind === 'send') {
    if (!thread.canReply) throw new NetworkError(409, 'This conversation is paused.')
    return writeMessage(tx, id, side, a)
  }
  if (a.kind === 'block') {
    if (a.blocked)
      await tx.$executeRaw`INSERT INTO aj_block(team_id,seeker) VALUES(${thread.companyId}::uuid,aj_actor()) ON CONFLICT DO NOTHING`
    else
      await tx.$executeRaw`DELETE FROM aj_block WHERE team_id=${thread.companyId}::uuid AND seeker=aj_actor()`
    const n =
      await tx.$executeRaw`UPDATE aj_thread SET blocked=${a.blocked} WHERE team_id=${thread.companyId}::uuid AND seeker=aj_actor()`
    if (!n) forbidden()
    return { ok: true }
  }
  if (a.kind === 'read') {
    const n = await tx.$executeRaw`INSERT INTO aj_receipt(thread_id,reader,side,seq)
      SELECT thread_id,aj_actor(),${side},seq FROM aj_message WHERE id=${a.lastMessageId}::uuid AND thread_id=${id}::uuid
      ON CONFLICT (thread_id,reader) DO UPDATE SET seq=greatest(aj_receipt.seq,excluded.seq)`
    if (!n) forbidden()
    return { ok: true }
  }
  const messages = await tx.$queryRaw<Message[]>`SELECT id,body,sent AS "sentAt",side,application,
    seq<=coalesce((SELECT max(seq) FROM aj_receipt WHERE thread_id=${id}::uuid AND side<>${side}),0) AS "lastRead"
    FROM aj_message WHERE thread_id=${id}::uuid ORDER BY seq`
  if (!messages.length) forbidden()
  return { thread, messages }
}

export function runAction(
  userId: string,
  a: Action,
  authority: OrganizationAuthority | undefined = defaultPolicy,
) {
  return asSeeker(userId, async (tx) => {
    if (a.kind === 'teams') {
      const teams = await tx.$queryRaw<Team[]>(sql`${teamQuery} ORDER BY c.created,c.id`)
      return {
        reviewer: userId === process.env.AJ_PLATFORM_ADMIN_ID,
        teams: await authorizedTeams(tx, userId, teams, authority),
      }
    }
    if (a.kind === 'myContacts') {
      const chats = await tx.$queryRaw`SELECT t.job_id AS "jobId",t.id,t.alias,t.blocked,
       (SELECT sent FROM aj_message WHERE thread_id=t.id AND application LIMIT 1) AS "appliedAt"
       FROM aj_thread t WHERE t.seeker=aj_actor()`
      const muted = await tx.$queryRaw<
        { id: string }[]
      >`SELECT team_id as id FROM aj_block WHERE seeker=aj_actor()`
      return { chats, muted: muted.map((m) => m.id) }
    }
    if (a.kind === 'setVisibility' || a.kind === 'visibility') {
      if (a.kind === 'setVisibility') await lock(tx, 'card:' + userId)
      return visibility(tx, a.kind === 'setVisibility' ? a : undefined)
    }
    if (['contact', 'apply', 'outreach', 'send', 'createTeam', 'join', 'block'].includes(a.kind))
      await lock(tx, 'user:' + userId)
    if ('teamId' in a && a.teamId) {
      if (!['team', 'inbox', 'unread', 'thread', 'read', 'candidates'].includes(a.kind))
        await lock(tx, 'team:' + a.teamId)
      await authorize(tx, userId, a.teamId, authority)
    }
    if (a.kind === 'outreach' || a.kind === 'candidates') return discover(tx, userId, a, authority)
    if (a.kind === 'createTeam') {
      await lock(tx, 'anti-jobster/organizations')
      const [count] = await tx.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int n FROM aj_team WHERE owner_id=aj_actor()`
      if (count.n >= 5) limited('You can own up to five companies.')
      const [row] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO aj_team(owner_id,name,website,about)
        VALUES(aj_actor(),${a.name},${a.website},${a.about}) RETURNING id`
      await tx.$executeRaw`INSERT INTO aj_member(team_id,owner_id,user_id,name,role) VALUES
        (${row.id}::uuid,aj_actor(),aj_actor(),${a.displayName},'owner')`
      await bindNew(tx, userId, row.id, a.name, authority)
      return membership(tx, row.id)
    }
    if (a.kind === 'preview') {
      const hash = digest(a.token)
      await tx.$queryRaw`SELECT set_config('app.invite_digest',${hash},true)`
      const [link] = await tx.$queryRaw<{ company: string; name: string; expiresAt: string }[]>`
       SELECT c.verified,c.name AS company,i.name,i.expires AS "expiresAt" FROM aj_invite i JOIN aj_team c ON c.id=i.team_id
       WHERE i.digest=${hash} AND i.expires>now() AND NOT EXISTS
         (SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=i.team_id)`
      return link || invalidLink()
    }
    if (a.kind === 'join') {
      const hash = digest(a.token)
      await tx.$queryRaw`SELECT set_config('app.invite_digest',${hash},true)`
      const [entry] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT team_id AS id FROM aj_invite WHERE digest=${hash} AND expires>now()`
      if (!entry) invalidLink()
      await lock(tx, 'team:' + entry.id)
      const [row] = await tx.$queryRaw<
        { id: string | null }[]
      >`SELECT aj_accept_invite(${digest(a.token)}) AS id`
      if (!row?.id || row.id !== entry.id) invalidLink()
      await bindJoined(tx, userId, row.id, authority)
      return membership(tx, row.id)
    }
    if (a.kind === 'contact' || a.kind === 'apply') return contact(tx, a)
    if (
      a.kind === 'inbox' ||
      a.kind === 'thread' ||
      a.kind === 'unread' ||
      a.kind === 'read' ||
      a.kind === 'send' ||
      a.kind === 'block'
    )
      return mailbox(tx, a)
    return manage(tx, a, authority)
  })
}

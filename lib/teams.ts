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

async function manage(tx: Tx, a: Extract<Action, { teamId: string }>) {
  const id = a.teamId
  if (a.kind !== 'team') await lock(tx, 'team:' + id)
  const team = await membership(tx, id)
  if (a.kind === 'team') return viewTeam(tx, team)
  if (team.role !== 'owner') forbidden()
  const where = sql`team_id=${id}::uuid AND owner_id=aj_actor()`
  let changed = 0
  if (a.kind === 'updateTeam') {
    await tx.$executeRaw`UPDATE aj_team SET name=${a.name},website=${a.website},about=${a.about}
     WHERE id=${id}::uuid AND owner_id=aj_actor()`
    return membership(tx, id)
  }
  if (a.kind === 'invite') {
    await tx.$executeRaw(sql`DELETE FROM aj_invite WHERE ${where} AND expires<=now()`)
    const [counts] = await tx.$queryRaw<{ n: number }[]>(sql`SELECT
      ((SELECT count(*) FROM aj_invite WHERE ${where})+(SELECT count(*) FROM aj_member WHERE ${where}))::int n`)
    if (counts.n >= 51) limited('This workspace has reached 50 recruiters and pending invitations.')
    const token = randomBytes(32).toString('base64url')
    await tx.$executeRaw`INSERT INTO aj_invite(team_id,owner_id,name,digest)
     VALUES(${id}::uuid,aj_actor(),${a.name},${digest(token)})`
    return { token }
  }
  if (a.kind === 'cancelInvite')
    changed = await tx.$executeRaw(sql`DELETE FROM aj_invite WHERE ${where} AND id=${a.inviteId}::uuid`)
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
 last.body AS "last",last.sent AS "updatedAt",t.blocked,NOT t.blocked AS "canReply",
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
    { thread: string; body: string }[]
  >`SELECT thread_id AS thread,body FROM aj_message
   WHERE sender=aj_actor() AND request_id=${a.requestId}::uuid`
  if (prior) {
    if (prior.thread !== id || prior.body !== a.body)
      throw new NetworkError(409, 'Message changed. Refresh the conversation.')
    return { threadId: id }
  }
  const [rate] = await tx.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int n FROM aj_message WHERE sender=aj_actor() AND sent>now()-interval '1 minute'`
  if (rate.n >= 20) limited('Please wait a minute before sending more messages.')
  await tx.$executeRaw`INSERT INTO aj_message(thread_id,sender,side,body,request_id)
   VALUES(${id}::uuid,aj_actor(),${side},${a.body},${a.requestId}::uuid)`
  return { threadId: id }
}
async function contact(tx: Tx, a: Extract<Action, { kind: 'contact' }>) {
  await lock(tx, 'job:' + a.jobId)
  const [job] = await tx.$queryRaw<{ team: string; title: string; company: string }[]>`
   SELECT j.team_id AS team,j.title,c.name AS company FROM aj_opening j JOIN aj_team c ON c.id=j.team_id
   WHERE j.id=${a.jobId} AND j.status='published' AND NOT EXISTS
    (SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=j.team_id)`
  if (!job) throw new NetworkError(410, 'This opening is unavailable or belongs to your own team.')
  const [existing] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM aj_thread WHERE seeker=aj_actor() AND job_id=${a.jobId}`
  if (existing) {
    const [prior] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM aj_message WHERE thread_id=${existing.id}::uuid AND sender=aj_actor() AND request_id=${a.requestId}::uuid AND body=${a.body}`
    if (prior) return { threadId: existing.id }
    throw new NetworkError(409, 'A conversation already exists. Open your inbox to reply.')
  }
  const [rate] = await tx.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int n FROM aj_thread WHERE seeker=aj_actor() AND created>now()-interval '1 hour'`
  if (rate.n >= 10) limited('You can start up to ten conversations in an hour. Please try again later.')
  const [created] = await tx.$queryRaw<
    { id: string }[]
  >`INSERT INTO aj_thread(team_id,job_id,seeker,alias,company,title)
 VALUES(${job.team}::uuid,${a.jobId},aj_actor(),${a.alias},${job.company},${job.title}) RETURNING id`
  return writeMessage(tx, created.id, 'seeker', a)
}

async function mailbox(
  tx: Tx,
  a: Extract<Action, { kind: 'thread' | 'inbox' | 'unread' | 'block' | 'send' | 'read' }>,
) {
  const teamId = a.kind === 'block' ? undefined : a.teamId
  if (teamId) {
    if (a.kind === 'send') await lock(tx, 'team:' + teamId)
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
  if (a.kind === 'send' || a.kind === 'block') await lock(tx, 'thread:' + id)
  const [thread] = await tx.$queryRaw<Thread[]>(sql`${threadQuery} WHERE ${scope} AND t.id=${id}::uuid`)
  if (!thread) forbidden()
  if (a.kind === 'send') {
    if (thread.blocked) throw new NetworkError(409, 'This conversation is paused.')
    return writeMessage(tx, id, side, a)
  }
  if (a.kind === 'block') {
    const n =
      await tx.$executeRaw`UPDATE aj_thread SET blocked=${a.blocked} WHERE id=${id}::uuid AND seeker=aj_actor()`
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
  const messages = await tx.$queryRaw<Message[]>`SELECT id,body,sent AS "sentAt",side,
    seq<=coalesce((SELECT max(seq) FROM aj_receipt WHERE thread_id=${id}::uuid AND side<>${side}),0) AS "lastRead"
    FROM aj_message WHERE thread_id=${id}::uuid ORDER BY seq`
  if (!messages.length) forbidden()
  return { thread, messages }
}

export function runAction(userId: string, a: Action) {
  return asSeeker(userId, async (tx) => {
    if (a.kind === 'teams')
      return {
        reviewer: userId === process.env.AJ_PLATFORM_ADMIN_ID,
        teams: await tx.$queryRaw<Team[]>(sql`${teamQuery} ORDER BY c.created,c.id`),
      }
    if (['contact', 'send', 'createTeam', 'join'].includes(a.kind)) await lock(tx, 'user:' + userId)
    if (a.kind === 'createTeam') {
      const [count] = await tx.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int n FROM aj_team WHERE owner_id=aj_actor()`
      if (count.n >= 5) limited('You can own up to five companies.')
      const [row] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO aj_team(owner_id,name,website,about)
        VALUES(aj_actor(),${a.name},${a.website},${a.about}) RETURNING id`
      await tx.$executeRaw`INSERT INTO aj_member(team_id,owner_id,user_id,name,role) VALUES
        (${row.id}::uuid,aj_actor(),aj_actor(),${a.displayName},'owner')`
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
      const [row] = await tx.$queryRaw<
        { id: string | null }[]
      >`SELECT aj_accept_invite(${digest(a.token)}) AS id`
      if (!row?.id) invalidLink()
      return membership(tx, row.id)
    }
    if (a.kind === 'contact') return contact(tx, a)
    if (
      a.kind === 'inbox' ||
      a.kind === 'thread' ||
      a.kind === 'unread' ||
      a.kind === 'read' ||
      a.kind === 'send' ||
      a.kind === 'block'
    )
      return mailbox(tx, a)
    return manage(tx, a)
  })
}

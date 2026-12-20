import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { actionSchema, runAction } from '../lib/teams'
import { asSeeker, readState, writeChange } from '../lib/store'
import { published, lookup } from '../lib/catalog'
import { NetworkError, type TeamView, type Team, type Thread, type Message } from '../lib/network'

test('requests cannot select a user, route an imported job or override privileges', () => {
  for (const data of [
    { kind: 'teams', userId: 'other' },
    { kind: 'join', token: 'A'.repeat(43), role: 'owner' },
    { kind: 'contact', alias: 'Alex', body: 'Hi', requestId: randomUUID(), jobId: 'figma-17' },
    { kind: 'send', threadId: randomUUID(), body: ' ', requestId: randomUUID() },
    { kind: 'send', threadId: randomUUID(), body: 'a'.repeat(2001), requestId: randomUUID() },
    { kind: 'createTeam', website: 'javascript:alert(1)', displayName: 'A', name: 'AC', about: '' },
  ])
    assert.equal(actionSchema.safeParse(data).success, false)
})
test(
  'real PostgreSQL company lifecycle, private conversations, separate access and retries',
  {
    skip: !process.env.TEST_DATABASE_URL && 'Requires a disposable migrated test database',
  },
  async (t) => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
    assert.ok(['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL!).hostname))
    const [owner, recruiter, other, candidate, stranger, peer] = Array.from(
      { length: 6 },
      () => 'user_' + randomUUID(),
    )
    async function act<T = unknown>(who: string, kind: string, data: object = {}) {
      return (await runAction(who, actionSchema.parse({ kind, ...data }))) as T
    }
    const denied = (p: Promise<unknown>, status = 403) =>
      assert.rejects(p, (e: unknown) => e instanceof NetworkError && e.status === status)
    const info = { name: 'Northstar Workshop', displayName: 'Jo', website: '', about: 'A test company' }
    const team = await act<Team>(owner, 'createTeam', info)
    const teamId = team.id
    const second = await act<Team>(other, 'createTeam', info)
    const view = async (who = owner, id = teamId) => act<TeamView>(who, 'team', { teamId: id })
    const invite = async (name: string) =>
      (await act<{ token: string }>(owner, 'invite', { teamId, name })).token
    let role: string, member: string, previous: string, threadId: string
    await t.test(
      'link preview, cancellation, concurrent redemption and membership binding',
      async () => {
        await denied(view(other))
        const expired = 'x'.repeat(43)
        const { createHash } = await import('node:crypto')
        const staleHash = createHash('sha256').update(expired).digest('hex')
        await asSeeker(
          owner,
          (tx) => tx.$executeRaw`INSERT INTO aj_invite(team_id,owner_id,name,digest,expires)
     VALUES(${teamId}::uuid,aj_actor(),'Expired',${staleHash},now()-interval '1 minute')`,
        )
        await denied(act(recruiter, 'preview', { token: expired }), 410)
        await denied(act(recruiter, 'join', { token: expired }), 410)
        const cancelled = await invite('Alex')
        assert.equal(
          (await act<{ company: string }>(recruiter, 'preview', { token: cancelled })).company,
          info.name,
        )
        await denied(view(recruiter))
        await act(owner, 'cancelInvite', { teamId, inviteId: (await view()).invites[0].id })
        await denied(act(recruiter, 'join', { token: cancelled }), 410)
        const token = await invite('Alex')
        const double = await Promise.allSettled([
          act(recruiter, 'join', { token }),
          act(recruiter, 'join', { token }),
        ])
        assert.equal(double.filter((x) => x.status === 'fulfilled').length, 1)
        await denied(act(stranger, 'join', { token }), 410)
        await act(peer, 'join', { token: await invite('Sam') })
        await denied(act(recruiter, 'invite', { teamId, name: 'No' }))
        member = (await view()).members.find((m) => m.name === 'Alex')!.id
        previous = (await view()).members.find((m) => m.name === 'Sam')!.id
        assert.equal((await view(peer)).members.length, 1)
        assert.equal((await view(recruiter)).invites.length, 0)
        await denied(
          act(owner, 'removeMember', {
            teamId,
            memberId: (await view()).members.find((m) => m.role === 'owner')!.id,
          }),
        )
      },
    )
    const opening = {
      title: 'Bench Technician',
      location: 'Durham',
      mode: 'On-site',
      type: 'Full-time',
      skills: ['Repair'],
      salary: '',
      description: 'Assemble and repair lab equipment.',
      assignee: null,
    }
    await t.test(
      'draft fidelity, assigned roles, no duplicate-name claims or private data in catalog',
      async () => {
        await act(owner, 'saveOpening', { teamId, opening })
        role = (await view()).openings[0].id
        assert.ok(role.startsWith('native-'))
        assert.equal((await view(recruiter)).openings.length, 0)
        assert.equal(await lookup(role), undefined)
        await denied(act(recruiter, 'publish', { teamId, jobId: role }))
        await denied(act(other, 'publish', { teamId: second.id, jobId: role }))
        await denied(
          act(owner, 'assign', {
            teamId,
            jobId: role,
            assignee: (await view(other, second.id)).members[0].id,
          }),
        )
        await act(owner, 'saveOpening', { teamId, opening: { ...opening, id: role, assignee: member } })
        await act(owner, 'publish', { teamId, jobId: role })
        assert.equal((await view(recruiter)).openings.length, 1)
        assert.equal((await view(peer)).openings.length, 0)
        const job = (await published(role))[0]
        assert.ok(Math.abs(Date.parse(job.posted!) - Date.now()) < 10000, 'Publication time must be UTC')
        assert.equal(job.teamId, teamId)
        for (const secret of [member, owner, recruiter, 'Alex', 'assignee'])
          assert.equal(JSON.stringify(job).includes(secret), false)
        await writeChange(candidate, 0, { kind: 'choose', choice: 'save', jobId: role }, job)
        assert.equal((await readState(owner)).decisions.length, 0)
        assert.equal((await act<{ count: number }>(owner, 'unread', { teamId })).count, 0)
      },
    )
    const list = async (who: string, company?: string) =>
      (await act<{ threads: Thread[] }>(who, 'inbox', { teamId: company })).threads
    const history = (who: string, company?: string) =>
      act<{ messages: Message[] }>(who, 'thread', { teamId: company, threadId })
    const send = (who: string, body: string, company?: string) =>
      act(who, 'send', { threadId, body, teamId: company, requestId: randomUUID() })
    await t.test('private initiation, idempotency, scoped reads and read receipts', async () => {
      const start = {
        jobId: role,
        alias: 'River',
        body: 'What are the shift hours?',
        requestId: randomUUID(),
      }
      await denied(act(owner, 'contact', start), 410)
      const pair = await Promise.all([
        act<{ threadId: string }>(candidate, 'contact', start),
        act<{ threadId: string }>(candidate, 'contact', start),
      ])
      assert.equal(pair[0].threadId, pair[1].threadId)
      threadId = pair[0].threadId
      assert.equal((await list(recruiter, teamId))[0].unread, true)
      assert.equal((await list(recruiter)).length, 0)
      assert.equal((await list(peer, teamId)).length, 0)
      assert.equal((await list(other, second.id)).length, 0)
      assert.equal((await list(owner, teamId))[0].alias, 'River')
      await denied(history(stranger))
      await denied(history(other, second.id))
      await denied(history(peer, teamId))
      await denied(history(recruiter))
      await denied(send(stranger, 'Not allowed'))
      await denied(send(candidate, 'Spoof', teamId))
      await denied(send(peer, 'Unassigned', teamId))
      const messages = (await history(recruiter, teamId)).messages
      assert.equal(messages.length, 1)
      assert.equal(JSON.stringify(messages).includes(candidate), false)
      await act(recruiter, 'read', { teamId, threadId, lastMessageId: messages[0].id })
      assert.equal((await list(recruiter, teamId))[0].unread, false)
      assert.equal((await list(owner, teamId))[0].unread, true)
      assert.equal((await history(candidate)).messages[0].lastRead, true)
      const data = { teamId, threadId, body: '8 to 4, Monday to Friday.', requestId: randomUUID() }
      await Promise.all([act(recruiter, 'send', data), act(recruiter, 'send', data)])
      assert.equal((await history(candidate)).messages.length, 2)
      assert.equal((await list(candidate))[0].unread, true)
      await act(candidate, 'block', { threadId, blocked: true })
      await denied(send(recruiter, 'Blocked', teamId), 409)
      await act(candidate, 'block', { threadId, blocked: false })
    })
    await t.test(
      'RLS independently hides messages, drafts, invitation digests and read state',
      async () => {
        for (const person of [stranger, peer, other]) {
          await asSeeker(person, async (tx) => {
            const [row] = await tx.$queryRaw<{ n: number }[]>`SELECT (
         (SELECT count(*) FROM aj_thread WHERE id=${threadId}::uuid)+
         (SELECT count(*) FROM aj_message WHERE thread_id=${threadId}::uuid)+
         (SELECT count(*) FROM aj_receipt WHERE thread_id=${threadId}::uuid)+
         (SELECT count(*) FROM aj_invite WHERE team_id=${teamId}::uuid))::int n`
            assert.equal(row.n, 0)
            assert.equal(
              await tx.$executeRaw`UPDATE aj_thread SET blocked=true WHERE id=${threadId}::uuid`,
              0,
            )
          })
        }
        await assert.rejects(
          asSeeker(
            stranger,
            (tx) => tx.$executeRaw`INSERT INTO aj_message(thread_id,sender,side,body,request_id)
      VALUES(${threadId}::uuid,aj_actor(),'company','spoof',gen_random_uuid())`,
          ),
          /row-level security/,
        )
      },
    )
    await t.test('reassignment and removal revoke access, closure preserves history', async () => {
      await act(owner, 'assign', { teamId, jobId: role, assignee: previous })
      await denied(history(recruiter, teamId))
      assert.equal((await list(recruiter, teamId)).length, 0)
      await send(peer, 'I can help with that.', teamId)
      await act(owner, 'removeMember', { teamId, memberId: previous })
      await denied(history(peer, teamId))
      await denied(send(peer, 'Revoked', teamId))
      assert.equal((await view()).openings[0].assignee, null)
      const before = (await view()).openings[0].publishedAt
      await act(owner, 'close', { teamId, jobId: role })
      assert.equal(await lookup(role), undefined)
      await denied(
        act(stranger, 'contact', { jobId: role, alias: 'Sam', body: 'Hi', requestId: randomUUID() }),
        410,
      )
      await send(candidate, 'Thanks!')
      assert.equal((await history(owner, teamId)).messages.length, 4)
      assert.equal((await list(candidate))[0].title, opening.title)
      await act(owner, 'publish', { teamId, jobId: role })
      assert.deepEqual((await view()).openings[0].publishedAt, before)
      await act(owner, 'close', { teamId, jobId: role })
      assert.equal((await readState(candidate)).decisions.length, 1)
    })
  },
)

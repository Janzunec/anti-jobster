import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { actionSchema, runAction } from '../lib/teams'
import { published } from '../lib/catalog'
import { writeChange } from '../lib/store'
import { defaultFilters } from '../lib/types'
import type { Candidate, Message, Team, TeamView, Thread, VisibilityData } from '../lib/network'

type Sent = { threadId: string }
test(
  'real PostgreSQL opt-in discovery, private introductions and direct applications',
  {
    skip: !process.env.TEST_DATABASE_URL && 'Requires a disposable migrated local PostgreSQL database',
  },
  async (t) => {
    const url = process.env.TEST_DATABASE_URL!
    assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
    const previous = process.env.DATABASE_URL
    process.env.DATABASE_URL = url
    t.after(() => {
      if (previous === undefined) delete process.env.DATABASE_URL
      else process.env.DATABASE_URL = previous
    })

    // Parse synchronously so a malformed fixture cannot pass a denied-access assertion.
    function act<T = unknown>(actor: string, kind: string, data: object = {}): Promise<T> {
      return runAction(actor, actionSchema.parse({ kind, ...data })) as Promise<T>
    }
    const [owner, assigned, peer, outsider, seeker, applicant] = Array.from(
      { length: 6 },
      () => 'user_' + randomUUID(),
    )
    const tag = Array.from(randomBytes(10), (v) => String.fromCharCode(97 + (v % 26))).join('')
    const headline = 'Bench technician ' + tag
    const skills = ['Instrument calibration ' + tag]
    const { id: teamId } = await act<Team>(owner, 'createTeam', {
      name: 'Workshop ' + tag,
      website: '',
      about: 'Fixture company',
      displayName: 'Lee',
    })
    const view = () => act<TeamView>(owner, 'team', { teamId })
    async function addRecruiter(actor: string, name: string) {
      const { token } = await act<{ token: string }>(owner, 'invite', { teamId, name })
      await act(actor, 'join', { token })
      return (await view()).members.find((member) => member.name === name)!.id
    }
    const firstMember = await addRecruiter(assigned, 'Alex')
    const secondMember = await addRecruiter(peer, 'Jo')
    async function draft(suffix: string, assignee: string) {
      const opening = {
        title: headline + ' ' + suffix,
        location: 'Durham',
        mode: 'On-site',
        type: 'Full-time',
        description: 'Repair and calibrate workshop equipment.',
        salary: '',
        skills,
        assignee,
      }
      await act(owner, 'saveOpening', { teamId, opening })
      return (await view()).openings.find((item) => item.title === opening.title)!.id
    }
    const jobId = await draft('North', firstMember)
    const alternate = await draft('West', secondMember)
    const third = await draft('South', firstMember)
    const people = async (actor: string, id = jobId) =>
      (await act<{ candidates: Candidate[] }>(actor, 'candidates', { teamId, jobId: id })).candidates
    const shared = (actor: string) => act<VisibilityData>(actor, 'visibility')
    async function share(actor: string, enabled: boolean) {
      const { version } = await shared(actor)
      return act<VisibilityData>(actor, 'setVisibility', {
        version,
        enabled,
        headline: enabled ? headline : '',
        skills: enabled ? skills : [],
      })
    }
    const preview = await shared(seeker)
    const card = async (actor: string, id = jobId) =>
      (await people(actor, id)).find((c) => c.alias === preview.alias)
    const intro = (candidateId: string, id = jobId) => ({
      teamId,
      jobId: id,
      candidateId,
      body: 'Would you like to discuss this workshop role in Durham?',
      requestId: randomUUID(),
    })
    const history = (actor: string, threadId: string, company?: string) =>
      act<{ thread: Thread; messages: Message[] }>(actor, 'thread', { threadId, teamId: company })
    const inbox = async (actor: string, company?: string) =>
      (await act<{ threads: Thread[] }>(actor, 'inbox', { teamId: company })).threads
    const send = (actor: string, threadId: string, company?: string) =>
      act(actor, 'send', {
        threadId,
        teamId: company,
        requestId: randomUUID(),
        body: 'Could we discuss the shift schedule?',
      })
    const apply = (id = jobId) => ({
      jobId: id,
      alias: 'Robin',
      body: 'I have worked on instrument calibration in a repair workshop.',
      requestId: randomUUID(),
    })

    await assert.rejects(people(owner))
    for (const id of [jobId, alternate, third]) await act(owner, 'publish', { teamId, jobId: id })
    const [posting] = await published(jobId)
    assert.ok(posting)
    let revision = await writeChange(seeker, 0, {
      kind: 'profile',
      profile: { headline: 'Private answer', skills: ['Private skill'] },
    })
    let threadId: string

    await t.test(
      'a save never opts anyone in, and private actions and private fields never affect the public card',
      async () => {
        assert.equal(preview.enabled, false)
        revision = await writeChange(
          seeker,
          revision,
          { kind: 'choose', choice: 'save', jobId },
          posting,
        )
        assert.equal(await card(assigned), undefined)
        assert.deepEqual(await inbox(owner, teamId), [])
        const visible = await share(seeker, true)
        assert.equal(visible.alias, preview.alias)
        const saved = await card(assigned)
        assert.ok(saved && saved.evidence.length)
        assert.deepEqual(Object.keys(saved).sort(), [
          'alias',
          'evidence',
          'headline',
          'id',
          'skills',
          'threadId',
        ])
        assert.equal(saved.headline, headline)
        assert.deepEqual(saved.skills, skills)
        assert.equal(saved.threadId, null)
        for (const secret of [seeker, 'Private answer', 'Private skill'])
          assert.equal(JSON.stringify(saved).includes(secret), false)
        revision = await writeChange(
          seeker,
          revision,
          { kind: 'choose', choice: 'pass', jobId },
          posting,
        )
        assert.deepEqual(await card(assigned), saved)
        revision = await writeChange(seeker, revision, { kind: 'choose', choice: 'clear', jobId })
        assert.deepEqual(await card(assigned), saved)
        const staff = await share(peer, true)
        assert.equal(
          (await people(assigned)).some((c) => c.alias === staff.alias),
          false,
        )
        await share(peer, false)
        await assert.rejects(people(peer))
        await assert.rejects(people(outsider))
        await assert.rejects(act(peer, 'outreach', intro(saved.id)))
        await assert.rejects(act(outsider, 'outreach', intro(saved.id)))
      },
    )

    await t.test(
      'a change in filters or consent invalidates an already rendered introduction',
      async () => {
        const before = (await card(assigned))!
        revision = await writeChange(seeker, revision, {
          kind: 'filters',
          filters: { ...defaultFilters, location: 'Toronto' },
        })
        assert.equal(await card(assigned), undefined)
        await assert.rejects(act(assigned, 'outreach', intro(before.id)))
        await writeChange(seeker, revision, { kind: 'filters', filters: defaultFilters })
        const after = (await card(assigned))!
        await share(seeker, false)
        assert.equal(await card(assigned), undefined)
        await assert.rejects(act(assigned, 'outreach', intro(after.id)))
        assert.deepEqual(await inbox(seeker), [])
        await share(seeker, true)
        assert.notEqual((await card(assigned))!.id, after.id)
        await assert.rejects(act(assigned, 'outreach', intro(after.id)))
        assert.deepEqual(await inbox(seeker), [])
      },
    )

    await t.test(
      'one pending introduction company-wide, idempotent retry and no company follow-up until a reply',
      async () => {
        const request = intro((await card(assigned))!.id)
        const other = intro((await card(peer, alternate))!.id, alternate)
        const [a, b] = await Promise.all([
          act<Sent>(assigned, 'outreach', request),
          act<Sent>(assigned, 'outreach', request),
        ])
        threadId = a.threadId
        assert.equal(b.threadId, threadId)
        assert.equal((await history(seeker, threadId)).messages.length, 1)
        assert.equal((await inbox(seeker)).length, 1)
        await assert.rejects(act(assigned, 'outreach', { ...request, requestId: randomUUID() }))
        await assert.rejects(act(peer, 'outreach', other))
        await assert.rejects(send(owner, threadId, teamId))
        await assert.rejects(send(assigned, threadId, teamId))
        await assert.rejects(history(outsider, threadId))
        await assert.rejects(history(peer, threadId, teamId))
        await share(seeker, false)
        assert.equal(await card(owner), undefined)
        await assert.rejects(send(assigned, threadId, teamId))
        await send(seeker, threadId)
        await send(assigned, threadId, teamId)
        assert.equal((await history(seeker, threadId)).messages.length, 3)
      },
    )

    await t.test(
      'blocking covers the entire company and survives reassignment, then staff removal revokes access',
      async () => {
        await share(seeker, true)
        const saved = intro((await card(assigned, third))!.id, third)
        const question = {
          jobId: alternate,
          alias: 'River',
          body: 'Which shifts are available?',
          requestId: randomUUID(),
        }
        const second = await act<Sent>(seeker, 'contact', question)
        await assert.rejects(act(seeker, 'apply', question), /Message changed/)
        const contacts = await act<{ chats: { jobId: string; appliedAt: null | string }[] }>(
          seeker,
          'myContacts',
        )
        assert.equal(contacts.chats.find((c) => c.jobId === alternate)?.appliedAt, null)
        await act(seeker, 'block', { threadId, blocked: true })
        await assert.rejects(send(owner, threadId, teamId))
        await assert.rejects(send(peer, second.threadId, teamId))
        assert.equal(await card(assigned, third), undefined)
        await assert.rejects(act(assigned, 'outreach', saved))
        await act(owner, 'assign', { teamId, jobId, assignee: secondMember })
        await assert.rejects(history(assigned, threadId, teamId))
        await assert.rejects(people(assigned))
        await assert.rejects(send(peer, threadId, teamId))
        await act(seeker, 'block', { threadId, blocked: false })
        await send(peer, threadId, teamId)
        await send(peer, second.threadId, teamId)
        await act(owner, 'removeMember', { teamId, memberId: secondMember })
        await assert.rejects(people(peer))
        await assert.rejects(history(peer, threadId, teamId))
        await assert.rejects(send(peer, threadId, teamId))
        assert.equal((await history(seeker, threadId)).messages.length, 4)
      },
    )

    await t.test(
      'one native application per person and opening, including concurrent retries',
      async () => {
        const request = apply()
        assert.equal((await shared(applicant)).enabled, false)
        const [a, b] = await Promise.all([
          act<Sent>(applicant, 'apply', request),
          act<Sent>(applicant, 'apply', request),
        ])
        assert.equal(a.threadId, b.threadId)
        await assert.rejects(act(applicant, 'apply', apply()))
        await assert.rejects(act(owner, 'apply', apply()))
        await assert.rejects(history(outsider, a.threadId))
        await assert.rejects(history(peer, a.threadId, teamId))
        const { messages } = await history(owner, a.threadId, teamId)
        assert.equal(messages.length, 1)
        assert.equal(messages[0].application, true)
        assert.equal(messages[0].body, request.body)
        assert.equal((await shared(applicant)).enabled, false)
      },
    )

    await t.test('a closed opening cannot be used for fresh introductions or applications', async () => {
      const pending = intro((await card(assigned, third))!.id, third)
      await act(owner, 'close', { teamId, jobId: third })
      await assert.rejects(people(assigned, third))
      await assert.rejects(act(assigned, 'outreach', pending))
      await assert.rejects(act(applicant, 'apply', apply(third)))
      await share(seeker, false)
      for (const id of [jobId, alternate]) await act(owner, 'close', { teamId, jobId: id })
      assert.equal((await history(owner, threadId, teamId)).messages.length, 4)
    })
  },
)

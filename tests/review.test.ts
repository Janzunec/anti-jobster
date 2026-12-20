import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { review } from '../lib/review'
import { runAction } from '../lib/teams'
import { asSeeker } from '../lib/store'
import type { Team } from '../lib/network'
test(
  'company review requires platform privileges and preserves audit history',
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
    const [owner, reviewer, other] = [randomUUID(), randomUUID(), randomUUID()]
    const team = (await runAction(owner, {
      kind: 'createTeam',
      name: 'Review fixture',
      website: 'https://example.com',
      about: '',
      displayName: 'Fixture',
    })) as Team
    const request = {
      teamId: team.id,
      action: 'request' as const,
      note: 'Example public link to staff page',
      version: '0',
    }
    const find = async (user: string, admin = false) =>
      (await review(user, admin)).rows.find((r) => r.id === team.id)
    assert.equal((await find(owner))?.verified, false)
    await assert.rejects(review(other, false, request))
    await review(owner, false, request)
    assert.equal(await find(other), undefined)
    const decision = {
      ...request,
      action: 'approve' as const,
      version: (await find(reviewer, true))!.version,
    }
    await assert.rejects(review(owner, false, decision))
    await assert.rejects(
      asSeeker(
        owner,
        (tx) => tx.$executeRaw`UPDATE aj_team SET verified=true WHERE id=${team.id}::uuid`,
      ),
    )
    await review(reviewer, true, decision)
    await assert.rejects(review(reviewer, true, decision))
    assert.equal((await find(owner))?.verified, true)
    await review(reviewer, true, {
      ...decision,
      version: (await find(owner))!.version,
      action: 'revoke',
    })
    assert.equal((await find(owner))?.verified, false)
    await review(owner, false, { ...request, version: (await find(owner))!.version })
    await review(reviewer, true, {
      ...decision,
      version: (await find(owner))!.version,
      action: 'reject',
    })
    await review(owner, false, { ...request, version: (await find(owner))!.version })
    await review(reviewer, true, { ...decision, version: (await find(owner))!.version })
    await runAction(owner, {
      kind: 'updateTeam',
      teamId: team.id,
      name: 'Renamed company',
      website: '',
      about: '',
    })
    const result = await find(owner)
    assert.equal(result?.verified, false)
    assert.equal(result?.events.length, 8)
  },
)

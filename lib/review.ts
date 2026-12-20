import { z } from 'zod'
import { authorize, authorizedTeams, defaultPolicy } from './org-bridge'
import { asSeeker } from './store'
import { NetworkError } from './network'
export const reviewSchema = z.strictObject({
  teamId: z.uuid(),
  version: z.string().regex(/^[0-9]{1,20}$/),
  action: z.enum(['request', 'approve', 'reject', 'revoke']),
  note: z.string().trim().min(12).max(1800),
})
export type ReviewRow = {
  id: string
  name: string
  website: string
  owned: boolean
  verified: boolean
  version: string
  action: string
  events: { action: string; note: string; date: string }[]
}
export function review(userId: string, admin: boolean, action?: z.infer<typeof reviewSchema>) {
  return asSeeker(userId, async (tx) => {
    if (admin) await tx.$queryRaw`SELECT set_config('app.reviewer',aj_actor(),true)`
    if (action) {
      const { teamId, version, action: kind, note } = action
      if (!admin && kind !== 'request') throw new NetworkError(403, 'Platform review required.')
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended(${'team:' + teamId},0))`
      if (kind === 'request') await authorize(tx, userId, teamId, defaultPolicy)
      const [c] = await tx.$queryRaw<
        { owned: boolean; website: string; verified: boolean; version: string; action: string }[]
      >`
       SELECT c.owner_id=aj_actor() AS owned,c.website,c.verified,coalesce(e.id::text,'0') AS version, e.action
       FROM aj_team c LEFT JOIN LATERAL (SELECT id,action FROM aj_review_event WHERE team_id=c.id ORDER BY id DESC LIMIT 1) e ON true
       WHERE c.id=${teamId}::uuid AND (aj_review_admin() OR owner_id=aj_actor()) FOR UPDATE OF c`
      if (!c || (kind === 'request' && !c.owned)) throw new NetworkError(403, 'Company access required.')
      if (c.version !== version)
        throw new NetworkError(409, 'This request changed. Reload to review it.')
      if (kind === 'request' && (!c.website || c.verified || c.action === 'request'))
        throw new NetworkError(409, 'Save a company website in Hiring before requesting a review.')
      if (
        (kind === 'revoke' && !c.verified) ||
        (kind === 'reject' && c.action !== 'request') ||
        (kind === 'approve' && (c.verified || (!c.owned && c.action !== 'request')))
      )
        throw new NetworkError(409, 'Review a current request before deciding.')
      await tx.$executeRaw`INSERT INTO aj_review_event(team_id,brand_version,actor,action,company,website,note)
      SELECT id,brand_version,aj_actor(),${kind},name,website,${note} FROM aj_team WHERE id=${teamId}::uuid`
      if (kind !== 'request')
        await tx.$executeRaw`UPDATE aj_team SET verified=${kind === 'approve'} WHERE id=${teamId}::uuid`
    }
    const rows = await tx.$queryRaw<
      ReviewRow[]
    >`SELECT c.id,c.name,c.website,c.owner_id=aj_actor() AS owned,c.verified,
     coalesce(last.id::text,'0') AS version,coalesce(last.action,'') AS action,
     coalesce((SELECT jsonb_agg(jsonb_build_object('action',e.action,'note',e.note,'date',e.created) ORDER BY e.id DESC)
       FROM aj_review_event e WHERE e.team_id=c.id),'[]'::jsonb) events
     FROM aj_team c LEFT JOIN LATERAL (SELECT id,action FROM aj_review_event WHERE team_id=c.id ORDER BY id DESC LIMIT 1) last ON true
     WHERE c.owner_id=aj_actor() OR (aj_review_admin() AND last.id IS NOT NULL)
     ORDER BY (last.action='request') DESC NULLS LAST,c.created DESC`
    if (!admin) {
      const live = await authorizedTeams(
        tx,
        userId,
        rows.map((r) => ({ ...r, role: 'owner' as const, about: '' })),
        defaultPolicy,
      )
      return { admin, rows: rows.filter((r) => live.some((t) => t.id === r.id)) }
    }
    return { admin, rows }
  })
}

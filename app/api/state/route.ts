import { databaseUrl } from '../../../lib/database.mjs'
import { seekerSession } from '../../../lib/session'
import { Conflict, NotAvailable, readState, writeChange } from '../../../lib/store'
import { mutation } from '../../../lib/changes'
import { findPublicJob } from '../../../lib/feeds'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
  })
}
async function handle(request?: Request) {
  const session = await seekerSession()
  if (!session) return reply({ error: 'Sign in to sync your account.' }, 401)
  const { userId, gold } = session
  if (!databaseUrl())
    return reply({ error: 'Shared storage isn’t configured.', unconfigured: true }, 503)
  try {
    if (!request) return reply({ userId, gold, state: await readState(userId) })
    if (request.headers.get('x-seeker') !== userId) return reply({ error: 'Session changed' }, 403)
    const origin = request.headers.get('origin')
    const protocol = process.env.VERCEL ? 'https:' : new URL(request.url).protocol
    if (origin && origin !== protocol + '//' + request.headers.get('host'))
      return reply({ error: 'Invalid origin' }, 403)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return reply({ error: 'Expected JSON' }, 415)
    if (Number(request.headers.get('content-length')) > 16384) return reply({ error: 'Too large' }, 413)
    const text = await request.text()
    const result = mutation.safeParse(text.length <= 16384 ? JSON.parse(text) : null)
    if (!result.success) return reply({ error: 'Invalid update' }, 400)
    const { change, revision, requestId } = result.data
    const needsJob =
      (change.kind === 'choose' && change.choice !== 'clear') ||
      (change.kind === 'track' && change.stage !== 'clear')
    const job = needsJob ? await findPublicJob(change.jobId, change.kind === 'choose') : undefined
    const snapshot = job && (({ description, ...brief }) => brief)(job)
    return reply({ revision: await writeChange(userId, revision, change, snapshot, requestId) })
  } catch (e) {
    if (e instanceof SyntaxError) return reply({ error: 'Invalid JSON' }, 400)
    if (e instanceof Conflict)
      return reply({ error: 'Account changed. Reloading your latest changes.' }, 409)
    if (e instanceof NotAvailable) return reply({ error: 'This job is no longer available.' }, 410)
    return reply({ error: 'Could not sync your account.' }, 503)
  }
}
export async function GET() {
  return handle()
}
export async function PATCH(request: Request) {
  return handle(request)
}

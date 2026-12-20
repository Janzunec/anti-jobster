import { seekerSession } from '../../../lib/session'
import { actionSchema, runAction } from '../../../lib/teams'
import { NetworkError } from '../../../lib/network'
import { databaseUrl } from '../../../lib/database.mjs'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
  })
}
export async function POST(request: Request) {
  const session = await seekerSession()
  if (!session) return reply({ error: 'Sign in to continue.' }, 401)
  const { userId } = session
  if (!databaseUrl()) return reply({ error: 'Shared storage isn’t configured.' }, 503)
  const protocol = process.env.VERCEL ? 'https:' : new URL(request.url).protocol
  if (
    request.headers.get('x-seeker') !== userId ||
    request.headers.get('origin') !== protocol + '//' + request.headers.get('host')
  )
    return reply({ error: 'Session changed. Refresh and try again.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
    return reply({ error: 'Expected JSON.' }, 415)
  if (Number(request.headers.get('content-length')) > 32768) return reply({ error: 'Too large.' }, 413)
  try {
    const text = await request.text()
    const parsed = actionSchema.safeParse(text.length <= 32768 ? JSON.parse(text) : null)
    if (!parsed.success) return reply({ error: 'Check the information you entered.' }, 400)
    return reply(await runAction(userId, parsed.data))
  } catch (e) {
    if (e instanceof SyntaxError) return reply({ error: 'Invalid JSON.' }, 400)
    if (e instanceof NetworkError) return reply({ error: e.message }, e.status)
    return reply({ error: 'Couldn’t reach this workspace. Try again.' }, 503)
  }
}

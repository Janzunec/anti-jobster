import { databaseUrl } from '../../../lib/database.mjs'
import { seekerSession } from '../../../lib/session'
import { loadSetup, saveSetup, setupMutation } from '../../../lib/setup'
import { Conflict } from '../../../lib/store'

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
  if (!session) return reply({ error: 'Sign in to set up your account.' }, 401)
  const { userId } = session
  if (!databaseUrl())
    return reply({ error: 'Shared storage isn’t configured.', unconfigured: true }, 503)
  try {
    if (!request) return reply({ userId, setup: await loadSetup(userId) })
    if (request.headers.get('x-seeker') !== userId) return reply({ error: 'Session changed' }, 403)
    const origin = request.headers.get('origin')
    const protocol = process.env.VERCEL ? 'https:' : new URL(request.url).protocol
    if (origin && origin !== protocol + '//' + request.headers.get('host'))
      return reply({ error: 'Invalid origin' }, 403)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return reply({ error: 'Expected JSON' }, 415)
    if (Number(request.headers.get('content-length')) > 16384) return reply({ error: 'Too large' }, 413)
    const text = await request.text()
    if (text.length > 16384) return reply({ error: 'Too large' }, 413)
    const change = setupMutation.safeParse(JSON.parse(text))
    if (!change.success) return reply({ error: 'Check your answers and try again.' }, 400)
    return reply({ userId, setup: await saveSetup(userId, change.data) })
  } catch (e) {
    if (e instanceof SyntaxError) return reply({ error: 'Invalid JSON' }, 400)
    if (e instanceof Conflict)
      return reply({ error: 'Your profile changed. Reload for the latest version.' }, 409)
    return reply({ error: 'Couldn’t save your setup.' }, 503)
  }
}
export async function GET() {
  return handle()
}
export async function POST(request: Request) {
  return handle(request)
}

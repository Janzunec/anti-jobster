import { clerkClient } from '@clerk/nextjs/server'
import { seekerSession } from '../../../lib/session'
import { review, reviewSchema } from '../../../lib/review'
import { NetworkError } from '../../../lib/network'
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
  })
}
async function handle(request?: Request) {
  const session = await seekerSession()
  if (!session) return reply({ error: 'Please sign in first.' }, 401)
  const { userId } = session
  try {
    let admin = false
    if (userId === process.env.AJ_PLATFORM_ADMIN_ID) {
      const current = await (await clerkClient()).users.getUser(userId)
      admin =
        current.id === userId &&
        current.primaryEmailAddress?.verification?.status === 'verified' &&
        !current.banned &&
        !current.locked
    }
    if (!request) return reply(await review(userId, admin))
    if (
      request.headers.get('x-seeker') !== userId ||
      request.headers.get('origin') !==
        (process.env.VERCEL ? 'https:' : new URL(request.url).protocol) +
          '//' +
          request.headers.get('host')
    )
      return reply({ error: 'Session changed.' }, 403)
    if (
      request.headers.get('content-type') !== 'application/json' ||
      Number(request.headers.get('content-length')) > 12288
    )
      return reply({ error: 'Invalid submission.' }, 400)
    const raw = await request.text()
    const data = reviewSchema.safeParse(raw.length < 12288 ? JSON.parse(raw) : null)
    if (!data.success)
      return reply({ error: 'Provide a short explanation of 12–1,800 characters.' }, 400)
    return reply(await review(userId, admin, data.data))
  } catch (e) {
    if (e instanceof NetworkError) return reply({ error: e.message }, e.status)
    return reply({ error: 'Review unavailable. Please try again.' }, 503)
  }
}
export async function GET() {
  return handle()
}
export async function POST(request: Request) {
  return handle(request)
}

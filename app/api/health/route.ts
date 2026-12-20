import { clerkConfigured } from '../../../lib/session'
import { asSeeker } from '../../../lib/store'
import { databaseUrl } from '../../../lib/database.mjs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Only coarse readiness. No data lookups, writes, exception details, or session access.
export async function GET() {
  let storage = 'disabled'
  try {
    if (databaseUrl()) {
      await asSeeker('readiness', async () => true)
      storage = 'ready'
    }
  } catch {
    storage = 'unavailable'
  }
  return Response.json(
    {
      auth: clerkConfigured
        ? process.env.VERCEL_ENV === 'production'
          ? 'production'
          : 'configured'
        : 'disabled',
      storage,
    },
    {
      status: storage === 'unavailable' ? 503 : 200,
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' },
    },
  )
}

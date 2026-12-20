import { BoardUnavailable } from '../../../lib/feeds'
import { catalog, lookup } from '../../../lib/catalog'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('id')
  if (id) {
    const job = await lookup(id, true).catch((e) => {
      if (e instanceof BoardUnavailable) return null
      throw e
    })
    if (job === null) return Response.json({ error: 'Source unavailable' }, { status: 503 })
    return job
      ? Response.json(job)
      : Response.json({ error: 'This job is no longer in the feed.' }, { status: 404 })
  }
  const { jobs, sources } = await catalog()
  return Response.json({ sources, jobs: jobs.map(({ description, ...job }) => job) })
}

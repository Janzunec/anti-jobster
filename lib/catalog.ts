import { Prisma } from '../generated/prisma/client'
import { databaseUrl } from './database.mjs'
import { getFeeds, findPublicJob, BoardUnavailable } from './feeds'
import { asSeeker } from './store'
import type { Job, Source } from './types'
type Posting = Job & { description: string }
const label = 'Anti-Jobster'
export async function published(id?: string): Promise<Posting[]> {
  if (!databaseUrl()) return []
  return asSeeker('public-feed', async (tx) => {
    // Explicit allowlist. Neither contact aliases nor assignment or account IDs
    // belong in this public response, even for an authenticated request.
    const rows = await tx.$queryRaw<
      (Pick<Job, 'id' | 'title' | 'mode' | 'salary' | 'type' | 'company' | 'location' | 'skills'> & {
        teamId: string
        verified:boolean
        about: string
        website: string
        description: string
        published: Date
      })[]
    >(Prisma.sql`SELECT j.id,j.team_id AS "teamId",j.title,j.mode,j.salary,j.type,j.location,j.skills,
     j.published,j.description,c.verified,c.name AS company,c.about,c.website FROM aj_opening j
     JOIN aj_team c ON c.id=j.team_id WHERE j.status='published'
     ${id ? Prisma.sql`AND j.id=${id}` : Prisma.empty} ORDER BY j.published DESC,j.id`)
    return rows.map(({ published, description, about, website, ...j }) => ({
      ...j,
      posted: published.toISOString(),
      summary: description.replace(/\s+/g, ' ').slice(0, 320),
      source: label,
      department: '',
      url: 'https://anti-jobster.vercel.app/#opening=' + j.id,
      description: [
        description,
        about && 'About the company\n' + about,
        website && 'Company website\n' + website,
      ]
        .filter(Boolean)
        .join('\n\n'),
    }))
  })
}

export async function lookup(id: string, required = false) {
  if (!id.startsWith('native-')) return findPublicJob(id, required)
  if (!/^native-[0-9a-f-]{36}$/.test(id)) return undefined
  try {
    return (await published(id))[0]
  } catch {
    throw new BoardUnavailable()
  }
}

export async function catalog() {
  const [{ jobs, sources }, direct] = await Promise.all([getFeeds(), published().catch(() => null)])
  const combined = [...jobs]
  if (direct) combined.splice(3, 0, ...direct)
  const local: Source = {
    company: 'Company postings',
    source: label,
    count: direct?.length || 0,
    status: direct ? 'live' : 'offline',
    time: direct ? Date.now() : null,
  }
  return { jobs: combined, sources: direct?.length === 0 ? sources : [...sources, local] }
}

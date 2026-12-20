import { decode } from 'he'
import type { Job, Source } from './types'
import { z } from 'zod'
const rawJob = z.object({
  id: z.union([z.number(), z.string()]),
  title: z.string().trim().min(1),
  content: z.string().nullish(),
  descriptionPlain: z.string().nullish(),
  application_deadline: z.string().nullish(),
  first_published: z.string().nullish(),
  publishedAt: z.string().nullish(),
  isListed: z.boolean().optional(),
  applyUrl: z.string().optional(),
  absolute_url: z.string().optional(),
  location: z.union([z.string(), z.object({ name: z.string() })]).nullish(),
  secondaryLocations: z.array(z.object({ location: z.string().nullish() })).nullish(),
  departments: z.array(z.object({ name: z.string() })).nullish(),
  department: z.string().nullish(),
  workplaceType: z.string().nullish(),
  employmentType: z.string().nullish(),
  shouldDisplayCompensationOnJobPostings: z.boolean().optional(),
  compensation: z.object({ scrapeableCompensationSalarySummary: z.string().nullish() }).nullish(),
})
type Raw = z.infer<typeof rawJob>
type FullJob = Job & { description: string }
type Board = { key: string; company: string; source: string; url: string }
type Group = { time: number | null; jobs: FullJob[]; failed?: boolean; stale?: boolean }
type Catalog = { jobs: FullJob[]; sources: Source[]; expires: number }

export const boards = [
  'Figma',
  'Linear',
  'Redwood Materials',
  'Airbnb',
  'Notion',
  'Sweetgreen',
  'Vercel',
  'Ramp',
  'Duolingo',
  'PostHog',
  'The Farmer’s Dog',
].map((company) => {
  const key = company.toLowerCase().replace(/[^a-z]/g, '')
  const ashby = ['linear', 'notion', 'ramp', 'posthog'].includes(key)
  return {
    key,
    company,
    source: ashby ? 'Ashby' : 'Greenhouse',
    url: ashby
      ? 'https://api.ashbyhq.com/posting-api/job-board/' + key + '?includeCompensation=true'
      : 'https://boards-api.greenhouse.io/v1/boards/' + key + '/jobs?content=true',
  }
})
const dictionary = [
  'Customer service',
  'Food safety',
  'Inventory management',
  'Warehouse',
  'Manufacturing',
  'Forklift',
  'Scheduling',
  'Quality control',
  'Troubleshooting',
  'Figma',
  'Prototyping',
  'Design systems',
  'User research',
  'Interaction design',
  'Visual design',
  'UX',
  'UI',
  'Design thinking',
  'Usability testing',
  'Data analysis',
  'Product strategy',
  'Product design',
  'JavaScript',
  'TypeScript',
  'React',
  'Node.js',
  'GraphQL',
  'HTML',
  'CSS',
  'Next.js',
  'Python',
  'Go',
  'Ruby',
  'Rust',
  'Java',
  'SQL',
  'PostgreSQL',
  'Kotlin',
  'Swift',
  'Android',
  'iOS',
  'AWS',
  'GCP',
  'Kubernetes',
  'Docker',
  'Machine learning',
  'Deep learning',
  'Analytics',
  'A/B testing',
  'Excel',
  'Tableau',
  'Salesforce',
  'HubSpot',
  'CRM',
  'B2B',
  'SaaS',
  'Prospecting',
  'Negotiation',
  'Account management',
  'Project management',
  'Copywriting',
  'SEO',
  'Paid social',
  'Content marketing',
  'Brand strategy',
  'Financial modeling',
  'Accounting',
  'Leadership',
  'Communication',
]
function extractSkills(text: string) {
  return dictionary
    .filter((skill) => {
      if (skill === 'Go')
        return /\b(Golang|Go (?:programming|developer|engineer)|Go[,/]|(?:Python|Java|Rust|Ruby),? (?:or )?Go\b)/.test(
          text,
        )
      if (skill === 'Excel') return /\bExcel\b/.test(text)
      if (skill === 'Warehouse') return /\bwarehouse\b/i.test(text.replace(/data warehouse/gi, ''))
      const pattern = new RegExp('\\b' + skill.replaceAll('.', '\\.') + '\\b', 'i')
      return pattern.test(text)
    })
    .slice(0, 14)
}
function fromHTML(html?: string | null) {
  return decode(
    decode(html || '')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<\/?(?:div|p|br|h[1-6]|ul|ol|tr)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
}
function summarize(lines: string[], title: string) {
  const roleHeader = lines.findIndex(
    (l) => l.toLowerCase() === title.toLowerCase() || /^position summary/i.test(l),
  )
  if (roleHeader > 0) lines = lines.slice(roleHeader + 1)
  const start = lines.findIndex((l) =>
    /^(?:about the (?:role|job|position)|the difference you will make|your impact|what you.ll do|the role|the opportunity|about you)\b/i.test(
      l,
    ),
  )
  const candidates = lines
    .slice(Math.max(start, 0))
    .filter((l) => l.length > 58 && !l.includes('https://'))
  const best =
    (start === -1 &&
      candidates
        .slice(0, 9)
        .find((l) =>
          /^(?:we.re (looking|seeking|hiring)|we are (looking|seeking|hiring)|you.ll |as (?:a|our)|in this role|this role|join our)/i.test(
            l,
          ),
        )) ||
    candidates[0] ||
    lines[0] ||
    'See the employer listing for more information.'
  const clean = best.replace(/^(•|-) /, '')
  const sentences = clean.match(/^.{40,165}?[.!?](?= |$)/)
  if (sentences) return sentences[0]
  return clean.length <= 165 ? clean : clean.slice(0, 160).replace(/\s+\S*$/, '') + '…'
}
function salary(j: Raw, text: string) {
  const tier = j.compensation?.scrapeableCompensationSalarySummary
  if (tier && j.shouldDisplayCompensationOnJobPostings !== false) return tier.replace(' - ', ' – ')
  const pair = text.match(
    /(\$[0-9]{2,3},[0-9]{3})\s*(?:to|[–—-])\s*(\$[0-9]{2,3},[0-9]{3})(?:\s*(USD|CAD|AUD))?/i,
  )
  if (!pair) return ''
  const short = (n: string) => n.replace(/,000$/, 'k')
  return short(pair[1]) + ' – ' + short(pair[2]) + (pair[3] && pair[3] !== 'USD' ? ' ' + pair[3] : '')
}
function arrangement(j: Raw, location: string, text: string) {
  if (j.workplaceType) return j.workplaceType.replace(/onsite/i, 'On-site')
  if (
    /\bremote(ly)?\b/i.test(location) ||
    /or remotely in|is (?:a )?(?:fully )?(?:US[- ])?remote (role|position)|\bremote eligible\b/i.test(
      text,
    )
  )
    return 'Remote'
  if (
    /\bhybrid\b/i.test(location) ||
    /hybrid (?:role|work|model|schedule|position|approach)/i.test(text)
  )
    return 'Hybrid'
  if (
    /\bon[- ]?site\b/i.test(location) ||
    /on[- ]?site (?:hands.on )?(role|position)|in.office (?:position|role)/i.test(
      text.replace(/, hands-on/gi, ''),
    )
  )
    return 'On-site'
  return ''
}
function employment(j: Raw, text: string) {
  if (j.employmentType)
    return (
      (
        {
          FullTime: 'Full-time',
          PartTime: 'Part-time',
          Intern: 'Internship',
          Contract: 'Contract',
          Temporary: 'Temporary',
        } as Record<string, string>
      )[j.employmentType] || j.employmentType
    )
  if (/\bintern(ship)?\b/i.test(j.title)) return 'Internship'
  if (/\b(contract(or)?|fixed.term|temporary)\b/i.test(j.title)) return 'Contract'
  if (/part[- ]time/i.test(j.title)) return 'Part-time'
  return /full[- ]time (?:role|position|job)/i.test(text) ? 'Full-time' : ''
}

export function normalize(j: Raw, b: Board): FullJob | null {
  if (j.isListed === false || !j.title || !j.id || Date.parse(j.application_deadline || '') < Date.now())
    return null
  const url = new URL(j.applyUrl || j.absolute_url || '')
  if (
    url.protocol !== 'https:' ||
    ![
      'boards.greenhouse.io',
      'job-boards.greenhouse.io',
      'jobs.ashbyhq.com',
      'careers.airbnb.com',
      'careers.duolingo.com',
      'careers.sweetgreen.com',
    ].includes(url.hostname)
  )
    return null
  const lines = (j.descriptionPlain || fromHTML(j.content))
    .split(/\n+/)
    .map((l) =>
      l
        .replace(/\s+/g, ' ')
        .replace(/ ([,.])/g, '$1')
        .trim(),
    )
    .filter(Boolean)
  const description = lines.join('\n\n')
  const location =
    [
      ...new Set(
        [
          typeof j.location === 'string' ? j.location : j.location?.name,
          ...(j.secondaryLocations || []).map((x) => x.location),
        ].filter(Boolean),
      ),
    ].join(' • ') || 'Location not listed'
  const title = j.title.trim()
  const posted = j.first_published || j.publishedAt || null
  return {
    id: b.key + '-' + j.id,
    company: b.company,
    source: b.source,
    title,
    posted,
    location,
    url: url.href,
    description,
    summary: summarize(lines, title),
    shifts: lines
      .filter((l) => l.length < 160 && /^(?:• )?(?:[A-Z0-9] |Day |Night )?Shift:.*\d/i.test(l))
      .slice(0, 4),
    mode: arrangement(j, location, description),
    type: employment(j, description),
    department: j.departments?.[0]?.name || j.department || '',
    salary: salary(j, description),
    skills: extractSkills(b.key === 'figma' ? description.replace(/\bFigma\b/gi, '') : description),
  }
}

export function parseFeed(data: { jobs: unknown[] }, board: Board) {
  if (!Array.isArray(data.jobs)) throw Error('Invalid board response')
  const roles = new Map<string, FullJob>()
  for (const raw of data.jobs) {
    try {
      const job = normalize(rawJob.parse(raw), board)
      if (job) roles.set(job.id, job)
    } catch {
      /* A malformed listing shouldn't drop an entire employer. */
    }
  }
  if (data.jobs.length && !roles.size) throw Error('No valid roles')
  return Array.from(roles.values())
}
const TTL = 30 * 60 * 1000
const retry = 60 * 1000
// Only public feed data lives in this per-instance cache. Never cache visitor state.
const memory = new Map<string, Group>()
export async function fetchBoard(board: Board, fetcher: typeof fetch = fetch): Promise<Group> {
  const previous = memory.get(board.key)
  if (previous?.time && Date.now() - previous.time < TTL) return previous
  try {
    const response = await fetcher(board.url, { cache: 'no-store', signal: AbortSignal.timeout(9000) })
    if (!response.ok) throw Error('Feed unavailable')
    const data = { time: Date.now(), jobs: parseFeed(await response.json(), board) }
    memory.set(board.key, data)
    return data
  } catch {
    return previous?.time && Date.now() - previous.time < 7 * 86400000
      ? { ...previous, stale: true }
      : { time: null, jobs: [], failed: true }
  }
}

// Rotate employers so that the largest team doesn't dominate the first screen.
// Lead with recent, well-described roles from different disciplines.
export function mix(groups: Group[]) {
  const interests = [
    /^product designer/i,
    /engineer/i,
    /material flow specialist|operator|production associate/i,
    /marketing/i,
    /sales/i,
    /team member/i,
    /support/i,
    /finance/i,
    /design/i,
    /engineer/i,
    /accounts payable/i,
  ]
  const queues = groups.map(({ jobs }, i) => {
    function score(j: Job) {
      return (
        (interests[i]?.test(j.title) ? 60 : 0) +
        (j.salary ? 12 : 0) +
        (j.mode ? 4 : 0) +
        (j.type ? 4 : 0) -
        Math.min(140, Math.max(0, (Date.now() - (Date.parse(j.posted || '') || 0)) / 86400000))
      )
    }
    return [...jobs].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))
  })
  const jobs = []
  for (let i = 0; i < Math.max(...queues.map((q) => q.length)); i++) {
    for (const queue of queues) if (queue[i]) jobs.push(queue[i])
  }
  return jobs
}
let cached: Catalog | undefined, inflight: Promise<Catalog> | undefined
export async function getFeeds(): Promise<Catalog> {
  if (cached && Date.now() < cached.expires) return cached
  if (inflight) return inflight
  inflight = Promise.all(boards.map((b) => fetchBoard(b)))
    .then((groups) => {
      const sources: Source[] = groups.map(({ time, jobs, stale, failed }, i) => ({
        company: boards[i].company,
        source: boards[i].source,
        count: jobs.length,
        time,
        status: failed ? 'offline' : stale ? 'cached' : 'live',
      }))
      const jobs = mix(groups)
      const expires = Math.min(
        ...groups.map((g) => (g.failed || g.stale ? Date.now() + retry : (g.time || 0) + TTL)),
      )
      cached = { jobs, sources, expires }
      return cached
    })
    .finally(() => {
      inflight = undefined
    })
  return inflight
}

// An API function may be cold on Vercel even when the catalog function is warm.
// A cold decision or detail lookup needs just one employer, never the entire feed.
export class BoardUnavailable extends Error {}
export async function findPublicJob(id: string, requireBoard = false) {
  const board = boards.find((b) => id.startsWith(b.key + '-'))
  if (!board) return undefined
  const result = await fetchBoard(board)
  if (result.failed && requireBoard) throw new BoardUnavailable()
  return result.jobs.find((j) => j.id === id)
}

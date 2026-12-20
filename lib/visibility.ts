import type { Prisma } from '../generated/prisma/client'
import { preferencesSchema } from '../app/onboarding/data'
import { filterSchema, profileSchema } from './changes'
import { NetworkError, validField, type VisibilityData } from './network'
import { matchesFilters } from './rank'
import { defaultFilters, type Job } from './types'

type Card = Pick<VisibilityData, 'headline' | 'skills'> & { filters: unknown; prefs: unknown }
const choices = preferencesSchema.pick({ modes: true, types: true, locations: true }).partial().strip()

// Match only the advertised role and listed skills. Prose, employer identity,
// private answers and behavior never establish a shared role or skill.
function terms(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/\.net\b/g, ' dotnet')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
    .replace(/\bgo to market\b/g, 'gtm')
    .replace(/\bgolang\b/g, 'go')
    .replace(/\b(front|back) end\b/g, '$1end')
    .replace(/\bfull stack\b/g, 'fullstack')
    .replace(/\b(node|next|vue|express) js\b/g, '$1js')
    .replace(/\breact ?js\b/g, 'react')
    .replace(/\bjs\b/g, 'javascript')
    .replace(/\bts\b/g, 'typescript')
    .replace(/\buser experience\b/g, 'ux')
    .replace(/\buser interface\b/g, 'ui')
    .replace(/\bmachine learning\b/g, 'ml')
    .replace(/\bcustomer service\b/g, 'customer support')
}
function role(value: string) {
  return value
    .replace(/\bsr\b/g, 'senior')
    .replace(/\bjr\b/g, 'junior')
    .replace(/\bsite reliability engineer\b/g, 'sre')
    .replace(/\b(?:developer|programmer)\b/g, 'engineer')
    .replace(/\b(frontend|backend|fullstack) software engineer\b/g, '$1 engineer')
    .replace(/\bui engineer\b/g, 'frontend engineer')
    .replace(
      /\b(?:retail (?:sales )?(?:assistant|associate)|store associate|shop assistant)\b/g,
      'retail associate',
    )
    .replace(/\bwarehouse (?:associate|operative|worker)\b/g, 'warehouse worker')
    .replace(/\bcustomer support (?:agent|representative|specialist|advisor)\b/g, 'customer support')
    .replace(/\bregistered nurse\b/g, 'rn')
    .replace(/\s+/g, ' ')
    .trim()
}

const generic =
  /^(?:assistant|associate|coordinator|engineer|executive|lead|manager|officer|operator|professional|representative|specialist|support|team|worker|software|data|job|work|remote|full time|part time|senior|junior|staff|principal|entry level|mid level)$/
const contains = (text: string, phrase: string) => (' ' + text + ' ').includes(' ' + phrase + ' ')

export function eligibleCard(job: Job, card: Card): string[] {
  // A malformed restriction cannot silently broaden who sees this card.
  if (!card.filters || typeof card.filters !== 'object' || Array.isArray(card.filters)) return []
  const filters = filterSchema.safeParse({ ...defaultFilters, ...card.filters })
  const prefs = choices.safeParse(card.prefs)
  if (!filters.success || !prefs.success || !matchesFilters(job, filters.data)) return []
  const { modes = [], types = [], locations = [] } = prefs.data
  if (
    !(locations.length ? locations : ['']).some((location) =>
      matchesFilters(job, { ...defaultFilters, modes, types, location }),
    )
  )
    return []

  const title = terms(job.title)
  const headline = terms(card.headline)
  const target = role(headline)
  const evidence: string[] = []
  if (target && !generic.test(target) && (contains(title, headline) || contains(role(title), target)))
    evidence.push('Target role · ' + card.headline)
  const listed = new Set(job.skills.map(terms))
  const shared = new Map<string, string>()
  for (const skill of card.skills) {
    const term = terms(skill)
    if (!term || generic.test(term) || shared.has(term)) continue
    // A standalone skill field can name a single-letter language. An
    // incidental initial in a title cannot. Avoid ordinary uses of “go”.
    const inTitle =
      term.length > 1 &&
      contains(title, term) &&
      (term !== 'go' || /\b(?:engineer|developer|programmer|software|backend)\b/.test(title))
    if (listed.has(term) || inTitle) shared.set(term, skill)
    if (shared.size === 3) break
  }
  if (shared.size)
    evidence.push(
      (shared.size === 1 ? 'Shared skill · ' : 'Shared skills · ') + [...shared.values()].join(', '),
    )
  return evidence
}

type Update = Omit<VisibilityData, 'alias'>
export async function visibility(
  tx: Prisma.TransactionClient,
  update?: Update,
): Promise<VisibilityData> {
  const enabled = update?.enabled === true
  const profile = profileSchema.safeParse(
    enabled ? { headline: update.headline, skills: update.skills } : { headline: '', skills: [] },
  )
  if (
    !profile.success ||
    (enabled && (!validField(profile.data.headline) || !profile.data.skills.every(validField)))
  ) {
    throw new NetworkError(400, 'Use a target role and skills without links or contact details.')
  }
  if (enabled) {
    // Setup and preference writers take this lock before their triggers update aj_card.
    await tx.$queryRaw`SELECT "userId" FROM "Seeker" WHERE "userId"=aj_actor() FOR SHARE`
  }
  await tx.$executeRaw`INSERT INTO aj_card(user_id) VALUES(aj_actor()) ON CONFLICT (user_id) DO NOTHING`
  if (!update) {
    const [card] = await tx.$queryRaw<VisibilityData[]>`
      SELECT enabled,alias,headline,skills,version FROM aj_card WHERE user_id=aj_actor()`
    if (!card) throw new NetworkError(403, 'Card unavailable.')
    return card
  }
  // Start at the authenticated actor, even if they have not created their
  // seeker profile. Only the three volunteered setup constraints are copied.
  const [card] = await tx.$queryRaw<VisibilityData[]>`
    UPDATE aj_card AS c SET
      enabled=${enabled}, headline=${profile.data.headline}, skills=${profile.data.skills}::text[],
      version=c.version+1, nonce=gen_random_uuid(),
      filters=CASE WHEN ${enabled} THEN COALESCE(s.preferences,'{}'::jsonb) ELSE '{}'::jsonb END,
      prefs=CASE WHEN ${enabled} THEN jsonb_build_object(
        'modes',COALESCE(p.preferences->'modes','[]'::jsonb),
        'types',COALESCE(p.preferences->'types','[]'::jsonb),
        'locations',COALESCE(p.preferences->'locations','[]'::jsonb)
      ) ELSE '{}'::jsonb END
    FROM (SELECT aj_actor() AS id) AS actor
    LEFT JOIN "Seeker" s ON s."userId"=actor.id
    LEFT JOIN "SeekerSetup" p ON p."userId"=actor.id
    WHERE c.user_id=actor.id AND c.version=${update.version}
    RETURNING c.enabled,c.alias,c.headline,c.skills,c.version`
  if (!card) throw new NetworkError(409, 'Your shared card changed. Refresh and try again.')
  return card
}

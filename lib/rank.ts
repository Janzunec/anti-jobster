import type { Filters, Job, State } from './types'
import type { SetupData } from './setup'

type Ranked = { job: Job; reasons: string[] }
type Candidate = Ranked & { score: number; field: string; related: boolean }

// Keep C++, C# and whole words distinct. Do the same normalization on both
// sides of a search, without matching "Java" to "JavaScript" or "US" to "Austin".
function words(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
    .replace(/\b(front|back) end\b/g, '$1end')
    .replace(/\bfull stack\b/g, 'fullstack')
    .replace(/\b(node|next|react|vue) js\b/g, '$1js')
    .replace(/\breactjs\b/g, 'react')
    .replace(/\bgo to market\b/g, 'gtm')
    .replace(/\bgolang\b/g, 'go')
}

function place(text: string) {
  return words(text)
    .replace(/\b(?:united states(?: of america)?|u s(?: a)?|usa)\b/g, 'us')
    .replace(/\b(?:united kingdom|u k)\b/g, 'uk')
    .replace(/\beuropean union\b/g, 'eu')
    .replace(/\b(?:new york city|nyc)\b/g, 'new york')
}
const inEU =
  /\b(eu|europe|austria|belgium|bulgaria|croatia|cyprus|czechia|czech republic|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden)\b/
function contains(text: string, term: string) {
  return text.includes(' ' + term + ' ')
}

const levels: Record<string, string> = {
  intern: 'intern',
  internship: 'intern',
  jr: 'junior',
  junior: 'junior',
  graduate: 'junior',
  entrylevel: 'junior',
  mid: 'mid',
  intermediate: 'mid',
  sr: 'senior',
  senior: 'senior',
  staff: 'staff',
  principal: 'principal',
  lead: 'lead',
  director: 'director',
  head: 'director',
}
const roleTerms: Record<string, string> = {
  developer: 'engineer',
  engineering: 'engineer',
  programmer: 'engineer',
  designer: 'design',
  researcher: 'research',
  analysis: 'analyst',
  marketer: 'marketing',
  js: 'javascript',
  ts: 'typescript',
  sre: 'reliability',
}
const broad = new Set([
  'engineer',
  'manager',
  'specialist',
  'associate',
  'consultant',
  'coordinator',
  'software',
  'executive',
  'assistant',
  'worker',
  'representative',
  'technician',
])
const ignored = new Set([
  'a',
  'the',
  'and',
  'for',
  'of',
  'in',
  'on',
  'to',
  'at',
  'with',
  'i',
  'ii',
  'iii',
  'iv',
  'level',
  'remote',
  'hybrid',
  'fulltime',
  'time',
  'full',
])

// Adjacent disciplines only provide a small positive signal. A relationship
// isn't evidence that the person meets an unstated requirement.
const disciplines: [string, RegExp, string[]][] = [
  [
    'UX research',
    /\b((user|ux|design|customer) research(er)?|usability testing)\b/,
    ['Product design', 'Product management', 'Analytics'],
  ],
  [
    'Frontend',
    /\b(frontend|react|javascript|typescript|vuejs|angular|css|html|nextjs|web developer|ui engineer)\b/,
    ['Product design', 'Full stack', 'Mobile'],
  ],
  [
    'Product design',
    /\b(ux|ui|interaction design(er)?|user experience|product design(er)?|visual design(er)?|design systems|figma|prototyping)\b/,
    ['UX research', 'Frontend', 'Product management'],
  ],
  ['Full stack', /\bfullstack\b/, ['Frontend', 'Backend']],
  [
    'Backend',
    /\b(backend|go|java|nodejs|ruby|api|rust|server (side|engineer|software)|distributed systems)\b/,
    ['Infrastructure', 'Full stack', 'Data engineering'],
  ],
  ['Mobile', /\b(ios|android|mobile|swift|kotlin)\b/, ['Frontend']],
  [
    'Infrastructure',
    /\b(sre|devops|infrastructure|platform engineer|reliability|kubernetes|aws|cloud)\b/,
    ['Backend', 'Data engineering'],
  ],
  [
    'Data engineering',
    /\b(data engineer(ing)?|etl|data platform|data pipeline|data warehous(e|ing)|spark|dbt)\b/,
    ['Analytics', 'Backend', 'Data science'],
  ],
  [
    'Data science',
    /\b(ml|machine learning|ai|data scien(ce|tist)|deep learning)\b/,
    ['Data engineering', 'Analytics'],
  ],
  [
    'Analytics',
    /\b(analytics|business intelligence|bi|data analy(st|sis)|sql|tableau|power bi|data visualization)\b/,
    ['Data engineering', 'Data science', 'Finance'],
  ],
  [
    'Product management',
    /\b(product (manager|management|owner|strategy)|product led)\b/,
    ['Product design', 'UX research', 'Project management'],
  ],
  [
    'Project management',
    /\b((project|program) (manager|management)|scrum)\b/,
    ['Product management', 'Customer success'],
  ],
  [
    'Sales',
    /\b(sales|account executive|business development|prospecting|crm|gtm)\b/,
    ['Customer success', 'Marketing'],
  ],
  [
    'Customer success',
    /\b(customer (success|service|support)|account management|support specialist)\b/,
    ['Sales', 'Project management'],
  ],
  [
    'Marketing',
    /\b(marketing|marketer|advertising|copywriting|seo|brand|paid media|content strategy)\b/,
    ['Sales', 'Product management'],
  ],
  [
    'Finance',
    /\b(financial|finance|accountant|accounting|fp a|accounts payable|audit)\b/,
    ['Analytics'],
  ],
  [
    'Warehousing',
    /\b(warehouse|fulfil(l)?ment|order pick(er|ing)|packing|material (control|flow|handler|handling)|stockroom|forklift|distribution)\b/,
    ['Production', 'Logistics', 'Retail'],
  ],
  [
    'Production',
    /\b(production (worker|operator|associate)|assembly|manufacturing|machinist|operator|quality control)\b/,
    ['Warehousing', 'Maintenance'],
  ],
  [
    'Logistics',
    /\b(dispatch(er)?|logistics|supply chain|delivery|driver|transportation)\b/,
    ['Warehousing', 'Production'],
  ],
  ['Maintenance', /\b(maintenance|repair|field service|mechanic|electrician)\b/, ['Production']],
  [
    'Food service',
    /\b(food (service|safety|prep)|kitchen|cook|chef|server|barista|cafe|restaurant|catering|dishwasher|bartender)\b/,
    ['Hospitality', 'Retail'],
  ],
  [
    'Hospitality',
    /\b(hospitality|hotel|guest service|front desk|housekeeping)\b/,
    ['Food service', 'Customer success'],
  ],
  [
    'Retail',
    /\b(retail|cashier|store associate|shop assistant|merchandiser)\b/,
    ['Customer success', 'Food service', 'Warehousing'],
  ],
]
function discipline(text: string) {
  return disciplines.find(([, pattern]) => pattern.test(text))
}

function role(title: string) {
  const tokens = title
    .replace(/\buser experience\b/g, 'ux')
    .replace(/\buser interface\b/g, 'ui')
    .replace(/\b(entry level|early career)\b/g, 'entrylevel')
    .replace(/\bfp a\b/g, 'financial planning analyst')
    .replace(/\bdata warehouse\b/g, 'data warehousing')
    .replace(/\bui (?=engineer|developer|programmer)/g, 'frontend ')
    .replace(/\bmachine learning\b/g, 'ml')
    .replace(/\bbusiness intelligence\b/g, 'bi')
    .split(' ')
  const level = tokens.find((t) => Object.hasOwn(levels, t))
  const terms = new Set<string>()
  for (const token of tokens) {
    if (token && !ignored.has(token) && !Object.hasOwn(levels, token)) {
      terms.add(Object.hasOwn(roleTerms, token) ? roleTerms[token] : token)
    }
  }
  return { terms, level: level ? levels[level] : '', field: discipline(title)?.[0] || '' }
}

// Strip tracking, never the requisition ID in a query string.
function linkKey(url: string) {
  const [base, query] = url.split('#')[0].split('?')
  let path = base.replace(/\/+$/, '').replace('://job-boards.greenhouse.io/', '://boards.greenhouse.io/')
  if (path.startsWith('https://jobs.ashbyhq.com/')) path = path.replace(/\/application$/, '')
  if (!query) return path
  const params = query
    .split('&')
    .filter(
      (pair) =>
        !/^(?:utm_\w+|source|ref|gh_src|referrer)=/i.test(pair) &&
        !(pair.startsWith('gh_jid=') && path.endsWith('/' + pair.slice(7))),
    )
  return params.length ? path + '?' + params.sort().join('&') : path
}

function describe(job: Job) {
  const location = place(job.location)
  const title = words(job.title)
  const skillTerms = job.skills.map(words).filter(Boolean)
  const core = ' ' + [title, ...skillTerms].join(' | ') + ' '
  // Ordinary prose ("we go further") is not a programming language.
  const body = ' ' + words(job.summary.replace(/\bgo\b(?![- ]to[- ]market)/gi, '')) + ' '
  const department = words(job.department)
  const company = words(job.company)
  const native = job.id.startsWith('native-')
  const search = core + body + ' ' + company + ' | ' + department + ' '
  const roleInfo = role(title)
  const team = discipline(department)?.[0]
  const features: string[] = []
  for (const term of roleInfo.terms) if (!broad.has(term)) features.push('title:' + term)
  if (!features.length && roleInfo.terms.size) features.push('role:' + [...roleInfo.terms].join(' '))
  if (roleInfo.field) features.push('field:' + roleInfo.field)
  for (const skill of new Set(skillTerms)) features.push('skill:' + skill)
  return {
    job,
    ...roleInfo,
    core,
    body,
    search,
    location,
    features,
    team,
    key: native ? job.id : [company, title, location].join('|'),
    url: native ? '' : linkKey(job.url),
    mode: words(job.mode),
    type: words(job.type),
  }
}
type Item = ReturnType<typeof describe>

// Only immutable PUBLIC feed objects are indexed. Decisions, account data,
// snapshots from prior feeds and scores live for one ranking operation.
const index = new WeakMap<Job, Item>()
function indexed(job: Job) {
  let item = index.get(job)
  if (!item) {
    item = describe(job)
    index.set(job, item)
  }
  return item
}

function predicate(filters: Filters) {
  const query = words(filters.query).split(' ').filter(Boolean)
  const excluded = filters.exclude.split(',').map(words).filter(Boolean)
  const location = place(filters.location)
  const modes = filters.modes.map(words)
  const types = filters.types.map(words)
  return (item: Item) => {
    if (filters.hasSalary && !/\d/.test(item.job.salary)) return false
    if (modes.length && !modes.includes(item.mode)) return false
    if (types.length && !types.includes(item.type)) return false
    if (location) {
      const area = item.location
      if (!area || area === 'location not listed') return false
      if (
        location === 'eu'
          ? !inEU.test(area)
          : location.length <= 3
            ? !contains(' ' + area + ' ', location)
            : !area.includes(location)
      )
        return false
    }
    for (const token of query) if (!contains(item.search, token)) return false
    if (excluded.length) {
      const all = item.search + ' ' + item.location + ' | ' + item.mode + ' | ' + item.type + ' '
      for (const phrase of excluded) if (contains(all, phrase)) return false
    }
    return true
  }
}

export function matchesFilters(job: Job, filters: Filters) {
  return predicate(filters)(indexed(job))
}

function history(state: State, byId: Map<string, Job>) {
  const ids = new Set<string>(),
    urls = new Set<string>(),
    keys = new Set<string>()
  const weights = new Map<string, number>()
  const signals = new Map<string, string>()
  function add(id: string, snapshot: Job | null, weight: number, label: string) {
    if (ids.has(id)) return
    ids.add(id)
    const current = byId.get(id)
    const item = current ? indexed(current) : snapshot ? describe(snapshot) : null
    if (!item || keys.has(item.key) || (item.url && urls.has(item.url))) return
    keys.add(item.key)
    if (item.url) urls.add(item.url)
    if (!state.filters.learn || !weight) return
    for (const feature of item.features) {
      weights.set(feature, (weights.get(feature) || 0) + weight)
      if (weight > 0 && !signals.has(feature)) signals.set(feature, label)
    }
  }
  // An application already expresses a stronger signal than a save. Only
  // count it once. Undo removes the event; no persistent model needs repair.
  state.applications.forEach((a, i) =>
    add(a.jobId, a.snapshot, i < 50 ? 1.6 * 0.96 ** i : 0, 'applications'),
  )
  state.decisions.forEach((d, i) =>
    add(d.jobId, d.snapshot, i < 100 ? (d.choice === 'save' ? 1 : -0.19) * 0.97 ** i : 0, 'saved jobs'),
  )
  return { ids, urls, keys, weights, signals }
}

// Availability only gets credit for a listed schedule. A missing shift is
// neutral, as are unknown pay, seniority, employment type and work mode.
const shiftPatterns = {
  Daytime:
    /\b(?:day|morning|first|1st) shifts?\b|\b(?:[5-9]|10|11)(?::\d\d)?\s*am\s*(?:[-–—]|to)\s*(?:12|[1-6])(?::\d\d)?\s*pm\b/i,
  Evenings:
    /\b(?:evening|swing|second|2nd) shifts?\b|\b[1-6](?::\d\d)?\s*pm\s*(?:[-–—]|to)\s*(?:[7-9]|10|11)(?::\d\d)?\s*pm\b/i,
  Nights: /\b(?:night|overnight|third|3rd) shifts?\b|\d\s*pm\s*(?:[-–—]|to)\s*\d{1,2}(?::\d\d)?\s*am\b/i,
  Weekends: /\b(?:weekends?|saturdays?|sundays?)\b/i,
}

function preferences(setup: SetupData) {
  const areas = setup.locations.map(place).filter(Boolean)
  const alternatives = setup.roles.map((label) => ({ label, ...role(words(label)) }))
  const background = [setup.currentTitle, setup.education].map((value) => {
    const text = words(value)
    return { text, field: discipline(text)?.[0] }
  })
  const modes = new Set(setup.modes.map(words))
  const types = new Set(setup.types.map(words))
  const levels = {
    '': [],
    'Getting started': ['intern', 'junior'],
    'Some experience': ['junior', 'mid'],
    Experienced: ['mid', 'senior', 'staff', 'principal'],
    'Team leadership': ['lead', 'director'],
  }
  const targetLevels: string[] = levels[setup.experience]
  // Employment status is never a signal. Only the chosen role, skills,
  // relevant experience and positive preferences can promote a listing.
  return (item: Item, reasons: string[]) => {
    const { job } = item
    let score = 0
    const boost = (points: number, reason: string) => {
      score += points
      if (reasons.length < 3 && !reasons.includes(reason)) reasons.push(reason)
    }
    let related = false
    for (const alt of alternatives) {
      if (alt.terms.size && [...alt.terms].every((term) => item.terms.has(term))) {
        boost(37, 'Also on your list: ' + alt.label)
        related = false
        break
      }
      if (alt.field && alt.field === item.field) related = true
    }
    if (related) boost(9, 'Related field: ' + item.field)
    if (
      areas.some((area) =>
        area === 'eu' ? inEU.test(item.location) : contains(' ' + item.location + ' ', area),
      )
    )
      boost(13, 'Preferred location')
    if (modes.has(item.mode)) boost(9, job.mode)
    if (types.has(item.type)) boost(6, job.type)
    if (
      targetLevels.includes(item.level) ||
      (setup.experience === 'Getting started' && item.type === 'internship')
    )
      boost(7, 'Matches your experience preference')
    if (
      background.some(
        ({ text, field }) => text && (contains(item.core, text) || (field && field === item.field)),
      )
    )
      boost(5, 'Related to your background')
    if (setup.preferPay && /\d/.test(job.salary)) boost(4, 'Pay listed')
    if (setup.availability.length) {
      const schedule = [job.title, ...(job.shifts || [])]
        .join(' • ')
        .replace(
          /\b(?:no|excluding|without) (?:weekends?|nights?|evenings?|sundays?|saturdays?)\b/gi,
          '',
        )
      const match = setup.availability.find((time) => shiftPatterns[time].test(schedule))
      if (match) boost(7, 'Listed hours: ' + match.toLowerCase())
    }
    return score
  }
}

function personalization(state: State, past: ReturnType<typeof history>, setup?: SetupData | null) {
  const boost = setup?.completed ? preferences(setup) : null
  const headline = words(state.profile.headline)
  const target = role(headline)
  const family = discipline(headline)
  const interests = new Map(state.profile.skills.map((label) => [words(label), label]))
  const skills = [...interests].filter(([term]) => term).map(([term, label]) => ({ term, label }))
  const relatedSkills = new Set<string>()
  for (const { term } of skills) {
    const field = discipline(term)?.[0]
    if (field) relatedSkills.add(field)
  }
  const weights = [...target.terms].map((t) => ({ t, w: broad.has(t) ? 0.28 : 1 }))
  const total = weights.reduce((sum, { w }) => sum + w, 0)
  return (item: Item) => {
    const reasons: string[] = []
    const { job, field } = item
    let score = 0
    let related = false
    let hit = 0,
      context = 0
    for (const { t, w } of weights) {
      if (item.terms.has(t)) hit += w
      else if (!broad.has(t) && (contains(item.core, t) || contains(item.body, t))) context += w
    }
    // A passing mention in the summary counts less than the role itself.
    if (context) score += (9 * context) / total
    if (hit > 0) {
      // Generic tokens (e.g. "manager") alone shouldn't outrank a closely
      // related role that shares a topic and several concrete skills.
      score += (43 * hit) / total
      if (hit === total) {
        score += 8
        reasons.push('Matches your role keywords')
      }
    }
    if (family) {
      if (field === family[0]) {
        score += 14
        if (!reasons.length) reasons.push(field + ' role')
      } else if (item.team === family[0]) {
        score += 10
        reasons.push('Team: ' + job.department)
      } else if (family[2].includes(field)) {
        score += 7
        related = true
        reasons.push('Related field: ' + field)
      }
    }
    const shared: string[] = []
    let skillValue = 0
    for (const { term, label } of skills) {
      const direct = contains(item.core, term)
      if (direct || contains(item.body, term)) {
        shared.push(label)
        skillValue += direct ? 1 : 0.75
      }
    }
    if (skillValue) {
      score += 32 * (1 - 0.45 ** skillValue) + (10 * skillValue) / skills.length
      reasons.push('Your skills: ' + shared.slice(0, 3).join(', '))
      if (field && field !== target.field) related = true
    } else if (relatedSkills.has(field)) {
      score += 6
      if (!reasons.length) reasons.push('Related field: ' + field)
      related = true
    }
    // A known seniority conflict is meaningful; a missing level is neutral.
    if (target.level && item.level && score > 0) {
      if (target.level === item.level) {
        score += 17
        reasons.push('Matches your target level')
      } else if (
        ['junior', 'intern'].includes(target.level) &&
        ['senior', 'staff', 'principal', 'lead', 'director'].includes(item.level)
      ) {
        score *= 0.65
      }
    }

    if (past.weights.size) {
      let affinity = 0
      let evidence = ''
      for (const feature of item.features) {
        const weight = past.weights.get(feature)
        if (!weight) continue
        const contribution = feature.startsWith('skill:') ? 0.55 : feature.startsWith('field:') ? 0.7 : 1
        affinity += Math.tanh(weight) * contribution
        if (!evidence && weight > 0.15)
          evidence =
            'Like your ' + past.signals.get(feature) + ': ' + feature.slice(feature.indexOf(':') + 1)
      }
      score += (affinity > 0 ? 20 : 6) * Math.tanh(affinity / 2)
      if (affinity > 0.15 && evidence) reasons.push(evidence)
    }
    if (boost) score += boost(item, reasons)
    if (state.filters.modes.length && !reasons.includes(job.mode)) reasons.push(job.mode)
    if (state.filters.types.length && !reasons.includes(job.type)) reasons.push(job.type)
    if (state.filters.location.trim()) reasons.push('Location: ' + state.filters.location.trim())
    return { job, reasons: reasons.slice(0, 3), score, field, related }
  }
}

// Reorder only a bounded window. Favor another employer on near ties, with
// a small exploration slot for relevant transferable/adjacent skills.
function diversify(items: Candidate[]) {
  for (let i = 1; i < Math.min(30, items.length); i++) {
    const explore = i % 6 === 5
    let best = i,
      value = -Infinity
    for (let j = i; j < Math.min(i + 36, items.length); j++) {
      const next = items[j]
      if (items[i].score > 0 && next.score < items[i].score * 0.6) break
      let adjusted = next.score
      if (next.job.company === items[i - 1].job.company) adjusted -= 10
      else if (i > 1 && next.job.company === items[i - 2].job.company) adjusted -= 4
      if (next.job.title === items[i - 1].job.title) adjusted -= 14
      if (explore && next.related && next.field !== items[i - 1].field) adjusted += 12
      if (adjusted > value) {
        best = j
        value = adjusted
      }
    }
    if (best !== i) items.splice(i, 0, ...items.splice(best, 1))
  }
}

export function rankJobs(jobs: Job[], state: State, setup?: SetupData | null): Ranked[] {
  const byId = new Map<string, Job>()
  for (const job of jobs) byId.set(job.id, job)
  const past = history(state, byId)
  const allowed = predicate(state.filters)
  const score = personalization(state, past, setup)
  const candidates: Candidate[] = []
  for (const job of jobs) {
    if (past.ids.has(job.id)) continue
    const item = indexed(job)
    if (!allowed(item) || past.keys.has(item.key) || (item.url && past.urls.has(item.url))) continue
    past.ids.add(job.id)
    past.keys.add(item.key)
    if (item.url) past.urls.add(item.url)
    candidates.push(score(item))
  }
  // Stable sorting preserves the original public feed order for tied scores.
  candidates.sort((a, b) => b.score - a.score)
  diversify(candidates)
  return candidates.map(({ job, reasons }) => ({ job, reasons }))
}

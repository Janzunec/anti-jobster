import { emptyState, type Job, type Profile } from '../lib/types'

// Hand-written examples. These do not enter the application or its feeds.
// All candidates are deliberately eligible, so comparisons isolate the order.
export function role(
  id: string,
  title: string,
  department: string,
  skills: string[],
  summary: string,
  overrides: Partial<Job> = {},
): Job {
  return {
    id,
    title,
    department,
    summary,
    skills,
    url: 'https://example.test/jobs/' + id,
    source: 'Test fixture',
    company: 'Company ' + id,
    salary: '',
    mode: '',
    type: '',
    posted: null,
    location: 'Toronto, Canada',
    ...overrides,
  }
}

export const catalog = [
  role(
    'pm',
    'Product Manager, Billing',
    'Product',
    ['Product strategy', 'Analytics'],
    'Own billing experiments with the product design and frontend teams.',
  ),
  role(
    'ml',
    'ML Engineer',
    'Engineering',
    ['Python', 'Machine learning'],
    'Build and deploy the ranking models that power discovery.',
  ),
  role(
    'growth',
    'Acquisition Marketer',
    'Marketing',
    ['Paid social', 'Analytics', 'A/B testing'],
    'Scale paid campaigns and test creative on social channels.',
  ),
  role(
    'brand',
    'Brand Designer',
    'Brand',
    ['Visual design', 'Figma'],
    'Create a unified visual identity across print and web.',
  ),
  role(
    'csm',
    'Enterprise Customer Success Manager',
    'Accounts',
    ['CRM', 'SaaS', 'Salesforce'],
    'Lead onboarding, adoption and renewals for enterprise accounts.',
  ),
  role(
    'platform',
    'Cloud Platform Engineer',
    'Engineering',
    ['Kubernetes', 'AWS', 'Python'],
    'Operate secure infrastructure for large deployments.',
  ),
  role(
    'acct',
    'Senior Accountant',
    'Finance',
    ['Accounting', 'Excel'],
    'Reconcile ledgers, implement controls and close the books.',
  ),
  role(
    'ios',
    'iOS Developer',
    'Engineering',
    ['Swift', 'iOS'],
    'Work alongside web developers to release native mobile features.',
  ),
  role(
    'bi',
    'Business Intelligence Specialist',
    'Analytics',
    ['SQL', 'Tableau'],
    'Make dashboards accessible to operations and finance.',
  ),
  role(
    'research',
    'UX Researcher',
    'Design',
    ['User research', 'Interviews'],
    'Run usability studies and interview customers to shape the product.',
  ),
  role(
    'sdr',
    'Sales Development Representative',
    'Sales',
    ['CRM', 'Prospecting'],
    'Source leads and build outbound campaigns.',
  ),
  role(
    'api',
    'Backend Engineer',
    'Engineering',
    ['Python', 'PostgreSQL', 'AWS'],
    'Develop APIs for the core data platform.',
  ),
  role(
    'content',
    'Editorial Lead',
    'Marketing',
    ['SEO', 'Copywriting'],
    'Plan a calendar of long-form editorial content.',
  ),
  role(
    'ops',
    'Customer Operations Analyst',
    'Operations',
    ['Excel', 'Salesforce', 'SQL'],
    'Analyze onboarding data and automate workflows for the support team.',
  ),
  role(
    'ui',
    'UI Engineer',
    'Engineering',
    ['React', 'CSS', 'TypeScript'],
    'Build accessible components and bring our design system to life.',
  ),
  role(
    'fpa',
    'FP&A Associate',
    'Finance',
    ['Financial modeling', 'Excel'],
    'Forecast demand and help internal teams plan their budgets.',
  ),
  role(
    'pd',
    'Product Designer',
    'Design',
    ['Figma', 'Prototyping', 'User research'],
    'Take the checkout experience from initial interviews to high-fidelity prototypes.',
  ),
  role(
    'devrel',
    'Developer Advocate',
    'Marketing',
    ['JavaScript', 'Python', 'Communication'],
    'Present demos and build developer communities.',
  ),
  role(
    'support',
    'Support Specialist',
    'Support',
    ['Communication', 'SaaS'],
    'Help customers get unstuck and create self-service guides.',
  ),
  role(
    'sre',
    'Site Reliability Engineer',
    'Infrastructure',
    ['Kubernetes', 'AWS'],
    'Maintain deployment tooling and own incident response.',
  ),
  role(
    'analytics',
    'Product Data Analyst',
    'Data',
    ['SQL', 'Python', 'Tableau'],
    'Investigate funnels and build reporting dashboards for product teams.',
  ),
  role(
    'copy',
    'Conversion Copywriter',
    'Marketing',
    ['Copywriting', 'A/B testing'],
    'Write and test landing pages for paid search campaigns.',
  ),
  role(
    'onboard',
    'Implementation Consultant',
    'Customer Success',
    ['SaaS', 'Project management'],
    'Guide customers through onboarding, integrations and training.',
  ),
  role(
    'ux',
    'Interaction Designer',
    'Design',
    ['Prototyping', 'Figma', 'Interaction design'],
    'Prototype mobile flows and validate them with users.',
  ),
  role(
    'etl',
    'Data Engineer',
    'Data',
    ['SQL', 'Python', 'AWS'],
    'Operate cloud data pipelines and maintain the warehouse.',
  ),
  role(
    'paid',
    'Performance Marketing Specialist',
    'Marketing',
    ['Analytics', 'Paid social'],
    'Optimize paid search and social campaigns across multiple markets.',
  ),
  role(
    'web',
    'Front-end Developer',
    'Engineering',
    ['CSS', 'JavaScript', 'React'],
    'Ship interfaces for our web application in partnership with UX.',
  ),
  role(
    'account',
    'Account Manager',
    'Sales',
    ['Salesforce', 'Negotiation', 'SaaS'],
    'Handle renewals and commercial expansion for existing accounts.',
  ),
  role(
    'full',
    'Full Stack Software Engineer',
    'Engineering',
    ['TypeScript', 'React', 'Node.js', 'PostgreSQL'],
    'Own APIs and client-side interfaces on the payments team.',
  ),
  role(
    'qa',
    'Software Test Analyst',
    'Engineering',
    ['Python', 'JavaScript'],
    'Build browser automation and regression test suites.',
  ),
  role(
    'fin',
    'Financial Analyst',
    'Finance',
    [],
    'Use financial modeling and Excel for annual forecasts and budget planning.',
  ),
  role(
    'product',
    'Design Engineer',
    'Product',
    ['Figma', 'React', 'Prototyping'],
    'Translate product concepts into interactive web prototypes.',
  ),
  role(
    'retention',
    'Lifecycle Marketing Manager',
    'Marketing',
    ['Analytics', 'A/B testing', 'CRM'],
    'Experiment with onboarding journeys and measure retention.',
  ),
  role(
    'sec',
    'Cloud Security Engineer',
    'Security',
    ['AWS', 'Kubernetes'],
    'Harden containers and review identity and access policies.',
  ),
  role(
    'svc',
    'Software Engineer, Services',
    'Engineering',
    [],
    'Build Python APIs backed by PostgreSQL and run them on AWS.',
  ),
  role(
    'sales',
    'Sales Engineer',
    'Sales',
    ['SaaS', 'Communication', 'SQL'],
    'Work on presales demos with technical decision makers.',
  ),
  role(
    'picker',
    'Warehouse Associate',
    'Distribution',
    ['Order picking', 'Packing'],
    'Pick and pack customer orders for outbound shipments.',
  ),
  role(
    'fork',
    'Material Handler',
    'Operations',
    [],
    'Move pallets with a forklift, receive goods and track warehouse inventory.',
  ),
  role(
    'stock',
    'Stockroom Assistant',
    'Retail',
    ['Inventory', 'Receiving'],
    'Check deliveries and replenish shelves.',
  ),
  role(
    'assemble',
    'Production Associate',
    'Manufacturing',
    ['Packing', 'Quality control'],
    'Inspect finished goods and pack products on the assembly line.',
  ),
  role(
    'planner',
    'Supply Chain Planner',
    'Logistics',
    ['Excel', 'Forecasting'],
    'Model warehouse demand and advise managers on inventory targets.',
  ),
  role(
    'cook',
    'Prep Cook',
    'Kitchen',
    ['Knife skills', 'Food safety'],
    'Prepare produce for the lunch service.',
  ),
  role(
    'crew',
    'Restaurant Team Member',
    'Food service',
    [],
    'Prepare meals, serve guests and follow food safety procedures.',
  ),
  role(
    'counter',
    'Cafe Assistant',
    'Hospitality',
    ['Customer service', 'Food prep'],
    'Prepare sandwiches and drinks for customers during morning service.',
  ),
  role(
    'line',
    'Line Cook',
    'Kitchen',
    ['Food prep', 'Food safety'],
    'Cook and plate dishes during busy dinner shifts.',
  ),
  role(
    'till',
    'Cashier',
    'Retail',
    ['Customer service'],
    'Welcome customers and handle payments at check-out.',
  ),
  role(
    'mgr',
    'Executive Chef',
    'Kitchen',
    ['Management', 'Food safety'],
    'Manage headcount, design menus and control kitchen budgets.',
  ),
  role(
    'dispatcher',
    'Dispatch Coordinator',
    'Logistics',
    ['Communication', 'Scheduling'],
    'Route deliveries and coordinate with warehouse staff.',
  ),
]

// Relevance judgments by role ID, decided independently of ranker scores.
// 3 = direct fit, 2 = related role with transferable skills, 1 = stretch, 0 = other.
// A label represents editorial judgment, not a forecast of hiring outcomes.
type Scenario = { profile: Profile; grades: Record<string, number> }
export function scenario(
  headline: string,
  skills: string[],
  direct: string[],
  related: string[],
  stretch: string[],
): Scenario {
  const grades: Record<string, number> = {}
  for (const [i, list] of [stretch, related, direct].entries()) {
    for (const id of list) grades[id] = i + 1
  }
  return { profile: { headline, skills }, grades }
}
export const scenarios = [
  scenario(
    'Frontend Engineer',
    ['React', 'CSS', 'TypeScript'],
    ['web', 'ui'],
    ['full', 'product'],
    ['devrel', 'qa'],
  ),
  scenario(
    'UX Designer',
    ['User research', 'Prototyping', 'Figma'],
    ['ux', 'pd'],
    ['product', 'research'],
    ['brand', 'pm'],
  ),
  scenario(
    'Data Analyst',
    ['Tableau', 'SQL', 'Python'],
    ['analytics', 'bi'],
    ['ops', 'etl'],
    ['fin', 'ml', 'pm'],
  ),
  scenario(
    'Customer Success',
    ['Salesforce', 'SaaS', 'Onboarding'],
    ['csm', 'onboard'],
    ['support', 'account'],
    ['ops', 'sales', 'sdr'],
  ),
  scenario(
    'Backend Developer',
    ['Python', 'PostgreSQL', 'AWS'],
    ['api', 'svc'],
    ['etl', 'full', 'platform'],
    ['ml', 'sre', 'qa'],
  ),
  scenario(
    'Growth Marketer',
    ['Paid social', 'Analytics', 'A/B testing'],
    ['growth', 'paid'],
    ['retention', 'copy'],
    ['content', 'analytics'],
  ),
  scenario(
    'Financial Planning Analyst',
    ['Financial modeling', 'Excel'],
    ['fpa', 'fin'],
    ['acct'],
    ['ops', 'bi'],
  ),
  scenario(
    'DevOps Engineer',
    ['Kubernetes', 'AWS', 'Python'],
    ['platform', 'sre'],
    ['sec', 'etl'],
    ['api', 'svc'],
  ),
  scenario(
    'Warehouse Worker',
    ['Forklift', 'Inventory', 'Packing'],
    ['picker', 'fork'],
    ['stock', 'assemble'],
    ['dispatcher', 'planner'],
  ),
  scenario(
    'Kitchen Assistant',
    ['Food safety', 'Food prep', 'Customer service'],
    ['cook', 'crew'],
    ['counter', 'line'],
    ['till'],
  ),
]

type Order = (jobs: Job[], profile: Profile) => Job[]
export const lexical: Order = (jobs, profile) => {
  const tokens = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  const terms = new Set(tokens([profile.headline, ...profile.skills].join(' ')))
  const score = (j: Job) => {
    const content = new Set(tokens([j.title, j.department, j.summary, ...j.skills].join(' ')))
    return [...terms].filter((word) => content.has(word)).length
  }
  const scored = jobs.map((job) => ({ job, relevance: score(job) }))
  return scored.sort((a, b) => b.relevance - a.relevance).map((row) => row.job)
}

// Shuffle in a reproducible way to reduce the effect of presentation order on ties.
function shuffle(seed: number, candidates: Job[]) {
  const jobs = candidates.slice()
  for (let i = jobs.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = Math.floor((seed * (i + 1)) / 2 ** 32)
    const swap = jobs[i]
    jobs[i] = jobs[j]
    jobs[j] = swap
  }
  return jobs
}

// nDCG rewards direct fits most, especially near the top. Precision counts
// direct and related fits, excluding stretch roles. Shuffles are repeated
// presentations of the same examples, not independent samples.
export function evaluate(order: Order, profiles = scenarios, candidates = catalog) {
  const permutations = Array.from({ length: 12 }, (_, i) => shuffle(i + 400, candidates))
  const rows = profiles.map(({ profile, grades }) => {
    const dcg = (values: number[]) =>
      values.slice(0, 5).reduce((sum, g, i) => sum + (2 ** g - 1) / Math.log2(i + 2), 0)
    const ideal = Object.values(grades).sort((a, b) => b - a)
    let ndcg5 = 0,
      precision3 = 0
    for (const jobs of permutations) {
      const graded = order(jobs.slice(), profile).map((job) => grades[job.id] || 0)
      ndcg5 += dcg(graded) / dcg(ideal)
      precision3 += graded.slice(0, 3).filter((g) => g >= 2).length / 3
    }
    return {
      role: profile.headline,
      ndcg5: ndcg5 / permutations.length,
      precision3: precision3 / permutations.length,
    }
  })
  const average = (key: 'ndcg5' | 'precision3') =>
    rows.reduce((sum, row) => sum + row[key], 0) / rows.length
  return { ndcg5: average('ndcg5'), precision3: average('precision3'), rows }
}

export const forProfile = (profile: Profile) => ({ ...emptyState, profile })

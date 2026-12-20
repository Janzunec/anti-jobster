export type Job = {
  teamId?: string
  verified?: boolean
  id: string
  company: string
  source: string
  title: string
  posted: string | null
  location: string
  url: string
  summary: string
  mode: string
  type: string
  department: string
  salary: string
  shifts?: string[]
  skills: string[]
}
export type Source = {
  company: string
  source: string
  count: number
  status: 'live' | 'offline' | 'cached'
  time: number | null
}
export type Filters = {
  query: string
  location: string
  modes: string[]
  types: string[]
  exclude: string
  hasSalary: boolean
  learn: boolean
}
export type Profile = { headline: string; skills: string[] }
export type Stage = 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn'
export type Decision = { jobId: string; choice: 'save' | 'pass'; snapshot: Job | null }
export type Application = {
  jobId: string
  stage: Stage
  notes: string
  snapshot: Job
  createdAt: string
}
export type State = {
  revision: number
  profile: Profile
  filters: Filters
  decisions: Decision[]
  applications: Application[]
}
export type Change =
  | { kind: 'profile'; profile: Profile }
  | { kind: 'filters'; filters: Filters }
  | { kind: 'choose'; jobId: string; choice: 'save' | 'pass' | 'clear' }
  | { kind: 'track'; jobId: string; stage: Stage | 'clear'; notes: string }
  | { kind: 'resetPasses' }
export const defaultFilters: Filters = {
  query: '',
  location: '',
  modes: [],
  types: [],
  exclude: '',
  hasSalary: false,
  learn: true,
}
export const emptyState: State = {
  revision: 0,
  profile: { headline: '', skills: [] },
  filters: defaultFilters,
  decisions: [],
  applications: [],
}

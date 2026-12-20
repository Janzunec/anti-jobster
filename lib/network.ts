export type Team = {
  verified?: boolean
  id: string
  name: string
  website: string
  about: string
  role: 'owner' | 'recruiter'
}
export type Member = Pick<Team, 'id' | 'name' | 'role'>
export type Opening = {
  id: string
  title: string
  location: string
  mode: string
  type: string
  salary: string
  description: string
  skills: string[]
  assignee: string | null
  status: 'draft' | 'published' | 'closed'
  publishedAt: string | null
}
export type Invite = { id: string; name: string; expiresAt: string }
export type TeamView = { team: Team; members: Member[]; openings: Opening[]; invites: Invite[] }
export type Contact = { verified?: boolean; jobId: string; title: string; company: string }
export type Thread = Contact & {
  id: string
  companyId: string
  alias: string
  last: string
  updatedAt: string
  unread: boolean
  appliedAt?: string | null
  introduced?: boolean
  pending?: boolean
  companyCanSend?: boolean
  canReply: boolean
  blocked: boolean
}
export type Message = {
  id: string
  body: string
  sentAt: string
  side: 'seeker' | 'company'
  lastRead?: boolean
  application?: boolean
}

export class NetworkError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function network<T>(
  userId: string,
  action: { kind: string; [key: string]: unknown },
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(20000)
  const result = await fetch('/api/network', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', 'x-seeker': userId },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: JSON.stringify(action),
  })
  const data = await result.json().catch(() => null)
  if (!result.ok || !data)
    throw new NetworkError(result.status, data?.error || 'Check your connection and try again.')
  return data as T
}

export type Candidate = {
  id: string
  alias: string
  headline: string
  skills: string[]
  evidence: string[]
  threadId: string | null
}
export type VisibilityData = {
  enabled: boolean
  alias: string
  headline: string
  skills: string[]
  version: number
}
export function validField(value: string): boolean {
  return (
    /^[\p{L}\p{M}\p{N} &/+.#(),’'–-]+$/u.test(value.trim()) &&
    /\p{L}/u.test(value) &&
    !/(?:\p{N}[ ().–-]*){4}|\p{L}\.[a-z]{2,}|www\.|https?:|@/iu.test(
      value.replace(
        /(?:node|next|vue|react|three|express)\.js\b|\basp\.net\b|(?:^|\s|\()\.net\b/gi,
        'tech',
      ),
    )
  )
}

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
  canReply: boolean
  blocked: boolean
}
export type Message = {
  id: string
  body: string
  sentAt: string
  side: 'seeker' | 'company'
  lastRead?: boolean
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

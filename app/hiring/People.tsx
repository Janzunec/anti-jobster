'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  UsersRound,
} from 'lucide-react'
import {
  network,
  NetworkError,
  type Candidate,
  type Opening,
  type Team,
  type TeamView,
} from '../../lib/network'
import Dialog from './Dialog'
import common from './Hiring.module.css'
import s from './People.module.css'

type Props = {
  userId: string
  view: TeamView
  refresh: number
  onReload: () => void
  onOpenings: () => void
  onCreate: () => void
  onInbox: (threadId?: string) => void
}
type Context = Pick<Props, 'userId' | 'onInbox'> & { team: Team; opening: Opening }
const accessLost = (error: unknown) =>
  error instanceof NetworkError && [401, 403, 404, 410].includes(error.status)
const explanation = (error: unknown) =>
  error instanceof Error ? error.message : 'Check your connection and try again.'

export default function People({
  userId,
  view,
  refresh,
  onReload,
  onOpenings,
  onCreate,
  onInbox,
}: Props) {
  // The team response already limits recruiters to their assigned native openings.
  const published = view.openings.filter((o) => o.status === 'published' && o.id.startsWith('native-'))
  const [selected, choose] = useState('')
  const opening = published.find((o) => o.id === selected) ?? published[0]
  const owner = view.team.role === 'owner'
  const first = !view.openings.length
  return (
    <>
      <div className={common.line}>
        <div>
          <h3>Find candidates</h3>
          <small>These job seekers chose to share their profiles.</small>
        </div>
      </div>
      {!opening ? (
        <div className={common.empty}>
          <span className={s.illustration}>
            <BriefcaseBusiness aria-hidden />
          </span>
          <h3>
            {owner
              ? first
                ? 'Start with an opening'
                : 'Publish an opening to meet people'
              : first
                ? 'No assignments yet'
                : 'No published assignments yet'}
          </h3>
          <p>
            {owner
              ? 'Introductions are tied to a published opening. Create your own here, separate from imported listings.'
              : 'Ask the company owner to assign you a published opening. You can then reach out about that role.'}
          </p>
          {owner ? (
            first ? (
              <button type="button" className="btn yellow" onClick={onCreate}>
                <Plus /> New opening
              </button>
            ) : (
              <button type="button" className="btn yellow" onClick={onOpenings}>
                View openings <ArrowRight />
              </button>
            )
          ) : (
            <button type="button" className="btn" onClick={onReload}>
              <RefreshCw /> Check assignments
            </button>
          )}
        </div>
      ) : (
        <Directory
          key={opening.id}
          userId={userId}
          team={view.team}
          opening={opening}
          published={published}
          choose={choose}
          refresh={refresh}
          onReload={onReload}
          onInbox={onInbox}
        />
      )}
    </>
  )
}

function Directory({
  userId,
  team,
  opening,
  published,
  choose,
  refresh,
  onReload,
  onInbox,
}: Context & {
  published: Opening[]
  choose: (id: string) => void
  refresh: number
  onReload: () => void
}) {
  const [people, setPeople] = useState<Candidate[] | null>(null)
  const [query, search] = useState('')
  const [recipient, setRecipient] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, reload] = useState(0)
  const requestedRefresh = useRef(false)
  const jobId = opening.id,
    teamId = team.id

  useEffect(() => {
    let controller: AbortController | null = null
    async function read() {
      if (document.hidden || controller) return
      controller = new AbortController()
      const { signal } = controller
      try {
        const { candidates } = await network<{ candidates: Candidate[] }>(
          userId,
          { kind: 'candidates', teamId, jobId },
          signal,
        )
        if (signal.aborted) return
        requestedRefresh.current = false
        setError('')
        setPeople(candidates)
        // A person who opted out must disappear even if the dialog was open.
        setRecipient((id) => (id && candidates.some((c) => c.id === id) ? id : null))
      } catch (err) {
        if (signal.aborted) return
        setError(explanation(err))
        if (accessLost(err)) {
          setPeople(null)
          setRecipient(null)
          setNotice('')
          // Reload assignments once, even if access is still denied on the next poll.
          if (!requestedRefresh.current) {
            requestedRefresh.current = true
            onReload()
          }
        }
      } finally {
        controller = null
      }
    }
    void read()
    const timer = window.setInterval(read, 20000)
    document.addEventListener('visibilitychange', read)
    window.addEventListener('focus', read)
    window.addEventListener('online', read)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
      window.removeEventListener('focus', read)
      window.removeEventListener('online', read)
    }
  }, [userId, teamId, jobId, refresh, revision, onReload])

  const terms = query.trim().toLowerCase().split(/\s+/)
  // Keep the API's neutral order, including for multi-term searches.
  const visible = people?.filter((person) => {
    const text = [person.headline, ...person.skills].join(' ').toLowerCase()
    return terms.every((t) => text.includes(t))
  })
  const current = people?.find((person) => person.id === recipient)
  function invalidate(reason: string) {
    setRecipient(null)
    setPeople(null)
    setNotice(reason)
    reload((n) => n + 1)
  }

  return (
    <>
      <div className={s.filters}>
        <label>
          Published opening
          <select
            value={opening.id}
            onChange={(event) => choose(event.target.value)}
            aria-label="Published opening"
          >
            {published.map((job) => (
              <option key={job.id} value={job.id}>
                {job.title} · {job.location}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={s.searchLabel}>
            Search people
            {visible && (
              <small role="status">
                {visible.length === 1 ? '1 profile' : visible.length + ' profiles'}
              </small>
            )}
          </span>
          <span className="inputIcon">
            <Search aria-hidden />
            <input
              type="search"
              aria-label="Search people"
              value={query}
              maxLength={120}
              placeholder="Skill or target role"
              onChange={(event) => search(event.target.value)}
            />
          </span>
        </label>
      </div>
      {error && (
        <div role="alert" className={common.error}>
          {error}{' '}
          <button type="button" className="textBtn" onClick={onReload}>
            Try again
          </button>
        </div>
      )}
      {notice && !error && (
        <p role="status" className={s.info}>
          {notice}
        </p>
      )}
      {!visible && !error && <p role="status">Looking for profiles…</p>}
      {visible &&
        people &&
        (visible.length === 0 ? (
          <div className={common.empty}>
            <span className={s.illustration}>
              <UsersRound aria-hidden />
            </span>
            <h3>{people.length ? 'No profiles match this search' : 'No profiles to show yet'}</h3>
            {people.length ? (
              <button className="btn" type="button" onClick={() => search('')}>
                Clear search
              </button>
            ) : (
              <>
                <p>
                  {published.length > 1
                    ? 'Try another published opening or check back as people share their profiles.'
                    : 'Check back as job seekers choose to share their profiles.'}
                </p>
                <button type="button" className="btn" onClick={() => reload((n) => n + 1)}>
                  <RefreshCw /> Refresh people
                </button>
              </>
            )}
          </div>
        ) : (
          <div className={s.grid}>
            {visible.map((person) => (
              <Profile
                key={person.id}
                person={person}
                searching={!!query.trim()}
                onOpen={() => {
                  setNotice('')
                  if (person.threadId) onInbox(person.threadId)
                  else setRecipient(person.id)
                }}
              />
            ))}
          </div>
        ))}
      {current && (
        <Introduction
          key={current.id}
          userId={userId}
          team={team}
          opening={opening}
          person={current}
          onInbox={onInbox}
          onClose={() => setRecipient(null)}
          invalidate={invalidate}
        />
      )}
    </>
  )
}

function Profile({
  person,
  searching,
  onOpen,
}: {
  person: Candidate
  searching: boolean
  onOpen: () => void
}) {
  const [expanded, toggle] = useState(false)
  const skills = person.skills
  return (
    <article aria-label={person.alias} className={s.profile}>
      <div className={s.identity}>
        <span className={s.avatar} aria-hidden>
          {Array.from(person.alias)[0]?.toUpperCase()}
        </span>
        <div>
          <h4>{person.alias}</h4>
          {person.headline && <p>{person.headline}</p>}
        </div>
      </div>
      {person.evidence.length > 0 && (
        <ul aria-label="In common with this opening" className={s.shared}>
          {person.evidence.map((phrase, i) => (
            <li key={i}>
              <Check aria-hidden />
              {phrase}
            </li>
          ))}
        </ul>
      )}
      {skills.length > 0 && (
        <div className={s.skills}>
          {skills.slice(0, expanded || searching ? skills.length : 6).map((skill, i) => (
            <span key={i}>{skill}</span>
          ))}
          {!searching && skills.length > 6 && (
            <button type="button" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
              {expanded
                ? 'Show fewer'
                : '+' + (skills.length - 6) + (skills.length === 7 ? ' skill' : ' skills')}
            </button>
          )}
        </div>
      )}
      <div className={s.action}>
        <button
          type="button"
          className={person.threadId ? 'btn' : 'btn yellow'}
          onClick={onOpen}
          aria-label={
            person.threadId ? 'Open conversation with ' + person.alias : 'Message ' + person.alias
          }
        >
          {person.threadId ? (
            <>
              <MessageSquare /> Open conversation
            </>
          ) : (
            <>
              <Mail /> Message
            </>
          )}
        </button>
      </div>
    </article>
  )
}

function Introduction({
  userId,
  team,
  opening,
  person,
  onInbox,
  onClose,
  invalidate,
}: Context & {
  person: Candidate
  onClose: () => void
  invalidate: (reason: string) => void
}) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const last = useRef<{ text: string; requestId: string } | null>(null)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const thread = person.threadId
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = body.trim()
    if (thread || active.current || !text || body.length > 1200) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    try {
      if (last.current?.text !== text) last.current = { text, requestId: crypto.randomUUID() }
      const result = await network<{ threadId: string }>(
        userId,
        {
          kind: 'outreach',
          teamId: team.id,
          jobId: opening.id,
          candidateId: person.id,
          body: text,
          requestId: last.current.requestId,
        },
        controller.signal,
      )
      if (!controller.signal.aborted) {
        onClose()
        onInbox(result.threadId)
      }
    } catch (err) {
      if (controller.signal.aborted) return
      if (accessLost(err) || (err instanceof NetworkError && err.status === 409))
        invalidate(explanation(err))
      else setError(explanation(err))
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <Dialog title={'Message ' + person.alias} busy={busy} error={error} close={onClose}>
      {thread ? (
        <div className="fields">
          <p>A conversation is already open for this role.</p>
          <button
            className="btn yellow"
            type="button"
            onClick={() => {
              onClose()
              onInbox(thread)
            }}
          >
            Open conversation <ArrowRight />
          </button>
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="fields">
            <div className={s.context}>
              <strong>{opening.title}</strong>
              <span>
                {opening.location} · {opening.mode}
              </span>
              <small>
                From {team.name} · {team.verified ? 'Verified company' : 'Unverified company'}
              </small>
            </div>
            <label>
              First message
              <textarea
                required
                aria-label="First message"
                maxLength={1200}
                rows={5}
                placeholder="Explain the role and what made you reach out."
                value={body}
                onChange={(event) => setBody(event.target.value)}
                disabled={busy}
              />
              <small className={s.counter}>{body.length} / 1,200</small>
            </label>
            <div className={s.limits}>
              <strong>Send one personal introduction in the app.</strong>
              <small>
                Wait for a reply before your company contacts this person again. Up to 10 new
                introductions per company and 20 per recruiter each day.
              </small>
            </div>
          </div>
          <div className={'modalFoot ' + s.foot}>
            <button className="textBtn" type="button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              className="btn yellow"
              type="submit"
              disabled={busy || !body.trim() || body.length > 1200}
            >
              <Send /> {busy ? 'Sending…' : 'Send introduction'}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}

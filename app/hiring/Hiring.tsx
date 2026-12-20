'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronRight,
  Copy,
  Link2,
  Mail,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  UserRound,
  UserRoundPlus,
  UsersRound,
  X,
} from 'lucide-react'
import { modes, types } from '../../lib/changes'
import {
  network,
  type Team,
  type TeamView,
  type Member,
  type Opening,
  type Invite,
} from '../../lib/network'
import s from './Hiring.module.css'

type Props = {
  userId: string
  team: Team | null
  onTeam: (team: Team) => void
  onPersonal: () => void
  onInbox: () => void
  inviteToken?: string
}
type Command = Parameters<typeof network>[1]
type Popup =
  | { kind: 'company' | 'invite' }
  | { kind: 'link'; name: string; url: string }
  | { kind: 'revoke'; invite: Invite }
  | { kind: 'remove'; member: Member }
  | { kind: 'edit'; opening?: Opening }
  | { kind: 'preview' | 'publish' | 'close' | 'assign'; opening: Opening }
type Submit = FormEvent<HTMLFormElement>
function fields(event: Submit) {
  event.preventDefault()
  const data = new FormData(event.currentTarget)
  return (key: string) => String(data.get(key) || '').trim()
}
const message = (e: unknown) =>
  e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.'

// Keep unsaved forms mounted after an error. Serialize writes and abandon the
// client response if the user switches accounts or companies while it is in flight.
function useRequest(userId: string) {
  const request = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => request.current?.abort(), [])
  async function send<T>(action: Command, done: (reply: T) => void) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      const result = await network<T>(userId, action, controller.signal)
      if (!controller.signal.aborted) done(result)
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e))
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return { busy, error, setError, send }
}

function Megaphone() {
  return (
    <svg
      viewBox="0 0 145 116"
      className={s.megaphone}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g transform="rotate(-17 70 56)">
        <path d="M37 67h15l8 25q1 7-5 7h-5q-5 0-6-4z" fill="#ff947f" />
        <rect x="14" y="46" width="38" height="24" rx="9" fill="#fffdf3" />
        <path d="M39 42Q67 42 94 17v82Q67 74 39 74Z" fill="#ffdb42" />
        <rect x="28" y="42" width="15" height="32" rx="5" fill="#ff947f" />
        <ellipse cx="94" cy="58" rx="14" ry="41" fill="#fffdf3" />
        <ellipse cx="95" cy="58" rx="8" ry="32" fill="#ff947f" />
        <path d="M88 49q13 2 0 19" fill="#ffdb42" />
        <path d="M54 52v3m14-6v4m-12 9q6 7 12-1" />
        <path d="M119 57h18m-22-12 13-7m-13 30 14 8" />
      </g>
      <path
        d="M23 15q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11ZM120 76q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10Z"
        fill="#fffefa"
        strokeWidth="2.4"
      />
    </svg>
  )
}

function SwitchBack({ onPersonal }: Pick<Props, 'onPersonal'>) {
  return (
    <button className={s.back} onClick={onPersonal}>
      <ArrowLeftRight /> Job seeker view
    </button>
  )
}

function CompanyFields({ team }: { team?: Team }) {
  return (
    <>
      {!team && (
        <label>
          Your display name
          <input
            name="displayName"
            aria-label="Your display name"
            aria-describedby="hiring-name-note"
            required
            autoComplete="name"
            maxLength={60}
          />
          <small id="hiring-name-note">
            This name appears on your team roster. Job seekers see replies from the company.
          </small>
        </label>
      )}
      <label>
        Company name
        <input
          name="name"
          defaultValue={team?.name}
          required
          autoComplete="organization"
          minLength={2}
          maxLength={90}
        />
      </label>
      <label>
        Website (optional)
        <input
          name="website"
          type="url"
          pattern="https://.+"
          maxLength={240}
          defaultValue={team?.website}
          placeholder="https://example.com"
          autoComplete="url"
        />
        <small>Use the full address starting with https://</small>
      </label>
      <label>
        About the company (optional)
        <textarea
          name="about"
          rows={4}
          maxLength={1200}
          defaultValue={team?.about}
          placeholder="What does your team do? What is it like to work there?"
        />
      </label>
    </>
  )
}
function companyData(value: (key: string) => string) {
  return { name: value('name'), website: value('website'), about: value('about') }
}

function inviteCode(value: string) {
  let token = value
  if (value.includes('#')) {
    try {
      const url = new URL(value)
      if (typeof location === 'undefined' || url.origin !== location.origin) return null
      token = new URLSearchParams(url.hash.slice(1)).get('invite') || ''
    } catch {
      return null
    }
  }
  return /^[\w-]{43}$/.test(token) ? token : null
}

type InvitePreview = { verified?: boolean; company: string; name: string; expiresAt: string }
function Join({ userId, onTeam, inviteToken }: Pick<Props, 'userId' | 'onTeam' | 'inviteToken'>) {
  const [link, setLink] = useState(inviteToken || '')
  const token = inviteCode(link.trim())
  const [preview, setPreview] = useState<(InvitePreview & { token: string }) | null>(null)
  const [attempt, retry] = useState(0)
  const { busy, error, setError, send } = useRequest(userId)
  useEffect(() => {
    setError('')
    setPreview(null)
    if (!token) return
    const controller = new AbortController()
    network<InvitePreview>(userId, { kind: 'preview', token }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPreview({ ...result, token })
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e))
      })
    return () => controller.abort()
  }, [userId, token, attempt, setError])

  const valid = preview && preview.token === token ? preview : null
  const [timedOut, setTimedOut] = useState(false)
  const expired = !!valid && (timedOut || Date.parse(valid.expiresAt) <= Date.now())
  useEffect(() => {
    setTimedOut(false)
    if (!valid) return
    const timer = setTimeout(
      () => setTimedOut(true),
      Math.max(0, Date.parse(valid.expiresAt) - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [valid])
  return (
    <div className="fields">
      <p>
        Use a single-use link from a company owner. Only join a team if you trust the person who invited
        you.
      </p>
      {!valid ? (
        <>
          <label>
            Invitation link
            <input
              type="text"
              name="link"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Paste your invitation link"
              maxLength={500}
            />
          </label>
          {link && !token && (
            <small role="alert">Paste the complete invitation link from this Anti-Jobster site.</small>
          )}
          {token && !error && <p role="status">Checking invitation…</p>}
        </>
      ) : (
        <>
          <div className={s.profile}>
            <small>{valid.verified ? 'Verified company' : 'Unverified company'}</small>
            <h3>{valid.company}</h3>
            <p>
              Join as <strong>{valid.name}</strong> · Recruiter
            </p>
            <small>Expires {new Date(valid.expiresAt).toLocaleString()}</small>
          </div>
          <p>
            The owner sees this name on the team roster. You can only access assigned openings and their
            conversations. Job seekers see replies from the company.
          </p>
        </>
      )}
      {error && (
        <div role="alert" className={s.error}>
          {error}{' '}
          <button type="button" className="textBtn" onClick={() => retry((i) => i + 1)}>
            Check again
          </button>
        </div>
      )}
      {valid && (
        <>
          {expired && (
            <p role="alert" className={s.error}>
              This invitation has expired. Ask the owner for a new one.
            </p>
          )}
          <button
            type="button"
            className="btn yellow"
            disabled={busy || expired || !!error}
            onClick={() => void send<Team>({ kind: 'join', token: valid.token }, onTeam)}
          >
            {busy ? 'Joining…' : 'Accept invitation'} <ArrowRight />
          </button>
          <button type="button" className="textBtn" disabled={busy} onClick={() => setLink('')}>
            Use a different link
          </button>
        </>
      )}
    </div>
  )
}
function Start({ userId, onPersonal, onTeam, inviteToken }: Props) {
  const [joining, setJoining] = useState(!!inviteToken)
  const { busy, error, setError, send } = useRequest(userId)
  function submit(e: Submit) {
    const value = fields(e)

    void send<Team>(
      { kind: 'createTeam', ...companyData(value), displayName: value('displayName') },
      onTeam,
    )
  }
  return (
    <section className={s.start} aria-label="Hiring workspace">
      <SwitchBack onPersonal={onPersonal} />
      <div className={'panel ' + s.welcome}>
        <div className={s.hero}>
          <div>
            <p className={s.kicker}>Hiring workspace</p>
            <h2>{joining ? 'Join your team' : 'Find a teammate'}</h2>
          </div>
          <Megaphone />
        </div>
        <div className={s.switcher} role="group" aria-label="Company setup">
          {['Create company', 'Join a team'].map((name, i) => (
            <button
              type="button"
              key={name}
              disabled={busy}
              aria-pressed={joining === !!i}
              onClick={() => {
                setError('')
                setJoining(!!i)
              }}
            >
              {name}
            </button>
          ))}
        </div>

        {joining ? (
          <Join userId={userId} onTeam={onTeam} inviteToken={inviteToken} />
        ) : (
          <form onSubmit={submit}>
            <fieldset className="fields" disabled={busy}>
              <p>
                Create openings and invite recruiters. Companies are marked unverified. Imported job
                listings stay separate.
              </p>
              <CompanyFields />
              {error && (
                <div role="alert" className={s.error}>
                  {error}
                </div>
              )}
              <button className="btn yellow">
                {busy ? 'Please wait…' : 'Create company'} <ArrowRight />
              </button>
            </fieldset>
          </form>
        )}
      </div>
    </section>
  )
}

function Dialog({
  title,
  close,
  busy,
  error,
  children,
}: {
  title: string
  close: () => void
  busy: boolean
  error: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (error) ref.current?.scrollTo(0, 0)
  }, [error])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={s.dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="modalHead">
        <h2>{title}</h2>
        <button
          type="button"
          className="round"
          aria-label="Dismiss dialog"
          disabled={busy}
          onClick={close}
        >
          <X />
        </button>
      </div>
      {error && (
        <div role="alert" className={s.error}>
          {error}
        </div>
      )}
      {children}
    </dialog>
  )
}

function ShareLink({ url, name }: { url: string; name: string }) {
  const [result, setResult] = useState('')
  const field = useRef<HTMLInputElement>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setResult('Link copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setResult('Select Copy on your device to copy the link.')
    }
  }
  return (
    <div className="fields">
      <p>
        Anyone with this link can join once as <strong>{name}</strong>. Share it privately. Copy it now,
        as you won’t see the link again after closing this window.
      </p>
      <label>
        Invitation link
        <input ref={field} readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button className="btn yellow" type="button" onClick={copy}>
        {result === 'Link copied' ? <Check /> : <Copy />} Copy link
      </button>
      {result && <p role="status">{result}</p>}
    </div>
  )
}

function Assignment({ members, current }: { members: Member[]; current?: string | null }) {
  return (
    <label>
      Assigned recruiter
      <select name="assignee" defaultValue={current ?? ''}>
        <option value="">
          {members.find((m) => m.role === 'owner')?.name || 'Company owner'} (owner)
        </option>
        {members
          .filter((m) => m.role === 'recruiter')
          .map((m) => (
            <option value={m.id} key={m.id}>
              {m.name}
            </option>
          ))}
      </select>
      <small>Recruiters can only see and reply to openings assigned to them.</small>
    </label>
  )
}

function OpeningFields({ opening, members }: { opening?: Opening; members: Member[] }) {
  return (
    <>
      <label>
        Job title
        <input required name="title" defaultValue={opening?.title} minLength={2} maxLength={120} />
      </label>
      <label>
        Location
        <input
          required
          name="location"
          defaultValue={opening?.location}
          minLength={2}
          maxLength={120}
          placeholder="City, region or eligible remote locations"
        />
      </label>
      <div className={s.pair}>
        <label>
          Work arrangement
          <select name="mode" defaultValue={opening?.mode ?? ''} required>
            <option value="" disabled>
              Choose one
            </option>
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Employment type
          <select name="type" defaultValue={opening?.type ?? ''} required>
            <option value="" disabled>
              Choose one
            </option>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Pay (optional)
        <input
          name="salary"
          defaultValue={opening?.salary}
          maxLength={100}
          placeholder="Include currency and pay period"
        />
      </label>
      <label>
        Job description
        <textarea
          name="description"
          rows={6}
          defaultValue={opening?.description}
          required
          minLength={20}
          maxLength={5000}
          placeholder="Describe the work, schedule and experience you need."
        />
        <small>20 to 5,000 characters</small>
      </label>
      <label>
        Skills (optional)
        <input
          name="skills"
          maxLength={1100}
          defaultValue={opening?.skills.join(', ')}
          placeholder="Communication, JavaScript, design"
        />
        <small>Separate up to 20 skills with commas.</small>
      </label>
      <Assignment members={members} current={opening?.assignee} />
    </>
  )
}

function Status({ opening }: { opening: Opening }) {
  return (
    <span className={s.status} data-state={opening.status}>
      {opening.status}
    </span>
  )
}
function Preview({ opening }: { opening: Opening }) {
  return (
    <div className={s.preview}>
      <Status opening={opening} />
      <h3>{opening.title}</h3>
      <p>
        {opening.location} · {opening.mode} · {opening.type}
      </p>
      {opening.salary && <strong>{opening.salary}</strong>}
      <p className={s.long}>{opening.description}</p>
      {opening.skills.length > 0 && (
        <div className="tags">
          {opening.skills.map((skill) => (
            <span key={skill}>{skill}</span>
          ))}
        </div>
      )}
    </div>
  )
}

type Show = (dialog: Popup | null) => void
function Openings({ view, show, onInbox }: { view: TeamView; show: Show; onInbox: () => void }) {
  const { team, openings, members } = view
  const owner = team.role === 'owner'
  const [filter, setFilter] = useState('')
  const visible = openings.filter((o) => !filter || o.status === filter)
  return (
    <>
      <div className={s.line}>
        <div>
          <h3>{owner ? 'Job openings' : 'Assigned to you'}</h3>
          <small>
            {owner
              ? 'Only openings your team creates here are shown.'
              : 'Open an assigned role to review it. Reply to job seekers in your inbox.'}
          </small>
        </div>
        {owner && (
          <button className="btn yellow" onClick={() => show({ kind: 'edit' })}>
            <Plus /> New opening
          </button>
        )}
      </div>
      {!openings.length ? (
        <div className={s.empty}>
          <Megaphone />
          <h3>{owner ? 'Your first opening starts here' : 'No assignments yet'}</h3>
          <p>
            {owner
              ? 'Use New opening to write a private draft. Publish it when you’re ready for job seekers to see it.'
              : 'Ask the company owner to assign an opening to you.'}
          </p>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Filter openings" className={s.filters}>
            {['', 'published', 'draft', 'closed'].map((status) => (
              <button key={status} aria-pressed={status === filter} onClick={() => setFilter(status)}>
                {status || 'All'}{' '}
                <span>{openings.filter((o) => !status || o.status === status).length}</span>
              </button>
            ))}
          </div>
          {!visible.length && (
            <p className={s.noResults}>
              No {filter} openings.{' '}
              <button className="textBtn" onClick={() => setFilter('')}>
                Show all
              </button>
            </p>
          )}
          {visible.map((o) => {
            const assigned = members.find((m) => m.id === o.assignee)?.name || 'Company owner'
            return (
              <article className={s.job} key={o.id}>
                <button
                  className={s.jobLink}
                  type="button"
                  onClick={() => show({ kind: 'preview', opening: o })}
                  aria-label={'View ' + o.title}
                >
                  <span>
                    <span className={s.jobMeta}>
                      <Status opening={o} />
                      {o.status === 'published' && o.publishedAt && (
                        <small>Published {new Date(o.publishedAt).toLocaleDateString()}</small>
                      )}
                    </span>
                    <strong>{o.title}</strong>
                    <span className={s.jobMeta}>
                      <MapPin /> {o.location} · {o.mode} · {o.type}
                    </span>
                  </span>
                  <ChevronRight />
                </button>
                {owner ? (
                  <div className={s.controls}>
                    <button
                      className={s.assign}
                      onClick={() => show({ kind: 'assign', opening: o })}
                      aria-label={'Assign recruiter for ' + o.title + '. Current assignment ' + assigned}
                    >
                      <UserRound /> {assigned} <Pencil />
                    </button>
                    <div>
                      <button className="textBtn" onClick={() => show({ kind: 'edit', opening: o })}>
                        Edit
                      </button>
                      {o.status === 'published' ? (
                        <button className="chip" onClick={() => show({ kind: 'close', opening: o })}>
                          Close opening
                        </button>
                      ) : (
                        <button
                          className="btn yellow"
                          onClick={() => show({ kind: 'publish', opening: o })}
                        >
                          {o.status === 'draft' ? 'Publish' : 'Republish'} <ArrowRight />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  o.status === 'published' && (
                    <div className={s.controls}>
                      <button className="textBtn" onClick={onInbox}>
                        <Mail /> Go to inbox
                      </button>
                    </div>
                  )
                )}
              </article>
            )
          })}
        </>
      )}
    </>
  )
}

function Roster({ view, show }: { view: TeamView; show: Show }) {
  return (
    <>
      <div className={s.line}>
        <div>
          <h3>Team access</h3>
          <small>Recruiters see assigned openings and their conversations.</small>
        </div>
        <button className="btn yellow" onClick={() => show({ kind: 'invite' })}>
          <UserRoundPlus />
          Invite recruiter
        </button>
      </div>
      <div className={s.roster}>
        {view.members.map((member) => {
          const owner = member.role === 'owner'
          const count = view.openings.filter((o) =>
            owner ? o.assignee === null || o.assignee === member.id : o.assignee === member.id,
          ).length
          return (
            <div key={member.id}>
              <div className={s.avatar} aria-hidden>
                {member.name.slice(0, 1).toUpperCase()}
              </div>
              <div className={s.person}>
                <strong>{member.name}</strong>
                <small>
                  {owner ? 'Owner' : 'Recruiter'} · {count} assigned
                </small>
              </div>
              {!owner && (
                <button
                  className="textBtn"
                  aria-label={'Remove ' + member.name}
                  onClick={() => show({ kind: 'remove', member })}
                >
                  Remove
                </button>
              )}
            </div>
          )
        })}
      </div>
      {!!view.invites.length && (
        <>
          <h3>Invitation links</h3>
          <div className={s.roster}>
            {view.invites.map((invite) => {
              const expires = new Date(invite.expiresAt)
              return (
                <div key={invite.id}>
                  <span className={s.avatar}>
                    <Link2 />
                  </span>
                  <div className={s.person}>
                    <strong>{invite.name}</strong>
                    <small>
                      {expires.getTime() > Date.now() ? 'Expires' : 'Expired'}{' '}
                      {expires.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </small>
                  </div>
                  <button
                    className="textBtn"
                    aria-label={'Revoke invitation for ' + invite.name}
                    onClick={() => show({ kind: 'revoke', invite })}
                  >
                    Revoke
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}

function Dashboard({ userId, team, onInbox, onPersonal, onTeam }: Props & { team: Team }) {
  const [view, setView] = useState<TeamView | null>(null)
  const [refresh, reload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState('')
  const [tab, select] = useState<'Openings' | 'Team' | 'Company'>('Openings')
  const [popup, open] = useState<Popup | null>(null)
  const [notice, setNotice] = useState('')
  const { busy, error, setError, send } = useRequest(userId)
  const teamId = team.id
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailure('')
    network<TeamView>(userId, { kind: 'team', teamId }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setView(result)
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setFailure(message(e))
          setView(null)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [userId, teamId, refresh])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(id)
  }, [notice])
  function show(next: Popup | null) {
    setError('')
    setNotice('')
    open(next)
  }
  function finish(text: string) {
    show(null)
    setNotice(text)
    reload((n) => n + 1)
  }
  function save(e: Submit) {
    const value = fields(e)
    function mutate(command: Command, text: string) {
      void send({ ...command, teamId }, () => finish(text))
    }
    if (!popup || !view || view.team.role !== 'owner') return
    switch (popup.kind) {
      case 'company':
        return void send<Team>({ kind: 'updateTeam', teamId, ...companyData(value) }, (result) => {
          finish('Company details updated.')
          onTeam(result)
        })
      case 'invite': {
        const name = value('name')
        return void send<{ token: string }>({ kind: 'invite', teamId, name }, ({ token }) => {
          show({ kind: 'link', name, url: location.origin + '/#invite=' + token })
          reload((n) => n + 1)
        })
      }
      case 'remove':
        return mutate({ kind: 'removeMember', memberId: popup.member.id }, 'Recruiter removed.')
      case 'revoke':
        return mutate({ kind: 'cancelInvite', inviteId: popup.invite.id }, 'Invitation revoked.')
      case 'publish':
        return mutate({ kind: 'publish', jobId: popup.opening.id }, 'Opening published.')
      case 'close':
        return mutate({ kind: 'close', jobId: popup.opening.id }, 'Opening closed.')
      case 'assign':
        return mutate(
          { kind: 'assign', jobId: popup.opening.id, assignee: value('assignee') || null },
          'Recruiter assignment updated.',
        )
      case 'edit': {
        const skills = [
          ...new Set(
            value('skills')
              .split(',')
              .map((skill) => skill.trim())
              .filter(Boolean),
          ),
        ]
        if (skills.length > 20 || skills.some((skill) => skill.length > 50)) {
          setError('Use up to 20 skills of 50 characters each.')
          return
        }
        const opening = {
          ...(popup.opening ? { id: popup.opening.id } : {}),
          title: value('title'),
          location: value('location'),
          mode: value('mode'),
          type: value('type'),
          salary: value('salary'),
          description: value('description'),
          skills,
          assignee: value('assignee') || null,
        }
        return mutate(
          { kind: 'saveOpening', opening },
          popup.opening ? 'Opening updated.' : 'Draft saved. Publish it when it’s ready.',
        )
      }
    }
  }

  function dialog() {
    if (!popup) return null
    const common = { busy, error, close: () => show(null) }
    if (popup.kind === 'link')
      return (
        <Dialog key="link" {...common} title="Share the invitation">
          <ShareLink name={popup.name} url={popup.url} />
          <div className="modalFoot">
            <button type="button" className="textBtn" onClick={common.close}>
              Done
            </button>
          </div>
        </Dialog>
      )
    if (!view) return null
    if (popup.kind === 'preview')
      return (
        <Dialog key="preview" {...common} title="Opening details">
          <div className="fields">
            <Preview opening={popup.opening} />
          </div>
          <div className="modalFoot">
            {view.team.role === 'owner' && (
              <button className="btn" onClick={() => show({ kind: 'edit', opening: popup.opening })}>
                <Pencil /> Edit
              </button>
            )}
            <button className="btn yellow" onClick={onInbox}>
              <Mail /> Inbox
            </button>
          </div>
        </Dialog>
      )
    if (view.team.role !== 'owner') return null
    function form(title: string, label: string, body: ReactNode, danger = false) {
      return (
        <Dialog key={title} {...common} title={title}>
          <form onSubmit={save}>
            <fieldset className="fields" disabled={busy}>
              {body}
            </fieldset>
            <div className="modalFoot">
              <button type="button" className="textBtn" disabled={busy} onClick={common.close}>
                Cancel
              </button>
              <button
                type="submit"
                className={danger ? 'btn ' + s.danger : 'btn yellow'}
                disabled={busy}
              >
                {busy ? 'Saving…' : label}
              </button>
            </div>
          </form>
        </Dialog>
      )
    }
    switch (popup.kind) {
      case 'company':
        return form('Edit company', 'Save company', <CompanyFields team={view.team} />)
      case 'invite':
        return form(
          'Invite recruiter',
          'Create link',
          <>
            <p>Make a single-use link that expires in 48 hours. You choose how to share it.</p>
            <label>
              Recruiter’s display name
              <input required name="name" maxLength={60} autoComplete="off" />
            </label>
            <small>
              Anyone with this link can join using this name. Send it only to the intended recruiter.
            </small>
          </>,
        )
      case 'remove':
        return form(
          'Remove recruiter',
          'Remove recruiter',
          <p>
            Remove <strong>{popup.member.name}</strong> from {view.team.name}? They will lose access to
            their assigned openings and conversations.
          </p>,
          true,
        )
      case 'revoke':
        return form(
          'Revoke invitation',
          'Revoke link',
          <p>
            Disable the single-use invitation for <strong>{popup.invite.name}</strong>? This link will
            stop working immediately.
          </p>,
          true,
        )
      case 'edit':
        return form(
          popup.opening ? 'Edit opening' : 'New opening',
          popup.opening ? 'Save changes' : 'Save draft',
          <>
            {popup.opening?.status === 'published' && (
              <p className="notice">
                Changes to this live opening will be visible to job seekers right away.
              </p>
            )}
            <OpeningFields members={view.members} opening={popup.opening} />
          </>,
        )
      case 'assign':
        return form(
          'Assign recruiter',
          'Save assignment',
          <>
            <h3>{popup.opening.title}</h3>
            <Assignment members={view.members} current={popup.opening.assignee} />
            <p className="muted">
              Changing the assignment changes who can read and reply to conversations about this opening.
            </p>
          </>,
        )
      case 'close':
        return form(
          'Close opening',
          'Close opening',
          <p>
            Remove <strong>{popup.opening.title}</strong> from discovery? You can republish it later.
          </p>,
          true,
        )
      case 'publish':
        return form(
          'Publish opening',
          'Publish opening',
          <>
            <p>
              Job seekers will see this opening from <strong>{view.team.name}</strong>, marked as{' '}
              {view.team.verified ? 'a verified' : 'an unverified'} company.
            </p>
            <Preview opening={popup.opening} />
          </>,
        )
    }
  }
  const company = view?.team || team
  const owner = company.role === 'owner'
  return (
    <section className={s.dashboard} aria-label="Hiring workspace">
      <div className={s.toolbar}>
        <SwitchBack onPersonal={onPersonal} />
        <button type="button" className="btn" onClick={onInbox}>
          <Mail /> Inbox
        </button>
      </div>
      <div className={'panel ' + s.board}>
        <div className={s.heading}>
          <span className={s.badge}>
            <Building2 aria-hidden />
          </span>
          <div>
            <p className={s.kicker}>{owner ? 'Company owner' : 'Recruiter'}</p>
            <h2>{company.name}</h2>
            <span>
              {company.verified ? (
                '✓ Verified company'
              ) : (
                <>
                  Self-registered · Unverified company{' '}
                  {owner && (
                    <a href="/review" className="textBtn">
                      Request verification
                    </a>
                  )}
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            className="round"
            title="Refresh workspace"
            aria-label="Refresh workspace"
            disabled={loading || busy}
            onClick={() => {
              setNotice('')
              reload((n) => n + 1)
            }}
          >
            <RefreshCw />
          </button>
        </div>
        {failure ? (
          <div role="alert" className={s.error}>
            {failure}{' '}
            <button className="textBtn" onClick={() => reload((n) => n + 1)}>
              Try again
            </button>
          </div>
        ) : !view ? (
          <div className={s.body} role="status">
            Loading your workspace…
          </div>
        ) : (
          <>
            <div className={s.tabs} role="group" aria-label="Company workspace">
              {(
                [
                  ['Openings', BriefcaseBusiness],
                  ['Team', UsersRound],
                  ['Company', Building2],
                ] as const
              ).map(([name, Icon]) =>
                !owner && name === 'Team' ? null : (
                  <button
                    key={name}
                    onClick={() => {
                      select(name)
                      setNotice('')
                    }}
                    aria-pressed={tab === name}
                  >
                    <Icon /> {name}
                  </button>
                ),
              )}
            </div>
            {notice && (
              <div className={s.notice} role="status">
                <Check /> {notice}
              </div>
            )}
            <fieldset disabled={loading || busy} className={s.body} aria-busy={loading}>
              {tab === 'Openings' && <Openings view={view} show={show} onInbox={onInbox} />}
              {owner && tab === 'Team' && <Roster view={view} show={show} />}
              {tab === 'Company' && (
                <>
                  <div className={s.line}>
                    <h3>Company details</h3>
                    {owner && (
                      <button type="button" className="btn" onClick={() => show({ kind: 'company' })}>
                        <Pencil /> Edit company
                      </button>
                    )}
                  </div>
                  <div className={s.profile}>
                    <h3>{company.name}</h3>
                    {company.website && <p>{company.website}</p>}
                    <p className={s.long}>{company.about || 'No company description yet.'}</p>
                  </div>
                  <small>
                    Anti-Jobster hasn’t verified this company. Its workspace is separate from any
                    listings imported from employer websites.
                  </small>
                </>
              )}
            </fieldset>
          </>
        )}
      </div>
      {dialog()}
    </section>
  )
}

export default function Hiring(props: Props) {
  return props.team ? (
    <Dashboard {...props} key={props.userId + ':' + props.team.id} team={props.team} />
  ) : (
    <Start {...props} key={props.userId + ':' + (props.inviteToken || '')} />
  )
}

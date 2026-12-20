'use client'
import { useAuth, UserButton, SignInButton, SignUpButton } from '@clerk/nextjs'
import { useState, useEffect, useRef, useMemo, type PointerEvent as ReactPointerEvent } from 'react'
import {
  Building2,
  MessagesSquare,
  Plus,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BriefcaseBusiness,
  ChevronDown,
  ChevronRight,
  Compass,
  Expand,
  Heart,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Volume2,
  VolumeX,
  X,
  Check,
  RefreshCw,
} from 'lucide-react'
import Visibility from './visibility/Visibility'
import Apply from './apply/Apply'
import WorkspaceSwitch from './workspace-switch'
import Hiring from './hiring/Hiring'
import Inbox, { useUnread } from './inbox/Inbox'
import Setup from './onboarding/Setup'
import type { SetupData } from '../lib/setup'
import { network, type Team, type Contact } from '../lib/network'
import { rankJobs } from '../lib/rank'
import { defaultFilters, type Job, type Source, type Change, type Filters } from '../lib/types'
import { useAccount } from './useAccount'
import { useDeckMotion } from './useDeckMotion'
import { useSounds } from './sounds'
import { Hint, Sky, Logo } from './art'
import { Details, FeedInfo, FilterForm, Listing, Modal, ProfileForm, Tracking } from './panels'

type Contacts = {
  chats: { id: string; jobId: string; alias: string; blocked: boolean; appliedAt: string | null }[]
  muted: string[]
}
type Intent = 'apply' | 'message'
type Page = 'Discover' | 'Saved' | 'Applications' | 'Profile' | 'Inbox' | 'Hiring'
type Popup =
  | 'Workspaces'
  | 'Filters'
  | 'Job sources'
  | 'Job details'
  | 'Direct jobs'
  | 'Apply to company'
  | 'Log application'
  | 'Update application'
  | 'Review passes'
  | 'Account'
type Props = { clerk: boolean; database: boolean; initialUser: string | null }
const pages = [
  ['Discover', Compass],
  ['Saved', Heart],
  ['Applications', BriefcaseBusiness],
  ['Inbox', MessagesSquare],
  ['Profile', UserRound],
] as const

function Brand() {
  return (
    <div className="brand">
      <img width="42" height="42" alt="" src="/mark.svg" />
      Anti-Jobster
    </div>
  )
}
function DeckCard({
  card,
  job,
  signal,
  index,
  choose,
  actions,
  details,
}: {
  actions?: React.ReactNode
  card: React.RefObject<HTMLElement | null>
  job: Job
  signal: string[]
  index: number
  choose: (save: boolean) => void
  details: () => void
}) {
  const pos = useRef<{ x: number; y: number; id: number } | null>(null)
  const drag = useRef(false)
  function start(e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0 || !e.isPrimary) return
    drag.current = false
    pos.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: ReactPointerEvent<HTMLElement>) {
    if (pos.current?.id !== e.pointerId) return
    const node = e.currentTarget
    const x = e.clientX - pos.current.x,
      y = e.clientY - pos.current.y
    if (!drag.current && (Math.abs(x) < 6 || Math.abs(y) > Math.abs(x))) return
    drag.current = true
    node.style.transition = 'none'
    const tilt = Math.max(-14, Math.min(14, x / 16))
    node.style.transform = `translate3d(${x}px, ${y * 0.18}px, 0) rotate(${tilt}deg)`
    node.style.setProperty('--swipe', String(Math.min(1, Math.abs(x) / 80)))
    node.dataset.swipe = x > 0 ? 'save' : 'pass'
  }
  function end(e: ReactPointerEvent<HTMLElement>, cancel = false) {
    if (pos.current?.id !== e.pointerId) return
    const node = e.currentTarget
    const x = e.clientX - pos.current.x
    pos.current = null
    if (!cancel && drag.current && Math.abs(x) > Math.min(96, node.offsetWidth * 0.21)) {
      choose(x > 0)
    }
    node.style.transition = ''
    node.style.transform = ''
    node.style.setProperty('--swipe', '0')
  }
  return (
    <article
      className={job.teamId ? 'jobCard nativeCard' : 'jobCard'}
      ref={card}
      data-id={job.id}
      aria-label={job.title + ' at ' + job.company}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(e) => end(e)}
      onPointerCancel={(e) => end(e, true)}
      onLostPointerCapture={(e) => end(e, true)}
      onClick={() => {
        if (!drag.current) details()
      }}
    >
      <Sky index={index} />
      <Listing job={job} signal={signal} />
      {actions && (
        <div
          className="cardActions"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      )}
      <div className="stamp" aria-hidden="true" />
    </article>
  )
}
function Account({ database, invite, intent }: { database: boolean; invite: boolean; intent?: Intent }) {
  return (
    <div className="fields">
      <h2>
        {invite
          ? 'Join a hiring team'
          : intent === 'apply'
            ? 'Sign in to apply'
            : intent === 'message'
              ? 'Sign in to message the team'
              : 'Give your scrolling a job.'}
      </h2>
      <p>
        {invite
          ? 'Sign in or create your account to check the company, recruiter role and invitation before joining.'
          : intent
            ? 'We’ll bring you back to this role after sign-in. You’ll review what to share before sending anything. Guest saves won’t transfer.'
            : database
              ? 'Sign in to pick up where you left off. Guest activity stays in this tab and isn’t transferred.'
              : 'Account sync needs a database connection. Changes in this preview last only until you reload or switch accounts.'}
      </p>
      <SignInButton mode="modal">
        <button className="btn ink">
          Sign in <ArrowUpRight />
        </button>
      </SignInButton>
      <SignUpButton mode="modal">
        <button className="btn">Create account</button>
      </SignUpButton>
    </div>
  )
}
function SignedWorkspace(props: Props) {
  const auth = useAuth()
  const userId = auth.isLoaded ? auth.userId : props.initialUser
  return <Shell {...props} key={userId || 'guest'} userId={userId || null} />
}
export default function Workspace(props: Props) {
  return props.clerk ? <SignedWorkspace {...props} /> : <Shell {...props} userId={null} />
}
function Shell({ userId, clerk, database }: Props & { userId: string | null }) {
  const { state, change, status, warning, retry, dismiss, reload } = useAccount(userId, database)
  const [page, setPage] = useState<Page>('Discover')
  const [popup, open] = useState<Popup | null>(null)
  const sounds = useSounds(popup === 'Job details')
  const signed = !!userId && database
  const [setup, setSetup] = useState<SetupData | null>(null)
  const [setupOpen, editSetup] = useState(false)
  const [teams, setTeams] = useState<Team[]>([])
  const [reviewer, setReviewer] = useState(false)
  const [team, setTeam] = useState<Team | null>(null)
  const [initialThreadId, selectThread] = useState<string>()
  const [contacts, setContacts] = useState<Contacts | null>(null)
  const [contactError, setContactError] = useState(false)
  const [refreshContacts, requestContacts] = useState(0)
  const [contact, setContact] = useState<Contact | null>(null)
  const [invite, setInvite] = useState('')
  const handoff = useRef('')
  const [guestIntent, setGuestIntent] = useState<Intent>()
  const [attempt, loadAgain] = useState(0)
  const [unavailable, setUnavailable] = useState(false)
  const [direct, setDirect] = useState(false)
  const inHiring = page === 'Hiring' || !!team
  const unread = useUnread(
    signed && setup && !setupOpen && (!inHiring || team) ? userId : null,
    team?.id,
  )
  const [target, setTarget] = useState<Job | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [sources, setSources] = useState<Source[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState(false)
  const [recent, setRecent] = useState(false)
  const [undo, setUndo] = useState<Job[]>([])
  const [front, pin] = useState('')
  const [phase, setPhase] = useState(0)
  const [search, setSearch] = useState('')
  const [lastAction, setLastAction] = useState('')
  const signal = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function forgetInvite() {
    handoff.current = ''
    setInvite('')
    try {
      sessionStorage.removeItem('aj-join')
    } catch {}
    if (/^#(?:invite=|join)/.test(location.hash)) history.replaceState(null, '', location.pathname)
  }
  useEffect(() => {
    // Invitation secrets never become a pathname, query string or a Clerk
    // redirect URL. Hold one briefly in this tab across the sign-in redirect.
    function invitation() {
      let token = location.hash.match(/^#invite=([A-Za-z0-9_-]{43})$/)?.[1] || ''
      if (token) {
        try {
          sessionStorage.setItem('aj-join', JSON.stringify({ token, until: Date.now() + 900000 }))
          history.replaceState(null, '', '/#join')
        } catch {}
      } else if (location.hash === '#join' || signed) {
        try {
          const pending = JSON.parse(sessionStorage.getItem('aj-join') || 'null')
          if (pending?.until > Date.now() && /^[A-Za-z0-9_-]{43}$/.test(pending.token))
            token = pending.token
          else sessionStorage.removeItem('aj-join')
        } catch {}
      }
      if (!token && location.hash === '#join') token = handoff.current
      if (token && clerk && database) {
        try {
          sessionStorage.removeItem('aj-intent')
        } catch {}
        handoff.current = token
        setInvite(token)
        if (!signed) open('Account')
        else {
          try {
            sessionStorage.removeItem('aj-join')
          } catch {}
          setTeam(null)
          setContact(null)
          editSetup(false)
          navigate('Hiring')
        }
      }
      return token
    }
    const token = invitation()
    window.addEventListener('hashchange', invitation)
    const guard = new AbortController()
    if (signed) {
      setUnavailable(false)
      Promise.all([
        fetchSetup(guard.signal),
        network<{ teams: Team[]; reviewer?: boolean }>(userId, { kind: 'teams' }, guard.signal),
      ])
        .then(([data, result]) => {
          if (guard.signal.aborted) return
          setSetup(data)
          setTeams(result.teams)
          setReviewer(!!result.reviewer)
          if (token || handoff.current) return
          if (
            data.shouldOnboard &&
            data.step === 0 &&
            result.teams.length &&
            !location.hash.startsWith('#opening=')
          ) {
            setTeam(result.teams[0])
            setPage('Hiring')
          } else if (data.shouldOnboard) editSetup(true)
        })
        .catch(() => {
          if (!guard.signal.aborted) setUnavailable(true)
        })
    }
    return () => {
      guard.abort()
      window.removeEventListener('hashchange', invitation)
    }
  }, [userId, attempt, signed])
  async function fetchSetup(signal?: AbortSignal): Promise<SetupData> {
    const res = await fetch('/api/setup', { cache: 'no-store', signal })
    if (!res.ok) throw Error()
    const result = await res.json()
    if (result.userId !== userId) throw Error()
    return result.setup
  }
  async function reviewSetup() {
    if (status !== 'ready') return
    try {
      const data = await fetchSetup()
      setSetup(data)
      editSetup(true)
      window.scrollTo(0, 0)
    } catch {
      notify('Couldn’t load your setup. Try again.')
    }
  }
  function personal() {
    forgetInvite()
    setTeam(null)
    setContact(null)
    navigate('Discover')
    if (setup?.shouldOnboard) editSetup(true)
    void load()
  }
  function hiring(t: Team | null) {
    forgetInvite()
    setContact(null)
    editSetup(false)
    setTeam(t)
    if (t) setTeams((old) => [...old.filter((x) => x.id !== t.id), t])
    navigate('Hiring')
  }
  async function switcher() {
    if (!signed) {
      if (clerk) open('Account')
      return
    }
    open('Workspaces')
    try {
      const data = await network<{ teams: Team[]; reviewer?: boolean }>(userId, { kind: 'teams' })
      setTeams(data.teams)
    } catch {
      notify('Couldn’t update your workspaces. Try again.')
    }
  }
  async function load() {
    signal.current?.abort()
    const controller = new AbortController()
    signal.current = controller
    setLoading(true)
    try {
      const response = await fetch('/api/jobs', { signal: controller.signal })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (!controller.signal.aborted) {
        setJobs(data.jobs)
        setSources(data.sources)
        setFailure(false)
      }
    } catch {
      if (!controller.signal.aborted) setFailure(true)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  useEffect(() => {
    void load()
    const id = setInterval(() => {
      if (!document.hidden) void load()
    }, 1800000)
    const onVisible = () => {
      if (!document.hidden) {
        void load()
        requestContacts((n) => n + 1)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      signal.current?.abort()
      document.removeEventListener('visibilitychange', onVisible)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])
  useEffect(() => {
    if (warning && status === 'ready') {
      setUndo([])
      pin('')
    }
  }, [warning, status])
  const byId = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs])
  const sourceFor = (job: Job) =>
    sources.find((s) =>
      job.teamId ? s.source === 'Anti-Jobster' : s.company === job.company && s.source === job.source,
    )
  const directJobs = useMemo(
    () => jobs.filter((j) => j.teamId && !teams.some((t) => t.id === j.teamId)),
    [jobs, teams],
  )
  const ownPostTeams = useMemo(
    () => teams.filter((t) => jobs.some((j) => j.teamId === t.id)),
    [teams, jobs],
  )
  const needContacts = !!(
    directJobs.length ||
    target?.teamId ||
    state.decisions.some((d) => d.snapshot?.teamId) ||
    state.applications.some((a) => a.snapshot.teamId)
  )
  useEffect(() => {
    if (!signed || !needContacts || popup === 'Apply to company' || page === 'Inbox' || inHiring) return
    const controller = new AbortController()
    setContactError(false)
    network<Contacts>(userId, { kind: 'myContacts' }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setContacts(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setContactError(true)
      })
    return () => controller.abort()
  }, [userId, signed, page, inHiring, needContacts, refreshContacts, popup === 'Apply to company'])
  useEffect(() => {
    if (loading || page !== 'Discover' || setupOpen || (signed && !setup) || invite) return
    let id = location.hash.match(/^#opening=(native-[0-9a-f-]{36})$/)?.[1]
    let intent: Intent | undefined
    if (signed)
      try {
        const data = JSON.parse(sessionStorage.getItem('aj-intent') || 'null')
        if (
          data?.until > Date.now() &&
          (!id || id === data.jobId) &&
          /^native-[0-9a-f-]{36}$/.test(data.jobId) &&
          ['apply', 'message'].includes(data.intent)
        ) {
          id = data.jobId
          intent = data.intent
        }
      } catch {}
    if (!id || (!signed && popup === 'Account')) return
    const item = byId.get(id)
    if (signed && item && intent && !contacts && !contactError && needContacts) return
    if (signed)
      try {
        sessionStorage.removeItem('aj-intent')
      } catch {}
    history.replaceState(null, '', location.pathname)
    if (!item) notify('That posting isn’t available right now.')
    else if (
      intent &&
      contacts &&
      !teams.some((t) => t.id === item.teamId) &&
      !contacts.muted.includes(item.teamId!) &&
      !contactError
    )
      interact(item, intent)
    else view(item)
  }, [loading, page, setupOpen, setup, signed, byId, invite, contacts, contactError, needContacts])
  const ranked = useMemo(() => {
    const now = Date.now()
    const list = recent
      ? jobs.filter((j) => {
          const age = now - Date.parse(j.posted || '')
          return age >= 0 && age < 604800000 && sourceFor(j)?.status === 'live'
        })
      : jobs
    return rankJobs(direct ? list.filter((j) => !!j.teamId) : list, state, setup)
  }, [jobs, state, recent, sources, direct, setup])
  const current = ranked.find((r) => r.job.id === front) || ranked[0]
  const job = current?.job
  const motion = useDeckMotion(page === 'Discover' && !setupOpen, state.revision)
  const next = ranked[0] === current ? ranked[1] : ranked[0]
  const saved = state.decisions
    .filter((d) => d.choice === 'save')
    .map((d) => byId.get(d.jobId) || d.snapshot)
    .filter((j): j is Job => !!j)
  const applications = state.applications
  const tracked = applications.find((a) => a.jobId === target?.id)
  const isSaved = !!target && saved.some((j) => j.id === target.id)
  const ready = status !== 'loading' && status !== 'failed'
  const f = state.filters
  const count = [f.location, f.query, f.hasSalary, f.modes.length, f.types.length, f.exclude].filter(
    Boolean,
  ).length
  const partial = failure || sources.some((s) => s.status !== 'live')
  function notify(s: string) {
    setMessage(s)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(''), 2100)
  }
  function navigate(p: Page) {
    selectThread(undefined)
    if (p === 'Inbox') setContacts(null)
    open(null)
    setPage(p)
    setContact(null)
    setSearch('')
    setMessage('')
    window.scrollTo(0, 0)
  }
  function browseDirect() {
    navigate('Discover')
    if (directJobs.length) open('Direct jobs')
    else {
      setDirect(false)
      setRecent(false)
    }
    void load()
  }
  function inbox(id?: string) {
    navigate('Inbox')
    selectThread(id)
    setContacts(null)
  }
  function interact(j: Job, intent: Intent) {
    if (!signed) {
      if (!clerk || !database) {
        notify('Sign-in is unavailable.')
        return
      }
      try {
        sessionStorage.setItem(
          'aj-intent',
          JSON.stringify({ jobId: j.id, intent, until: Date.now() + 900000 }),
        )
      } catch {}
      setGuestIntent(intent)
      history.replaceState(null, '', '/#opening=' + j.id)
      open('Account')
      return
    }
    const chat = contacts?.chats.find((c) => c.jobId === j.id)
    if (intent === 'apply' && !chat?.appliedAt) {
      setTarget(j)
      open('Apply to company')
      return
    }
    inbox(chat?.id)
    if (!chat) setContact({ jobId: j.id, title: j.title, company: j.company, verified: j.verified })
  }
  function directActions(j: Job, details = false) {
    if (!j.teamId) return null
    const own = teams.find((t) => t.id === j.teamId)
    const chat = contacts?.chats.find((c) => c.jobId === j.id)
    const blocked = chat?.blocked || contacts?.muted.includes(j.teamId)
    const active = byId.has(j.id) && !failure && sourceFor(j)?.status === 'live'
    if (own)
      return (
        <>
          <small>Your hiring team</small>
          <button
            className="btn yellow"
            onClick={() => {
              setTeam(own)
              inbox()
            }}
          >
            <MessagesSquare />
            Team inbox
          </button>
        </>
      )
    if (!signed && (!clerk || !database)) return <small>Sign-in is unavailable in this preview.</small>
    if (signed && contactError)
      return (
        <button className="btn" onClick={() => requestContacts((n) => n + 1)}>
          Retry chat status
        </button>
      )
    if (!active || blocked)
      return (
        <>
          <small>
            {blocked
              ? 'Company blocked'
              : failure || sourceFor(j)?.status !== 'live'
                ? 'Availability unknown'
                : 'Opening closed'}
          </small>
          {(chat || blocked) && (
            <button className="btn" onClick={() => inbox(chat?.id)}>
              {chat ? 'Open chat' : 'Open inbox'}
            </button>
          )}
        </>
      )
    return (
      <>
        <button disabled={signed && !contacts} className="btn" onClick={() => interact(j, 'message')}>
          <MessagesSquare />
          {details ? 'Message team' : chat ? 'Open chat' : 'Message'}
        </button>
        {chat?.appliedAt ? (
          <small>Application submitted</small>
        ) : (
          <button
            disabled={signed && (!contacts || status !== 'ready')}
            className="btn yellow"
            onClick={() => interact(j, 'apply')}
          >
            Apply <ArrowUpRight />
          </button>
        )}
      </>
    )
  }
  function view(j: Job) {
    if (j.teamId) requestContacts((n) => n + 1)
    setTarget(j)
    open('Job details')
  }
  function apply(c: Change, j?: Job) {
    if (!ready || !change(c, j)) return false
    open(null)
    return true
  }
  function choose(save: boolean) {
    if (!job || !ready || motion.committed.current || motion.card.current?.dataset.id !== job.id) return
    if (!apply({ kind: 'choose', jobId: job.id, choice: save ? 'save' : 'pass' }, job)) return
    sounds.play(save ? 'save' : 'pass')
    motion.leave(save)
    // Keep the already-prepared second card in place while learning reorders the tail.
    pin(next?.job.id || '')
    setPhase((p) => p + 1)
    setUndo((old) => [job, ...old].slice(0, 100))
    setLastAction((save ? 'Saved ' : 'Passed ') + job.title + ' at ' + job.company)
  }
  function reverse() {
    const prev = undo[0]
    if (!prev || !ready || motion.committed.current) return
    if (!apply({ kind: 'choose', jobId: prev.id, choice: 'clear' })) return
    pin(prev.id)
    motion.undo()
    setPhase((p) => Math.max(0, p - 1))
    setUndo(undo.slice(1))
    setLastAction('Undid last swipe')
    return true
  }
  function toggle() {
    if (!target || !ready) return
    if (!isSaved && target.id === job?.id && page === 'Discover') {
      choose(true)
      return
    }
    if (!apply({ kind: 'choose', jobId: target.id, choice: isSaved ? 'clear' : 'save' }, target)) return
    sounds.play(isSaved ? 'tap' : 'save')
    setUndo((items) => items.filter((j) => j.id !== target.id))
    notify(isSaved ? 'Removed from saved jobs' : 'Saved job')
  }
  function filters(filters: Filters) {
    if (apply({ kind: 'filters', filters })) {
      pin('')
      setUndo([])
      setRecent(false)
      setDirect(false)
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        page !== 'Discover' ||
        setupOpen ||
        (signed && !setup) ||
        popup ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.repeat ||
        document.querySelector('[role=dialog],dialog[open],.cl-modalBackdrop') ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as Element)?.tagName)
      )
        return
      if (e.key === 'ArrowRight') choose(true)
      else if (e.key === 'ArrowLeft') choose(false)
      else if (e.key === 'ArrowUp' && job) {
        sounds.play('tap')
        view(job)
      } else if (e.key.toLowerCase() === 'z') {
        if (reverse()) sounds.play('tap')
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function jobRow(j: Job) {
    const app = applications.find((a) => a.jobId === j.id)
    const missing = sourceFor(j)?.status !== 'live' || failure
    const stale = missing ? 'Availability unknown' : !byId.has(j.id) ? 'No longer listed' : ''
    return (
      <article className="row" key={j.id}>
        <button className="rowPrimary" onClick={() => view(j)}>
          <Logo company={j.company} direct={!!j.teamId} />
          <div>
            <h3>{j.title}</h3>
            <span>
              {j.company} · {j.location}
              {j.teamId ? (j.verified ? ' · Verified company' : ' · Unverified company') : ''}
            </span>
            {stale && <small>{stale}</small>}
          </div>
          <ChevronRight />
        </button>
        {j.teamId && <div className="rowContact">{directActions(j)}</div>}
        <div className="rowActions">
          {app && <span className="status">{app.stage}</span>}
          {page === 'Applications' && app && (
            <small>Logged {new Date(app.createdAt).toLocaleDateString()}</small>
          )}
          <button
            className="textBtn"
            onClick={() => {
              setTarget(j)
              open(app ? 'Update application' : 'Log application')
            }}
          >
            {app ? 'Update' : 'Log application'} <ArrowUpRight />
          </button>
        </div>
        {page === 'Applications' && app?.notes && <p className="rowNotes">{app.notes}</p>}
      </article>
    )
  }
  const hiringPages = [
    ['Hiring', Building2],
    ['Inbox', MessagesSquare],
  ] as const
  const nav = (
    <nav aria-label="Main" className={signed ? 'signedNav' : ''}>
      {(inHiring
        ? hiringPages.filter(([name]) => name !== 'Inbox' || !!team)
        : pages.filter(([name]) => name !== 'Inbox' || signed)
      ).map(([name, Icon]) => (
        <button
          key={name}
          onClick={() => navigate(name)}
          aria-current={page === name ? 'page' : undefined}
        >
          <Icon />
          <span>{name}</span>
          {name === 'Inbox' && unread > 0 && (
            <b aria-label={unread + ' unread conversations'}>{unread}</b>
          )}
          {name === 'Saved' && saved.length > 0 && <b>{saved.length}</b>}
        </button>
      ))}
    </nav>
  )
  const guest = !userId || !database
  const guestLabel = userId ? 'No sync' : 'Guest mode'
  const toolButtons = (
    <>
      <button
        className="btn undo"
        aria-label="Undo last swipe"
        title="Undo last swipe (Z)"
        onClick={reverse}
        disabled={!undo.length || !ready}
      >
        <RotateCcw />
        <span>Undo</span>
      </button>
      <button
        className={'btn filters' + (count ? ' active' : '')}
        onClick={() => open('Filters')}
        aria-label="Filters"
      >
        <SlidersHorizontal />
        <span>Filters</span>
        {count > 0 && <b>{count}</b>}
      </button>
    </>
  )
  const feeds = (
    <button className="live" onClick={() => open('Job sources')}>
      <i className={partial ? 'warn' : ''} />
      {loading && !jobs.length
        ? 'Checking jobs'
        : partial
          ? 'Feed status'
          : jobs.length.toLocaleString('en-US') + ' live jobs'}
      <ChevronDown />
    </button>
  )
  const account = userId ? (
    <div className="user">
      <UserButton />{' '}
      <span role="status">
        {status === 'busy'
          ? 'Syncing…'
          : status === 'failed'
            ? 'Sync paused'
            : database
              ? 'My account'
              : 'No sync'}
      </span>
    </div>
  ) : clerk ? (
    <button className="btn ink" onClick={() => open('Account')}>
      Sign in <ArrowUpRight />
    </button>
  ) : null
  if (signed && !setup)
    return (
      <div className="workspace gate" {...sounds.events}>
        <Brand />
        {unavailable ? (
          <>
            <h2>Couldn’t open your workspace</h2>
            <p>Your saved jobs and messages are still private.</p>
            <button className="btn yellow" onClick={() => loadAgain((n) => n + 1)}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Getting your workspace ready…</p>
        )}
        <UserButton />
      </div>
    )
  if (signed && setup && setupOpen)
    return (
      <div {...sounds.events}>
        <Setup
          userId={userId}
          initial={setup}
          accountSlot={<UserButton />}
          onDraft={setSetup}
          onHire={() => hiring(teams[0] || null)}
          onCancel={() => editSetup(false)}
          onComplete={(data, choice) => {
            if (choice)
              void network(userId, { kind: 'setVisibility', enabled: true, ...choice }).catch(() =>
                notify('Sharing couldn’t be confirmed. Check your card in Profile.'),
              )
            setSetup(data)
            editSetup(false)
            pin('')
            setUndo([])
            void reload()
            navigate('Discover')
          }}
        />
      </div>
    )
  const list = page === 'Saved' ? saved : applications.map((a) => byId.get(a.jobId) || a.snapshot)
  return (
    <div className="workspace" {...sounds.events}>
      <aside>
        <Brand />
        {signed && <WorkspaceSwitch team={team} hiring={inHiring} onOpen={switcher} />}
        {reviewer && (
          <a href="/review" className="textBtn reviewNav">
            Company review
          </a>
        )}
        {nav}
        {inHiring ? (
          <section className="recents">
            <h3>Hiring as</h3>
            <strong className="teamName">{team?.name || 'New team'}</strong>
            <small>
              {team
                ? team.role === 'owner'
                  ? 'Company owner'
                  : 'Recruiter'
                : 'Create or join a company'}
            </small>
            {team && (
              <button className="textBtn" onClick={switcher}>
                <Plus /> Add a company
              </button>
            )}
          </section>
        ) : (
          <section className="recents">
            <h3>Recent saves</h3>
            {!saved.length ? (
              <div className="noSaves">
                <div className="noteHeart">
                  <Heart />
                </div>
                <p>Swipe right on a job to keep it here.</p>
              </div>
            ) : (
              saved.slice(0, 4).map((j) => (
                <button key={j.id} className="mini" onClick={() => view(j)}>
                  <Logo company={j.company} direct={!!j.teamId} />
                  <div>
                    <strong>
                      {j.teamId ? (j.verified ? 'Verified · ' : 'Unverified · ') : ''}
                      {j.company}
                    </strong>
                    <small>{j.title}</small>
                  </div>
                </button>
              ))
            )}
          </section>
        )}
        <div className="account">
          {guest && (
            <>
              <strong>{guestLabel}</strong>
              <small>Changes last until reload.</small>
            </>
          )}
          {account}
          <a className="privacyLink" href="/privacy" target="_blank" rel="noopener">
            Privacy policy
          </a>
        </div>
      </aside>
      <main>
        <header className="soundHeader">
          {signed ? <WorkspaceSwitch team={team} hiring={inHiring} onOpen={switcher} /> : <Brand />}
          <h1>
            {page}
            {page === 'Discover' && (
              <svg
                aria-hidden
                viewBox="0 0 32 30"
                width="30"
                height="29"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="3.1"
              >
                <path d="M5 13l4-10m4 15L25 7M16 25l11-1" />
              </svg>
            )}
          </h1>
          <div className="tools">
            {!inHiring && page !== 'Inbox' && feeds}
            <button
              type="button"
              className="soundSwitch"
              aria-label="Sound effects"
              aria-pressed={sounds.enabled}
              title={
                !sounds.available
                  ? 'Sound unavailable'
                  : sounds.enabled
                    ? 'Mute sounds'
                    : 'Enable sounds'
              }
              disabled={!sounds.available}
              data-own-cue
              onClick={sounds.toggle}
            >
              {sounds.enabled ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
            </button>
            {page === 'Discover' && toolButtons}
            {page !== 'Discover' && <div className="mobileAccount">{account}</div>}
          </div>
        </header>
        {warning && (
          <div role="alert" className="alert">
            {warning}{' '}
            <button className="textBtn" onClick={status === 'failed' ? retry : dismiss}>
              {status === 'failed' ? 'Retry' : 'Dismiss'}
            </button>
          </div>
        )}
        {userId && !database && (
          <div className="alert">Shared storage isn’t configured. Changes last until reload.</div>
        )}
        {page === 'Hiring' && signed ? (
          <Hiring
            key={team?.id || invite || 'new'}
            userId={userId}
            team={team}
            inviteToken={invite || undefined}
            onTeam={hiring}
            onInbox={inbox}
            onPersonal={personal}
          />
        ) : page === 'Inbox' && signed ? (
          <Inbox
            key={team?.id || contact?.jobId || 'personal'}
            userId={userId}
            team={team || undefined}
            contact={contact}
            initialThreadId={initialThreadId}
            onDiscover={browseDirect}
            directCount={directJobs.length}
            onTeamInbox={
              !team && ownPostTeams.length === 1
                ? () => {
                    setTeam(ownPostTeams[0])
                    inbox()
                  }
                : undefined
            }
            onExit={() => navigate(team ? 'Hiring' : 'Discover')}
          />
        ) : page === 'Discover' ? (
          <section className="discover">
            <div className="deck">
              <div className="subtitle">
                <h2>Discover</h2>
                {feeds}
              </div>
              {(!jobs.length && loading) || status === 'loading' ? (
                <div className="panel empty">
                  <Sparkles className="bounce" />
                  <h2>Finding jobs…</h2>
                </div>
              ) : job ? (
                <>
                  <div className="stack">
                    <Hint />
                    <Hint right />
                    <div className="behind one" />
                    <div className="behind two" />
                    <DeckCard
                      key={job.id}
                      card={motion.card}
                      job={job}
                      signal={current.reasons}
                      index={phase}
                      choose={choose}
                      actions={directActions(job)}
                      details={() => {
                        sounds.play('tap')
                        view(job)
                      }}
                    />
                    <div className="sr" aria-live="polite">
                      {lastAction}. {job.title} at {job.company}
                    </div>
                  </div>
                  <div className="actions">
                    <button
                      className="btn pass"
                      data-own-cue
                      onClick={() => choose(false)}
                      disabled={!ready}
                      aria-keyshortcuts="ArrowLeft"
                    >
                      <X />
                      Pass
                    </button>
                    <button
                      className="btn details"
                      onClick={() => view(job)}
                      aria-keyshortcuts="ArrowUp"
                    >
                      <Expand />
                      Details
                    </button>
                    <button
                      className="btn save"
                      data-own-cue
                      onClick={() => choose(true)}
                      disabled={!ready}
                      aria-keyshortcuts="ArrowRight"
                    >
                      <Heart />
                      Save
                    </button>
                    <kbd>
                      <ArrowLeft />
                    </kbd>
                    <kbd>
                      <ArrowUp />
                    </kbd>
                    <kbd>
                      <ArrowRight />
                    </kbd>
                  </div>
                </>
              ) : (
                <div className="panel empty">
                  <Sparkles />
                  <h2>
                    {!jobs.length
                      ? 'Feeds are unavailable'
                      : count || recent || direct
                        ? 'No more jobs in this view'
                        : 'You’re caught up!'}
                  </h2>
                  <p>
                    {!jobs.length
                      ? 'We couldn’t load any listings. Check job sources or try again.'
                      : direct && !directJobs.length
                        ? 'No other companies have open jobs here right now.'
                        : count || recent || direct
                          ? 'Try a different search or relax a filter.'
                          : 'You’ve reviewed the available jobs. Check your saves or come back for new listings.'}
                  </p>
                  {direct && !!directJobs.length && (
                    <button className="btn" onClick={browseDirect}>
                      Browse all direct jobs
                    </button>
                  )}
                  {count || recent || direct ? (
                    <button
                      className="btn yellow"
                      onClick={() => filters({ ...defaultFilters, learn: f.learn })}
                    >
                      Show all unseen jobs
                    </button>
                  ) : (
                    <>
                      <button className="btn" onClick={load} disabled={loading}>
                        <RefreshCw />
                        Refresh
                      </button>
                      {!!saved.length && (
                        <button className="btn yellow" onClick={() => navigate('Saved')}>
                          Review saves
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
              <div className="discoveryTools">
                <button
                  aria-pressed={recent}
                  onClick={() => {
                    setRecent(!recent)
                    pin('')
                    setUndo([])
                  }}
                >
                  Recent only · 7 days
                </button>
                {(direct || jobs.some((j) => j.teamId)) && (
                  <button
                    aria-pressed={direct}
                    onClick={() => {
                      setDirect(!direct)
                      pin('')
                      setUndo([])
                    }}
                  >
                    Direct posts
                  </button>
                )}
                {guest && (
                  <button className="guestNote" onClick={() => navigate('Profile')}>
                    {guestLabel}
                  </button>
                )}
              </div>
            </div>
          </section>
        ) : (
          <div className="mainList">
            <h1>{page}</h1>
            {page === 'Profile' ? (
              <>
                {guest && (
                  <p className="notice">
                    {guestLabel}. Changes last until reload.{' '}
                    {!database ? 'Shared storage isn’t configured.' : ''}
                  </p>
                )}
                {signed && (
                  <div className="profileLinks">
                    {reviewer && (
                      <a href="/review" className="btn yellow">
                        Company review
                      </a>
                    )}
                    <button onClick={reviewSetup} disabled={status !== 'ready'}>
                      <Sparkles />
                      <span>
                        {setup?.completed ? 'Edit job preferences' : 'Finish your setup'}
                        <small>Goals, experience and work preferences</small>
                      </span>
                      <ChevronRight />
                    </button>
                    <button onClick={switcher}>
                      <Building2 />
                      <span>
                        Hiring workspace<small>Manage a company or join a team</small>
                      </span>
                      <ChevronRight />
                    </button>
                  </div>
                )}
                {guest && clerk && (
                  <button className="btn" onClick={() => open('Account')}>
                    <Building2 /> Sign in to hire or join a company
                  </button>
                )}
                {signed && (
                  <Visibility
                    userId={userId}
                    headline={state.profile.headline}
                    skills={state.profile.skills}
                  />
                )}
                <ProfileForm
                  key={JSON.stringify(state.profile)}
                  initial={state.profile}
                  submit={(profile) => {
                    if (apply({ kind: 'profile', profile })) {
                      pin('')
                      setUndo([])
                      notify('Profile updated')
                    }
                  }}
                  filters={f}
                  openFilters={() => open('Filters')}
                  count={state.decisions.filter((d) => d.choice === 'pass').length}
                  reset={() => open('Review passes')}
                  learn={() => {
                    if (change({ kind: 'filters', filters: { ...f, learn: !f.learn } })) pin('')
                  }}
                />
                <button className="textBtn" onClick={() => open('Job sources')}>
                  Job sources <ChevronRight />
                </button>
              </>
            ) : (
              <>
                <div className="listHead">
                  <div>
                    <h2>{page === 'Saved' ? 'Your shortlist' : 'Application tracker'}</h2>
                    <p>
                      {page === 'Saved'
                        ? 'Your saves are private. Open a role to contact a participating team or visit the employer’s site.'
                        : 'Track what you’ve submitted, interviews and next steps.'}
                    </p>
                  </div>
                </div>
                {!!list.length && (
                  <input
                    type="search"
                    placeholder="Search role or company"
                    aria-label="Search role or company"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                )}
                {list.length ? (
                  list
                    .filter((j) =>
                      (j.title + ' ' + j.company).toLowerCase().includes(search.toLowerCase()),
                    )
                    .map(jobRow)
                ) : (
                  <div className="panel empty">
                    {page === 'Saved' ? <Heart /> : <BriefcaseBusiness />}
                    <h2>{page === 'Saved' ? 'No saved jobs yet' : 'No applications logged'}</h2>
                    <p>
                      {page === 'Saved'
                        ? 'Save a role to compare options or come back to it later.'
                        : 'Use “Log application” on a saved job or in job details.'}
                    </p>
                    <button
                      className="btn yellow"
                      onClick={() =>
                        navigate(page === 'Applications' && saved.length ? 'Saved' : 'Discover')
                      }
                    >
                      {page === 'Applications' && saved.length ? 'View saved jobs' : 'Discover jobs'}
                      <ArrowRight />
                    </button>
                  </div>
                )}
                {list.length > 0 &&
                  !list.some((j) =>
                    (j.title + ' ' + j.company).toLowerCase().includes(search.toLowerCase()),
                  ) && <p>No results for this search.</p>}
              </>
            )}
          </div>
        )}
        <a className="privacyLink mobilePolicy" href="/privacy" target="_blank" rel="noopener">
          Privacy policy
        </a>
      </main>
      {message && (
        <div role="status" className="toast">
          <Check />
          {message}
        </div>
      )}
      {popup && (
        <Modal
          key={popup}
          title={popup}
          close={() => {
            if (popup === 'Account' && (invite || location.hash.startsWith('#opening='))) {
              forgetInvite()
              setGuestIntent(undefined)
              try {
                sessionStorage.removeItem('aj-intent')
              } catch {}
              history.replaceState(null, '', '/')
            }
            open(null)
          }}
        >
          {popup === 'Workspaces' && (
            <div className="fields workspaceChoices">
              <button className="btn" onClick={personal}>
                <UserRound /> Personal workspace
              </button>
              {teams.map((t) => (
                <button className="btn" key={t.id} onClick={() => hiring(t)}>
                  <Building2 />
                  <span>
                    {t.name}
                    <small>{t.role === 'owner' ? 'Company owner' : 'Recruiter'}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              <button className="btn yellow" onClick={() => hiring(null)}>
                <Plus /> Create or join a company
              </button>
            </div>
          )}
          {popup === 'Account' && (
            <div
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('button')) {
                  setGuestIntent(undefined)
                  open(null)
                }
              }}
            >
              <Account database={database} invite={!!invite} intent={guestIntent} />
            </div>
          )}
          {popup === 'Filters' && <FilterForm initial={f} apply={filters} />}
          {popup === 'Job sources' && <FeedInfo sources={sources} refresh={load} loading={loading} />}
          {popup === 'Direct jobs' && (
            <div className="fields directDirectory">
              <p>
                These companies posted directly on Anti-Jobster. Open a role to message its team or
                apply. Your saves stay private.
              </p>
              {!directJobs.length && <p>No other companies are hiring here right now.</p>}
              {directJobs.map((j) => (
                <button key={j.id} className="rowPrimary" onClick={() => view(j)}>
                  <Logo company={j.company} direct />
                  <div>
                    <strong>{j.title}</strong>
                    <span>
                      {j.company} · {j.location} · {j.verified ? 'Verified' : 'Unverified'}
                    </span>
                  </div>
                  <ChevronRight />
                </button>
              ))}
            </div>
          )}
          {popup === 'Apply to company' && target && signed && (
            <Apply
              job={target}
              userId={userId}
              alias={contacts?.chats.find((c) => c.jobId === target.id)?.alias}
              onClose={() => view(target)}
              onSent={(id) => {
                void reload()
                inbox(id)
              }}
            />
          )}
          {popup === 'Job details' && target && (
            <Details
              job={target}
              saved={isSaved}
              available={byId.has(target.id)}
              source={failure ? undefined : sourceFor(target)}
              toggle={toggle}
              owned={teams.some((t) => t.id === target.teamId)}
              actions={directActions(target, true)}
              browseDirect={directJobs.length ? browseDirect : undefined}
              app={tracked}
              signal={ranked.find((r) => r.job.id === target.id)?.reasons || []}
              track={() => open(tracked ? 'Update application' : 'Log application')}
            />
          )}
          {(popup === 'Log application' || popup === 'Update application') && target && (
            <Tracking
              job={target}
              app={tracked}
              submit={(stage, notes) => {
                if (apply({ kind: 'track', stage, notes, jobId: target.id }, target)) {
                  setUndo((old) => old.filter((j) => j.id !== target.id))
                  notify(stage === 'clear' ? 'Removed from tracker' : 'Application updated')
                }
              }}
            />
          )}
          {popup === 'Review passes' && (
            <div className="fields">
              <p>
                Clear previous passes and the preferences learned from them? Saved jobs and applications
                stay in place.
              </p>
              <button
                className="btn yellow"
                onClick={() => {
                  if (apply({ kind: 'resetPasses' })) {
                    setUndo([])
                    pin('')
                    navigate('Discover')
                  }
                }}
              >
                Clear passes
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}

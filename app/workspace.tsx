'use client'
import { useAuth, UserButton, SignInButton, SignUpButton } from '@clerk/nextjs'
import { useState, useEffect, useRef, useMemo, type PointerEvent as ReactPointerEvent } from 'react'
import {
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
import { rankJobs } from '../lib/rank'
import { defaultFilters, type Job, type Source, type Change, type Filters } from '../lib/types'
import { useAccount } from './useAccount'
import { useDeckMotion } from './useDeckMotion'
import { useSounds } from './sounds'
import { Hint, Sky, Logo } from './art'
import { Details, FeedInfo, FilterForm, Listing, Modal, ProfileForm, Tracking } from './panels'

type Page = 'Discover' | 'Saved' | 'Applications' | 'Profile'
type Popup =
  | 'Filters'
  | 'Job sources'
  | 'Job details'
  | 'Log application'
  | 'Update application'
  | 'Review passes'
  | 'Account'
type Props = { clerk: boolean; database: boolean; initialUser: string | null }
const pages = [
  ['Discover', Compass],
  ['Saved', Heart],
  ['Applications', BriefcaseBusiness],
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
  details,
}: {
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
      className="jobCard"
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
      <div className="stamp" aria-hidden="true" />
    </article>
  )
}
function Account({ database }: { database: boolean }) {
  return (
    <div className="fields">
      <h2>Give your scrolling a job.</h2>
      <p>
        {database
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
  const { state, change, status, warning, retry, dismiss } = useAccount(userId, database)
  const [page, setPage] = useState<Page>('Discover')
  const [popup, open] = useState<Popup | null>(null)
  const sounds = useSounds(popup === 'Job details')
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
      if (!document.hidden) void load()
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
  const sourceFor = (job: Job) => sources.find((s) => s.company === job.company)
  const ranked = useMemo(() => {
    const now = Date.now()
    const list = recent
      ? jobs.filter((j) => {
          const age = now - Date.parse(j.posted || '')
          return (
            age >= 0 &&
            age < 604800000 &&
            sources.some((s) => s.company === j.company && s.status === 'live')
          )
        })
      : jobs
    return rankJobs(list, state)
  }, [jobs, state, recent, sources])
  const current = ranked.find((r) => r.job.id === front) || ranked[0]
  const job = current?.job
  const motion = useDeckMotion(page === 'Discover', state.revision)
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
    open(null)
    setPage(p)
    setSearch('')
    setMessage('')
    window.scrollTo(0, 0)
  }
  function view(j: Job) {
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
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        page !== 'Discover' ||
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
          <Logo company={j.company} />
          <div>
            <h3>{j.title}</h3>
            <span>
              {j.company} · {j.location}
            </span>
            {stale && <small>{stale}</small>}
          </div>
          <ChevronRight />
        </button>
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
  const nav = (
    <nav aria-label="Main">
      {pages.map(([name, Icon]) => (
        <button
          key={name}
          onClick={() => navigate(name)}
          aria-current={page === name ? 'page' : undefined}
        >
          <Icon />
          <span>{name}</span>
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
  const list = page === 'Saved' ? saved : applications.map((a) => byId.get(a.jobId) || a.snapshot)
  return (
    <div className="workspace" {...sounds.events}>
      <aside>
        <Brand />
        {nav}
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
                <Logo company={j.company} />
                <div>
                  <strong>{j.company}</strong>
                  <small>{j.title}</small>
                </div>
              </button>
            ))
          )}
        </section>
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
          <Brand />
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
            {feeds}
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
        {page === 'Discover' ? (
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
                      : count || recent
                        ? 'No more jobs in this view'
                        : 'You’re caught up!'}
                  </h2>
                  <p>
                    {!jobs.length
                      ? 'We couldn’t load any listings. Check job sources or try again.'
                      : count || recent
                        ? 'Try a different search or relax a filter.'
                        : 'You’ve reviewed the available jobs. Check your saves or come back for new listings.'}
                  </p>
                  {count || recent ? (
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
                        ? 'A save is private. Apply on the employer’s website.'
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
        <Modal key={popup} title={popup} close={() => open(null)}>
          {popup === 'Account' && (
            <div
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('button')) open(null)
              }}
            >
              <Account database={database} />
            </div>
          )}
          {popup === 'Filters' && <FilterForm initial={f} apply={filters} />}
          {popup === 'Job sources' && <FeedInfo sources={sources} refresh={load} loading={loading} />}
          {popup === 'Job details' && target && (
            <Details
              job={target}
              saved={isSaved}
              available={byId.has(target.id)}
              source={failure ? undefined : sourceFor(target)}
              toggle={toggle}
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

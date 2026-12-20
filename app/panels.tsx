import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  BadgeCheck,
  ArrowUpRight,
  Moon,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  Clock3,
  Globe2,
  Heart,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { Logo } from './art'
import {
  defaultFilters,
  type Profile,
  type Source,
  type Job,
  type Filters,
  type Stage,
  type Application,
} from '../lib/types'
import { modes, types, stages, profileSchema } from '../lib/changes'
export function since(posted: string | null) {
  if (!posted) return ''
  const days = Math.floor((Date.now() - Date.parse(posted)) / 86400000)
  if (!Number.isFinite(days) || days < 0) return ''
  return days === 0
    ? 'Today'
    : days === 1
      ? '1 day ago'
      : days < 31
        ? days + ' days ago'
        : new Date(posted).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogBody">
        <div className="modalHead">
          <h2>{title}</h2>
          <button className="round" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function FilterForm({ initial, apply }: { initial: Filters; apply: (f: Filters) => void }) {
  const [f, set] = useState(initial)
  function chips(key: 'types' | 'modes', values: readonly string[]) {
    return (
      <div className="choices">
        {values.map((item) => (
          <button
            type="button"
            className="chip"
            key={item}
            aria-pressed={f[key].includes(item)}
            onClick={() => {
              const list = f[key]
              set({
                ...f,
                [key]: list.includes(item) ? list.filter((x) => x !== item) : [...list, item],
              })
            }}
          >
            {item}
          </button>
        ))}
      </div>
    )
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        apply({ ...f, query: f.query.trim(), location: f.location.trim(), exclude: f.exclude.trim() })
      }}
    >
      <div className="fields">
        <label>
          Role, skill or company
          <div className="inputIcon">
            <Search />
            <input
              placeholder="Search jobs"
              maxLength={120}
              value={f.query}
              onChange={(e) => set({ ...f, query: e.target.value })}
            />
          </div>
        </label>
        <label>
          Location
          <div className="inputIcon">
            <MapPin />
            <input
              placeholder="City, region or country"
              maxLength={120}
              value={f.location}
              onChange={(e) => set({ ...f, location: e.target.value })}
            />
          </div>
        </label>
        <fieldset>
          <legend>Work arrangement</legend>
          {chips('modes', modes)}
        </fieldset>
        <fieldset>
          <legend>Employment type</legend>
          {chips('types', types)}
        </fieldset>
        <label>
          Exclude keywords
          <input
            placeholder="Separate with commas"
            maxLength={240}
            value={f.exclude}
            onChange={(e) => set({ ...f, exclude: e.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={f.hasSalary}
            onChange={(e) => set({ ...f, hasSalary: e.target.checked })}
          />
          Only jobs with listed pay
        </label>
        <p className="muted">
          Selected filters hide listings with missing details. Remote jobs may still have location
          requirements.
        </p>
      </div>
      <div className="modalFoot">
        <button type="button" className="btn" onClick={() => set({ ...defaultFilters, learn: f.learn })}>
          Clear filters
        </button>
        <button className="btn yellow">
          Apply filters <Check />
        </button>
      </div>
    </form>
  )
}

export function ProfileForm({
  initial,
  submit,
  filters,
  openFilters,
  reset,
  count,
  learn,
}: {
  initial: Profile
  submit: (p: Profile) => void
  filters: Filters
  openFilters: () => void
  reset: () => void
  count: number
  learn: () => void
}) {
  const [title, setTitle] = useState(initial.headline)
  const [skills, setSkills] = useState(initial.skills.join(', '))
  const [error, setError] = useState('')
  return (
    <section className="panel settings">
      <form
        className="fields"
        onSubmit={(event) => {
          event.preventDefault()
          const valid = profileSchema.safeParse({
            headline: title,
            skills: [
              ...new Set(
                skills
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              ),
            ],
          })
          if (!valid.success) {
            setError('Use up to 24 skills of 50 characters each.')
            return
          }
          setError('')
          submit(valid.data)
        }}
      >
        <h2>What would you like to do?</h2>
        <p>
          Use your next role and transferable skills to shape your deck. Related fields can appear too.
        </p>
        <label>
          Target role
          <input
            maxLength={100}
            placeholder="e.g. Junior product designer"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Skills
          <textarea
            rows={3}
            value={skills}
            maxLength={1300}
            placeholder="Prototyping, customer service, research"
            onChange={(e) => setSkills(e.target.value)}
          />
        </label>
        <p className="muted">
          Separate skills with commas. Only your job preferences and activity inform recommendations.
        </p>
        {error && <p role="alert">{error}</p>}
        <button className="btn yellow">
          Save profile <Check />
        </button>
      </form>
      <div className="fields">
        <h2>Discovery preferences</h2>
        <button className="btn wide" onClick={openFilters}>
          <SlidersHorizontal /> Work, location & filters <ChevronRight />
        </button>
        <label className="check">
          <input type="checkbox" checked={filters.learn} onChange={learn} />
          Learn from saves, applications and passes
        </label>
        <p className="muted">
          Turn this off to use just your profile and filters. A pass has less influence than a save. Undo
          removes its influence.
        </p>
        <button className="btn" disabled={!count} onClick={reset}>
          <RotateCcw />
          Review passed jobs again ({count})
        </button>
      </div>
    </section>
  )
}
export function FeedInfo({
  sources,
  refresh,
  loading,
}: {
  sources: Source[]
  refresh: () => void
  loading: boolean
}) {
  return (
    <div className="fields">
      <p>
        Public employer boards and postings from self-registered companies. Listings refresh every 30
        minutes while you’re here. Some details are extracted from job descriptions and can be
        incomplete.
      </p>
      <div>
        {sources.map((s) => (
          <div className="sourceRow" key={s.company}>
            <div>
              <strong>{s.company}</strong>
              <small>
                {s.source} ·{' '}
                {s.status === 'offline' ? 'Unavailable' : s.status === 'cached' ? 'Cached' : 'Live'}
              </small>
            </div>
            <div>
              {s.count} roles<small>{s.time ? new Date(s.time).toLocaleString() : ''}</small>
            </div>
          </div>
        ))}
      </div>
      <button className="btn" disabled={loading} onClick={refresh}>
        <RotateCcw />
        Check feeds
      </button>
    </div>
  )
}
export function Tracking({
  app,
  job,
  submit,
}: {
  app?: Application
  job: Job
  submit: (s: Stage | 'clear', n: string) => void
}) {
  const [stage, setStage] = useState<Stage>(app?.stage || 'applied')
  const [notes, setNotes] = useState(app?.notes || '')
  const [remove, setRemove] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit(stage, notes)
      }}
    >
      <div className="fields">
        <div className="company">
          <Logo company={job.company} direct={!!job.teamId} />
          <div>
            <strong>{job.title}</strong>
            <small>{job.company}</small>
          </div>
        </div>
        <p>Log an application you’ve already submitted. This won’t contact the employer.</p>
        <label>
          Application status
          <select value={stage} onChange={(e) => setStage(e.target.value as Stage)}>
            {stages.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Notes & follow-up
          <textarea
            rows={4}
            maxLength={2000}
            placeholder="Who to follow up with, next steps…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
      </div>
      <div className="modalFoot">
        {app && (
          <button
            type="button"
            className="btn"
            onClick={() => (remove ? submit('clear', '') : setRemove(true))}
          >
            {remove ? 'Confirm removal' : 'Remove'}
          </button>
        )}
        <button className="btn yellow">
          {app ? 'Save changes' : 'Log application'} <Check />
        </button>
      </div>
    </form>
  )
}
export function Listing({
  job,
  detailed = false,
  signal = [],
}: {
  job: Job
  detailed?: boolean
  signal?: string[]
}) {
  return (
    <div className={'listing' + (detailed ? ' expanded' : '')}>
      <div className="company">
        <Logo company={job.company} direct={!!job.teamId} />
        <strong>{job.company}</strong>
        {job.posted && since(job.posted) && (
          <span className="posted">
            <Clock3 />
            {since(job.posted)}
          </span>
        )}
      </div>
      {job.teamId && (
        <span
          className="directBadge"
          style={job.verified ? { background: '#a7f1cf', alignItems: 'center', gap: 6 } : undefined}
        >
          {job.verified ? (
            <>
              <BadgeCheck />
              Verified company
            </>
          ) : (
            'Message team · Unverified company'
          )}
        </span>
      )}
      <h2 className={job.title.length > 38 ? 'longTitle' : ''}>{job.title}</h2>
      <div className="where">
        <MapPin />
        <span>{job.location}</span>
      </div>
      <div className="perks">
        {job.mode && (
          <span className="mint">
            <Globe2 />
            {job.mode}
          </span>
        )}
        {job.type && (
          <span className="lilac">
            <BriefcaseBusiness />
            {job.type}
          </span>
        )}
        {job.shifts?.length && job.shifts.every((s) => /[0-9]pm\s*[-–]\s*[0-9:]+am/i.test(s)) ? (
          <span className="mint">
            <Moon />
            Night shift
          </span>
        ) : null}
        {job.salary && <span className="butter">{job.salary}</span>}
        {!job.mode && !job.type && !job.salary && !job.shifts?.length && job.department && (
          <span className="lilac">
            <BriefcaseBusiness />
            {job.department}
          </span>
        )}
      </div>
      {detailed && !!job.shifts?.length && (
        <div className="shiftInfo">
          <strong>Shift options</strong>
          {job.shifts.map((s) => (
            <p key={s}>{s.replace(/^• /, '')}</p>
          ))}
        </div>
      )}
      {!detailed && <p className="summary">{job.summary}</p>}
      {job.skills.length > 0 && (
        <div className="tags">
          {job.skills.slice(0, detailed ? 14 : 4).map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
      )}
      {signal.length > 0 && (
        <div className="reason">
          <Sparkles size={16} /> <span>{signal.slice(0, detailed ? 3 : 1).join(' · ')}</span>
        </div>
      )}
    </div>
  )
}
export function Details({
  job,
  available,
  source,
  saved,
  toggle,
  actions,
  owned,
  browseDirect,
  track,
  app,
  signal,
}: {
  job: Job
  available: boolean
  source?: Source
  saved: boolean
  actions?: ReactNode
  owned: boolean
  browseDirect?: () => void
  toggle: () => void
  track: () => void
  app?: Application
  signal: string[]
}) {
  const [text, set] = useState('')
  useEffect(() => {
    if (!available) return
    const controller = new AbortController()
    fetch('/api/jobs?id=' + encodeURIComponent(job.id), { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((j) => set(j.description || 'Read the full description on the employer’s website.'))
      .catch(() => {
        if (!controller.signal.aborted)
          set('Couldn’t load the full description. Check the original listing.')
      })
    return () => controller.abort()
  }, [job.id, available])
  const active = available && source?.status === 'live'
  return (
    <>
      <Listing job={job} detailed signal={signal} />
      <div className="description">
        <p className="muted">
          Via {job.source}
          {job.posted ? ' · Posted ' + new Date(job.posted).toLocaleDateString() : ''} ·{' '}
          {job.salary
            ? 'Check pay terms and location on the listing.'
            : 'Pay details may be in the full listing.'}
        </p>
        {!active && (
          <p className="notice">
            {job.teamId
              ? 'This posting isn’t available for new messages or applications. Your history is still here.'
              : source?.status === 'live'
                ? 'No longer listed in the latest feed. Your history is still here.'
                : 'Availability unknown. Check the employer’s site.'}
          </p>
        )}
        {owned ? (
          <p className="notice">
            This is your team’s job. You can’t apply to or message your own team. Open the team inbox for
            candidate conversations.
          </p>
        ) : (
          <button className="textBtn" onClick={track}>
            <BriefcaseBusiness />
            {app ? 'Update application' : 'I applied · Log application'}
          </button>
        )}
        {job.teamId && !owned && (
          <p className="notice">
            {job.verified
              ? 'Anti-Jobster checked this company’s identity. Always review the terms of a job.'
              : 'Self-registered company. We haven’t verified its identity or website.'}{' '}
            Don’t send money, financial information or identity documents. Saving doesn’t contact this
            team.
          </p>
        )}
        {!job.teamId && (
          <div className="notice">
            This listing comes from an employer feed. The team isn’t connected to chat here. Apply on the
            employer’s website.
            {browseDirect && (
              <button className="textBtn" onClick={browseDirect}>
                <ChevronRight />
                Browse jobs with messaging
              </button>
            )}
          </div>
        )}
        <h3>From the employer</h3>
        {(text || (available ? 'Loading description…' : job.summary)).split(/\n+/).map((line, i) => (
          <p
            key={i}
            className={
              line.length < 78 && (/:$/.test(line) || line === line.toUpperCase()) ? 'heading' : ''
            }
          >
            {line}
          </p>
        ))}
      </div>
      <div className={job.teamId ? 'modalFoot nativeFoot' : 'modalFoot'}>
        {(available || saved) && (
          <button className="btn" onClick={toggle}>
            <Heart fill={saved ? 'currentColor' : 'none'} />
            {saved ? 'Unsave' : 'Save'}
          </button>
        )}
        {job.teamId ? (
          actions
        ) : (
          <a className="btn yellow" href={job.url} rel="noreferrer noopener" target="_blank">
            {active ? 'View & apply' : 'Original listing'} <ArrowUpRight />
          </a>
        )}
      </div>
    </>
  )
}

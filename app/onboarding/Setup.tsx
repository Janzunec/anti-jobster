'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  Check,
  LockKeyhole,
  Pencil,
  Sparkles,
} from 'lucide-react'
import { Sky } from '../art'
import { SetupVisibility, type VisibilityChoice } from '../visibility/Visibility'
import { modes, types } from '../../lib/changes'
import type { SetupData } from '../../lib/setup'
import { answersSchema, availability, levels, situations, type Answers } from './data'
import s from './setup.module.css'

type Props = {
  accountSlot?: ReactNode
  userId: string
  initial: SetupData
  onComplete: (data: SetupData, optIn?: VisibilityChoice) => void
  onDraft?: (data: SetupData) => void
  onHire: () => void
  onCancel?: () => void
}

const stepTitles = [
  'What brings you here?',
  'Where are you now?',
  'What’s your next move?',
  'What works for you?',
  'Ready to swipe?',
]
const descriptions = [
  'Pick a starting point for your account.',
  'Every question is optional.',
  'Start with a role or a few skills. You can change them anytime.',
  'These preferences move jobs up your deck. Use filters later to hide roles.',
  'Check your answers. You can update them later in Profile.',
]
const situationHints: Record<Answers['situation'], string> = {
  '': 'A field of study, course or trade is enough.',
  Employed: 'Add training you’d like to use in your next role.',
  Unemployed: 'Recent training or a past qualification can help surface related roles.',
  Student: 'Your current subject or a class project counts, even before graduation.',
  'First job': 'Courses, apprenticeships and volunteer projects count too.',
  'Changing careers': 'Add training in your new field to help us find related roles.',
  'Returning to work': 'Include previous training or a recent refresher.',
}
const split = (value: string, separator = ',') => {
  const values = new Map<string, string>()
  for (const entry of value.split(separator)) {
    if (entry.trim()) values.set(entry.trim().toLowerCase(), entry.trim())
  }
  return [...values.values()]
}
function formData(data: SetupData) {
  const {
    currentTitle,
    situation,
    education,
    experience,
    headline,
    roles,
    skills,
    locations,
    modes,
    types,
    availability,
    preferPay,
  } = data.draft ?? data
  return {
    currentTitle,
    situation,
    education,
    experience,
    headline,
    roles: roles.join(', '),
    skills: skills.join(', '),
    locations: locations.join('; '),
    modes,
    types,
    availability,
    preferPay,
  }
}
type Form = ReturnType<typeof formData>

function parse(form: Form) {
  return answersSchema.safeParse({
    ...form,
    roles: split(form.roles),
    skills: split(form.skills),
    locations: split(form.locations, ';'),
  })
}

function Options<T extends string>({
  title,
  options,
  value,
  update,
}: {
  title: string
  options: readonly T[]
  value: T[]
  update: (next: T[]) => void
}) {
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className={s.choices}>
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className="chip"
            aria-pressed={value.includes(option)}
            onClick={() =>
              update(value.includes(option) ? value.filter((v) => v !== option) : [...value, option])
            }
          >
            {option}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Review({ form, edit }: { form: Form; edit: (step: number) => void }) {
  const rows = [
    { label: 'Background', info: [form.situation, form.currentTitle, form.education, form.experience] },
    { label: 'Goals', info: [form.headline, ...split(form.roles), ...split(form.skills)] },
    {
      label: 'Preferences',
      info: [
        ...split(form.locations, ';'),
        ...form.modes,
        ...form.types,
        ...form.availability,
        form.preferPay && 'Pay listed',
      ],
    },
  ]
  return (
    <div className={s.review}>
      {rows.map(({ label, info }, i) => (
        <section key={label}>
          <div>
            <h2>{label}</h2>
            <button type="button" aria-label={'Edit ' + label.toLowerCase()} onClick={() => edit(i + 1)}>
              <Pencil aria-hidden="true" /> Edit
            </button>
          </div>
          <p>{info.filter(Boolean).join(' · ') || 'Open to anything'}</p>
        </section>
      ))}
      <p className={s.note}>
        <Sparkles aria-hidden="true" />
        Your target roles, skills, training and preferences help sort jobs. Your work situation only
        changes the tips you see here.
      </p>
    </div>
  )
}

export default function Setup(props: Props) {
  // Never reuse a previous account's draft or review consent.
  return <SetupForm key={props.userId} {...props} />
}

function SetupForm({ userId, initial, onComplete, onDraft, onHire, onCancel, accountSlot }: Props) {
  const [form, setForm] = useState(() => formData(initial))
  const [step, setStep] = useState(initial.step)
  const [editing, setEditing] = useState(false)
  // Consent belongs to this review only. Never persist it in a draft.
  const [optIn, setOptIn] = useState<VisibilityChoice>()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState(initial.draft ? 'Draft restored' : '')
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const saved = useRef(initial)
  const active = useRef(false)
  const sending = useRef(false)
  const dirty = useRef(false)
  const changes = useRef(0)
  const queue = useRef(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const firstTime = initial.shouldOnboard

  useEffect(() => {
    active.current = true
    function confirmExit(event: BeforeUnloadEvent) {
      if (dirty.current || sending.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', confirmExit)
    return () => {
      active.current = false
      if (timer.current) clearTimeout(timer.current)
      window.removeEventListener('beforeunload', confirmExit)
    }
  }, [])
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [step])

  // Serialize draft and final writes so a slow autosave cannot overwrite review.
  function persist(
    answers: Answers,
    next: number,
    complete: boolean,
    after?: (data: SetupData) => void,
  ) {
    const snapshot = changes.current
    const run = async () => {
      if (!active.current) return
      setStatus('Saving…')
      try {
        const { revision, version } = saved.current
        const res = await fetch('/api/setup', {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'x-seeker': userId },
          body: JSON.stringify({ revision, version, step: next, answers, complete }),
          signal: AbortSignal.timeout(20000),
        })
        if (!active.current) return
        if ([401, 403, 409].includes(res.status)) {
          setConflict(true)
          setError(
            res.status === 409
              ? 'Your profile changed elsewhere. Reload to review the latest version.'
              : 'Your session changed. Reload to sign in again.',
          )
          setStatus('')
          return
        }
        if (!res.ok) throw Error()
        const data = await res.json()
        if (!active.current || data.userId !== userId || !data.setup) throw Error()
        saved.current = data.setup
        if (!complete) onDraft?.(data.setup)
        if (snapshot === changes.current) {
          dirty.current = false
          setStatus(complete ? 'Saved' : 'Draft saved')
          setError('')
        }
        after?.(data.setup)
      } catch {
        if (active.current) {
          setStatus('')
          setError('Couldn’t save your answers. Check your connection and try again.')
        }
      } finally {
        if (after && active.current) {
          sending.current = false
          setBusy(false)
        }
      }
    }
    queue.current = queue.current.then(run)
  }

  function change(patch: Partial<Form>) {
    if (sending.current || conflict) return
    const next = { ...form, ...patch }
    setForm(next)
    dirty.current = true
    changes.current++
    setError('')
    setStatus('')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      const result = parse(next)
      if (result.success) persist(result.data, step, false)
    }, 800)
  }

  function move(next: number, action: 'next' | 'complete' | 'exit' | 'edit' = 'next') {
    if (sending.current || conflict) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const result = parse(form)
    if (!result.success) {
      const field = result.error.issues[0]?.path[0]
      setError(
        field === 'skills'
          ? 'Enter up to 24 skills of 50 characters each.'
          : field === 'roles'
            ? 'Enter up to 3 other roles of 80 characters each.'
            : 'Enter up to 4 locations of 80 characters each.',
      )
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    persist(result.data, next, action === 'complete', (data) => {
      if (action === 'complete') return onComplete(data, optIn)
      setOptIn(undefined)
      if (action === 'exit') return onCancel?.()
      setEditing(action === 'edit')
      setStep(next)
    })
  }
  const done = step === 4
  const forward = () => move(done || editing ? 4 : step + 1, done ? 'complete' : 'next')

  return (
    <main className={s.page}>
      <div className={s.bar}>
        <div className="brand">
          <img src="/mark.svg" alt="" width="42" height="42" />
          Anti-Jobster
        </div>
        {onCancel && !firstTime ? (
          <button
            className="textBtn"
            disabled={busy}
            onClick={() => (dirty.current && !conflict ? move(step, 'exit') : onCancel())}
          >
            Exit
          </button>
        ) : (
          <div className={s.account}>
            <a className="textBtn" href="/privacy" target="_blank" rel="noopener noreferrer">
              Privacy
            </a>
            {accountSlot}
          </div>
        )}
      </div>
      <div className={s.stage}>
        <form
          className={s.card}
          onSubmit={(e) => {
            e.preventDefault()
            if (step) forward()
          }}
        >
          {step === 0 ? (
            <Sky />
          ) : (
            <div className={s.progress}>
              <div
                className={s.track}
                role="progressbar"
                aria-label="Profile setup"
                aria-valuenow={step}
                aria-valuemin={0}
                aria-valuemax={4}
              >
                {[1, 2, 3, 4].map((i) => (
                  <span key={i} data-filled={i <= step} />
                ))}
              </div>
              <span>Step {step} of 4</span>
            </div>
          )}
          <div className={s.body} key={step}>
            <div className={s.intro}>
              <h1 tabIndex={-1} ref={heading}>
                {stepTitles[step]}
              </h1>
              <p>{descriptions[step]}</p>
            </div>
            <fieldset disabled={busy || conflict} className={s.fields}>
              {step === 0 && (
                <>
                  <button
                    type="button"
                    aria-label="Job seeker"
                    className={s.choice}
                    onClick={() => move(1)}
                  >
                    <span>
                      <BriefcaseBusiness aria-hidden="true" />
                    </span>
                    <span>
                      Job seeker<small>Find work that fits your life.</small>
                    </span>
                    <ArrowRight aria-hidden="true" />
                  </button>
                  <button type="button" aria-label="Hiring" className={s.choice} onClick={onHire}>
                    <span>
                      <Building2 aria-hidden="true" />
                    </span>
                    <span>
                      Hiring<small>Set up a company profile.</small>
                    </span>
                    <ArrowRight aria-hidden="true" />
                  </button>
                </>
              )}
              {step === 1 && (
                <>
                  <fieldset>
                    <legend>Work situation</legend>
                    <div className={s.choices}>
                      {situations.map((option) => (
                        <button
                          type="button"
                          className="chip"
                          key={option}
                          aria-pressed={form.situation === option}
                          onClick={() => change({ situation: form.situation === option ? '' : option })}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <label>
                    Current or recent role
                    <input
                      maxLength={100}
                      value={form.currentTitle}
                      onChange={(e) => change({ currentTitle: e.target.value })}
                      placeholder="e.g. Shift supervisor"
                    />
                  </label>
                  <label>
                    Education or training
                    <input
                      maxLength={100}
                      value={form.education}
                      onChange={(e) => change({ education: e.target.value })}
                      placeholder="e.g. Logistics or electrical training"
                      aria-describedby="education-tip"
                    />
                  </label>
                  <small id="education-tip" className={s.tip}>
                    {situationHints[form.situation]}
                  </small>
                  <label>
                    Relevant experience
                    <select
                      value={form.experience}
                      onChange={(e) => change({ experience: e.target.value as Form['experience'] })}
                    >
                      <option value="">No preference</option>
                      {levels.map((level) => (
                        <option key={level}>{level}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {step === 2 && (
                <>
                  <label>
                    Target role
                    <input
                      maxLength={100}
                      value={form.headline}
                      onChange={(e) => change({ headline: e.target.value })}
                      placeholder="e.g. Operations coordinator"
                    />
                  </label>
                  <label>
                    Other roles
                    <input
                      maxLength={246}
                      value={form.roles}
                      onChange={(e) => change({ roles: e.target.value })}
                      placeholder="e.g. Buyer, inventory specialist"
                      aria-describedby="other-roles-tip"
                    />
                  </label>
                  <small id="other-roles-tip" className={s.tip}>
                    Separate up to three other roles with commas.
                  </small>
                  <label>
                    Skills
                    <textarea
                      rows={3}
                      maxLength={1300}
                      value={form.skills}
                      onChange={(e) => change({ skills: e.target.value })}
                      placeholder="e.g. Scheduling, Excel, customer support"
                      aria-describedby="skill-tip"
                    />
                  </label>
                  <small id="skill-tip" className={s.tip}>
                    Add up to 24 skills, separated by commas. Skills from school, volunteering and
                    previous roles count.
                  </small>
                </>
              )}
              {step === 3 && (
                <>
                  <label>
                    Preferred locations
                    <input
                      maxLength={328}
                      value={form.locations}
                      onChange={(e) => change({ locations: e.target.value })}
                      placeholder="e.g. Chicago; Detroit"
                      aria-describedby="place-tip"
                    />
                  </label>
                  <small id="place-tip" className={s.tip}>
                    Separate up to four places with semicolons.
                  </small>
                  <Options
                    title="Work arrangement"
                    options={modes}
                    value={form.modes}
                    update={(modes) => change({ modes })}
                  />
                  <Options
                    title="Job types"
                    options={types}
                    value={form.types}
                    update={(types) => change({ types })}
                  />
                  <Options
                    title="Availability"
                    options={availability}
                    value={form.availability}
                    update={(availability) => change({ availability })}
                  />
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={form.preferPay}
                      onChange={(e) => change({ preferPay: e.target.checked })}
                    />
                    Prefer jobs that show pay
                  </label>
                </>
              )}
              {step === 4 && (
                <>
                  <Review form={form} edit={(i) => move(i, 'edit')} />
                  <SetupVisibility
                    userId={userId}
                    headline={form.headline}
                    skills={split(form.skills)}
                    checked={!!optIn}
                    onChange={setOptIn}
                  />
                </>
              )}
            </fieldset>
            {error && (
              <div role="alert" className={s.error}>
                {error}
                {conflict && (
                  <button type="button" className="textBtn" onClick={() => window.location.reload()}>
                    Reload
                  </button>
                )}
              </div>
            )}
            {step > 0 && (
              <div className={s.actions}>
                <div>
                  {!editing && (firstTime || step > 1) && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || conflict}
                      onClick={() => move(step - 1)}
                    >
                      <ArrowLeft aria-hidden="true" />
                      Back
                    </button>
                  )}
                  <button type="submit" className="btn yellow" disabled={busy || conflict}>
                    {done
                      ? optIn
                        ? 'Share & finish'
                        : initial.completed
                          ? 'Save changes'
                          : 'Show my jobs'
                      : editing
                        ? 'Review'
                        : 'Next'}
                    {done ? !optIn && <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
                  </button>
                </div>
                <small role="status">
                  <LockKeyhole aria-hidden="true" />{' '}
                  {optIn && !busy
                    ? 'Only this card will be shared'
                    : status || 'Your preferences stay private'}
                </small>
              </div>
            )}
          </div>
        </form>
      </div>
    </main>
  )
}

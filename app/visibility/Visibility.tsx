'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Eye, EyeOff, IdCard, Pencil, RefreshCw } from 'lucide-react'
import { network, NetworkError, validField, type VisibilityData } from '../../lib/network'
import s from './visibility.module.css'

export type VisibilityChoice = Pick<VisibilityData, 'version' | 'headline' | 'skills'>
type Snapshot = Pick<VisibilityData, 'headline' | 'skills'>
type Props = Snapshot & { userId: string; onDone?: () => void }
type ConsentProps = Omit<Props, 'onDone'> & {
  checked: boolean
  onChange: (choice?: VisibilityChoice) => void
}

function problem({ headline, skills }: Snapshot) {
  if (!headline.trim()) return 'Add a target role to share a card.'
  if (headline.length > 100) return 'Keep the target role to 100 characters.'
  if (skills.length > 24 || skills.some((value) => value.length > 50))
    return 'Use up to 24 skills of 50 characters each.'
  if (!validField(headline) || !skills.every((value) => validField(value)))
    return 'Use only job or skill terms. Remove links, contact details, long numbers and unusual symbols.'
  return ''
}

function Preview({ alias, headline, skills }: Snapshot & { alias: string }) {
  return (
    <div role="group" aria-label="Recruiter card preview" className={s.card}>
      <span className={s.alias}>
        <IdCard aria-hidden="true" />
        {alias}
      </span>
      <strong>{headline}</strong>
      {skills.length > 0 && (
        <ul>
          {skills.map((skill, i) => (
            <li key={i}>{skill}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Disclosure() {
  return (
    <div className={s.disclosure}>
      <p>
        Only owners and assigned recruiters for matching live direct jobs can see this card and invite
        you to chat. Companies register themselves and may be unverified.
      </p>
      <details>
        <summary>Matching and privacy</summary>
        <p>
          Jobs need a role or skill in common. Your private filters and preferred locations, work
          arrangements and job types also apply.
        </p>
        <p>
          Teams see only the alias, target role and skills shown here. Your other answers, Clerk account
          details, saves, passes and notes stay private. Editing your job goals won’t change this card.
        </p>
        <p>
          Hide the card in Profile to stop new introductions. History and accepted chats remain. Block
          the company in Inbox to stop contact across all its jobs.
        </p>
      </details>
    </div>
  )
}

// No profile values are sent by this read. Abort and discard late responses on
// account changes. Changing local inputs never triggers a sharing request.
function useVisibility(userId: string) {
  const [data, setData] = useState<VisibilityData>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void network<VisibilityData>(userId, { kind: 'visibility' }, controller.signal)
      .then((result) => {
        if (!result.alias || !Number.isInteger(result.version)) throw Error()
        if (!controller.signal.aborted) setData(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Couldn’t load your recruiter visibility.')
      })
    return () => controller.abort()
  }, [userId, attempt])
  function reload() {
    setError('')
    setData(undefined)
    retry((n) => n + 1)
  }
  return { data, setData, error, setError, reload }
}

function ReadStatus({ error, reload }: Pick<ReturnType<typeof useVisibility>, 'error' | 'reload'>) {
  return error ? (
    <div className={s.notice}>
      <p role="alert">{error}</p>
      <button className="textBtn" type="button" onClick={reload}>
        <RefreshCw aria-hidden="true" />
        Reload visibility
      </button>
    </div>
  ) : (
    <p role="status">Checking recruiter visibility…</p>
  )
}

// The setup form owns the checkbox separately from its persisted answers.
// Nothing here posts an opt-in, even on a draft save, edit or step change.
export function SetupVisibility(props: ConsentProps) {
  return <Consent key={props.userId} {...props} />
}
function Consent({ userId, headline, skills, checked, onChange }: ConsentProps) {
  const { data, error, reload } = useVisibility(userId)
  const snapshot = { headline: headline.trim(), skills }
  const issue = problem(snapshot)
  return (
    <section className={s.consent} aria-label="Recruiter visibility">
      <div className={s.top}>
        <h2>Recruiter visibility</h2>
        <span className={s.badge}>{data?.enabled ? 'On' : 'Optional'}</span>
      </div>
      {!data ? (
        <>
          <ReadStatus error={error} reload={reload} />
          <small>You can finish setup without changing visibility.</small>
        </>
      ) : data.enabled ? (
        <>
          <p>Your shared card stays as it is. Edit or hide it in Profile.</p>
          <details>
            <summary>See current card</summary>
            <Preview {...data} />
          </details>
        </>
      ) : (
        <>
          {!issue && (
            <>
              <Preview {...snapshot} alias={data.alias} />
              <Disclosure />
              <small>
                Leave out names, contact details and personal identifiers. Edit Goals above or create a
                separate card in Profile.
              </small>
            </>
          )}
          {issue && <p>{issue} Edit Goals above or create a separate card later in Profile.</p>}
          <label className={'check ' + s.optIn}>
            <input
              type="checkbox"
              checked={checked}
              disabled={!!issue}
              onChange={(event) =>
                onChange(event.target.checked ? { version: data.version, ...snapshot } : undefined)
              }
            />
            Share my card with recruiters
          </label>
        </>
      )}
    </section>
  )
}

export default function Visibility(props: Props) {
  return <Panel key={props.userId} {...props} />
}
function Panel({ userId, headline, skills, onDone }: Props) {
  const { data, setData, error, setError, reload } = useVisibility(userId)
  const [draft, setDraft] = useState<{ title: string; terms: string }>()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [warning, setWarning] = useState('')
  const sending = useRef<AbortController | null>(null)
  const title = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLElement>(null)
  useEffect(
    () => () => {
      sending.current?.abort()
    },
    [],
  )
  const editing = !!draft
  useEffect(() => {
    if (editing) title.current?.focus({ preventScroll: true })
  }, [editing])

  function edit(source: Snapshot) {
    setDraft({ title: source.headline, terms: source.skills.join(', ') })
    setWarning('')
    setMessage('')
  }
  const snapshot = {
    headline: draft?.title.trim() ?? '',
    skills: [
      ...new Set(
        (draft?.terms || '')
          .split(',')
          .map((term) => term.trim())
          .filter(Boolean),
      ),
    ],
  }
  const issue = problem(snapshot)
  const same =
    data?.enabled &&
    data.headline === snapshot.headline &&
    JSON.stringify(data.skills) === JSON.stringify(snapshot.skills)

  async function save(enabled: boolean) {
    if (!data || sending.current || (enabled && (!draft || issue || same))) return
    const controller = new AbortController()
    sending.current = controller
    setSaving(true)
    setWarning('')
    setMessage('')
    try {
      const current = await network<VisibilityData>(
        userId,
        {
          kind: 'setVisibility',
          version: data.version,
          enabled,
          ...(enabled ? snapshot : { headline: '', skills: [] }),
        },
        controller.signal,
      )
      if (controller.signal.aborted) return
      if (current.enabled !== enabled || current.version <= data.version || !current.alias) throw Error()
      setData(current)
      setDraft(undefined)
      setMessage(
        !enabled
          ? 'Card hidden. New introductions are off.'
          : data.enabled
            ? 'Shared card updated.'
            : 'Card shared with matching teams.',
      )
      panel.current?.focus({ preventScroll: true })
      onDone?.()
    } catch (e) {
      if (controller.signal.aborted) return
      if (e instanceof NetworkError && [400, 422].includes(e.status)) {
        setWarning(e.message)
      } else {
        // A lost response might follow a committed change. Never claim a
        // card is hidden or shared until the server confirms the new state.
        setData(undefined)
        setDraft(undefined)
        setError(
          e instanceof NetworkError && e.status === 409
            ? 'Your card changed elsewhere. Reload visibility to review it.'
            : 'Couldn’t confirm the change. Reload visibility to check your card.',
        )
      }
    } finally {
      if (!controller.signal.aborted) {
        sending.current = null
        setSaving(false)
      }
    }
  }

  return (
    <section className={s.panel} aria-label="Recruiter visibility" tabIndex={-1} ref={panel}>
      <div className={s.top}>
        <h2>Recruiter visibility</h2>
        {data && (
          <span className={s.badge} data-shared={data.enabled}>
            {data.enabled ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
            {data.enabled ? 'On' : 'Off'}
          </span>
        )}
      </div>
      {!data ? (
        <ReadStatus error={error} reload={reload} />
      ) : (
        <>
          {message && (
            <p className={s.success} role="status">
              <Check aria-hidden="true" />
              {message}
            </p>
          )}
          {draft ? (
            <>
              <p>
                Choose what goes on your card. Leave out names, contact details and personal identifiers.
                Your private job goals won’t change.
              </p>
              <label>
                Shared target role
                <input
                  ref={title}
                  autoComplete="off"
                  disabled={saving}
                  value={draft.title}
                  maxLength={100}
                  placeholder="e.g. Warehouse technician"
                  onChange={(e) => {
                    setDraft({ ...draft, title: e.target.value })
                    setWarning('')
                  }}
                />
              </label>
              <label>
                Shared skills
                <textarea
                  aria-label="Shared skills"
                  autoComplete="off"
                  disabled={saving}
                  rows={2}
                  maxLength={1300}
                  value={draft.terms}
                  placeholder="e.g. Inventory, forklift operation"
                  onChange={(e) => {
                    setDraft({ ...draft, terms: e.target.value })
                    setWarning('')
                  }}
                />
              </label>
              <small className={s.hint}>Optional. Separate up to 24 skills with commas.</small>
              {issue ? (
                <p className={s.warning} role="status">
                  {issue}
                </p>
              ) : (
                <>
                  <Preview {...snapshot} alias={data.alias} />
                  <Disclosure />
                </>
              )}
              {warning && (
                <p role="alert" className={s.warning}>
                  {warning}
                </p>
              )}
              <div className={s.actions}>
                <button
                  type="button"
                  className="btn"
                  disabled={saving}
                  onClick={() => {
                    setDraft(undefined)
                    setWarning('')
                    panel.current?.focus()
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn yellow"
                  disabled={!!issue || same || saving}
                  onClick={() => save(true)}
                >
                  {data.enabled ? 'Save shared card' : 'Share card'}
                </button>
              </div>
            </>
          ) : data.enabled ? (
            <>
              <Preview {...data} />
              <Disclosure />
              <p>
                Hiding stops new introductions. Accepted conversations and history stay in Inbox. Block a
                conversation there to stop replies.
              </p>
              {warning && (
                <p role="alert" className={s.warning}>
                  {warning}
                </p>
              )}
              <div className={s.actions}>
                <button className="btn" type="button" disabled={saving} onClick={() => edit(data)}>
                  <Pencil aria-hidden="true" />
                  Edit card
                </button>
                <button
                  className="btn yellow"
                  type="button"
                  disabled={saving}
                  onClick={() => save(false)}
                >
                  <EyeOff aria-hidden="true" />
                  Hide card
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Your card is hidden. You can share an alias, a target role and skills so matching teams
                can invite you to chat.
              </p>
              <button type="button" className="btn" onClick={() => edit({ headline, skills })}>
                <Eye aria-hidden="true" />
                Preview card
              </button>
            </>
          )}
        </>
      )}
    </section>
  )
}

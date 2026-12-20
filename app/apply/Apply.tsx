'use client'

import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { CircleAlert, Inbox, Send, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Logo } from '../art'
import { network, NetworkError } from '../../lib/network'
import type { Job } from '../../lib/types'
import styles from './Apply.module.css'

type Props = {
  job: Job
  userId: string
  alias?: string
  onSent: (threadId: string) => void
  onClose: () => void
}

export default function Apply(props: Props) {
  // Never reuse a draft or an in-flight confirmation for another person or role.
  const scope = JSON.stringify([props.userId, props.job.id, props.job.teamId, props.alias])
  return <ApplicationForm key={scope} {...props} />
}

function ApplicationForm({ job, userId, alias, onSent, onClose }: Props) {
  const id = useId()
  const [name, setName] = useState(alias || '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const noteField = useRef<HTMLTextAreaElement>(null)
  const pending = useRef<AbortController | null>(null)
  const attempt = useRef<{ payload: string; requestId: string } | null>(null)
  const displayName = name.trim()
  const body = note.trim()
  const valid = displayName.length > 0 && name.length <= 60 && body.length >= 20 && note.length <= 2000
  useLayoutEffect(() => () => pending.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !valid) return
    const application = { kind: 'apply', jobId: job.id, alias: displayName, body }
    const payload = JSON.stringify(application)
    if (attempt.current?.payload !== payload) {
      attempt.current = { payload, requestId: crypto.randomUUID() }
    }
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setError('')
    let threadId: string
    try {
      const result = await network<{ threadId: string }>(
        userId,
        { ...application, requestId: attempt.current.requestId },
        request.signal,
      )
      if (!result.threadId || typeof result.threadId !== 'string') throw Error()
      threadId = result.threadId
    } catch (e) {
      if (request.signal.aborted) return
      pending.current = null
      setBusy(false)
      setError(
        e instanceof NetworkError && e.status >= 400 && e.status < 500
          ? e.message
          : 'We couldn’t confirm submission. Check your inbox or retry with the same note.',
      )
      return
    }
    // Keep the submit lock until the parent opens the confirmed conversation.
    if (!request.signal.aborted) onSent(threadId)
  }

  return (
    <form onSubmit={submit} aria-busy={busy}>
      <div className={'fields ' + styles.fields}>
        <div className={'company ' + styles.role}>
          <Logo company={job.company} direct />
          <div>
            <h3>{job.title}</h3>
            <div className={styles.company}>
              <span>{job.company}</span>
              <span className={styles.verification} data-verified={!!job.verified}>
                {job.verified ? <ShieldCheck aria-hidden /> : <ShieldAlert aria-hidden />}
                {job.verified ? 'Verified company' : 'Unverified company'}
              </span>
            </div>
          </div>
        </div>
        <div className={styles.disclosure} id={id + '-disclosure'}>
          <Inbox aria-hidden />
          <div>
            <strong>Your application goes to the company’s inbox.</strong>
            <p>
              The company owner and currently assigned recruiter see your display name, note and read
              status. Your email, profile and saved jobs stay private.
            </p>
          </div>
        </div>
        <div className={styles.field}>
          <label htmlFor={id + '-name'}>Display name</label>
          <input
            id={id + '-name'}
            value={name}
            autoComplete="off"
            placeholder="Choose a name or alias"
            required
            maxLength={60}
            readOnly={busy || !!alias}
            aria-describedby={alias ? id + '-alias' : undefined}
            enterKeyHint="next"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                noteField.current?.focus()
              }
            }}
            onChange={(event) => {
              setName(event.target.value)
              setError('')
            }}
          />
          {alias && <small id={id + '-alias'}>Name from your existing chat.</small>}
        </div>
        <div className={styles.field}>
          <label htmlFor={id + '-note'}>Application note</label>
          <textarea
            ref={noteField}
            id={id + '-note'}
            value={note}
            autoComplete="off"
            placeholder="What interests you about this role? Share an example of what you can bring."
            rows={4}
            required
            minLength={20}
            maxLength={2000}
            readOnly={busy}
            aria-describedby={id + '-length'}
            onChange={(event) => {
              setNote(event.target.value)
              setError('')
            }}
          />
          <div className={styles.hint} id={id + '-length'}>
            <small>
              {body.length === 0
                ? 'At least 20 characters'
                : body.length < 20
                  ? `${20 - body.length} more character${body.length === 19 ? '' : 's'} needed`
                  : 'Avoid sensitive details.'}
            </small>
            <small>{note.length} / 2,000</small>
          </div>
        </div>
      </div>
      <div className={'modalFoot ' + styles.footer}>
        {error && (
          <p className={styles.error} role="alert">
            <CircleAlert aria-hidden />
            {error}
          </p>
        )}
        <button type="button" className="textBtn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn yellow"
          disabled={!valid || busy}
          aria-describedby={id + '-disclosure'}
        >
          {busy ? 'Submitting…' : 'Submit application'}
          <Send aria-hidden />
        </button>
      </div>
    </form>
  )
}

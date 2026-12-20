'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react'
import {
  ArrowDown,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  CircleAlert,
  LockKeyhole,
  Mail,
  MessageCircleMore,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react'
import {
  network,
  NetworkError,
  type Contact,
  type Message,
  type Team,
  type Thread,
} from '../../lib/network'
import styles from './Inbox.module.css'

type Props = {
  userId: string
  team?: Team
  contact?: Contact | null
  onExit: () => void
}
type Scope = Pick<Props, 'userId' | 'team'>
type ConversationData = { thread: Thread; messages: Message[] }
const badgeEvent = 'anti-jobster:refresh-unread'
// A 403 from any mailbox request also invalidates the nav badge for that scope.
function lostEvent(owner: string, teamId?: string) {
  return 'anti-jobster:access-lost:' + JSON.stringify([owner, teamId])
}
function denied(e: unknown, owner: string, teamId?: string) {
  if (!(e instanceof NetworkError) || ![401, 403, 404].includes(e.status)) return false
  window.dispatchEvent(new Event(lostEvent(owner, teamId)))
  return true
}

function useOperation() {
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(
    () => () => {
      pending.current?.abort()
    },
    [],
  )
  return pending
}
function refreshBadge() {
  window.dispatchEvent(new Event(badgeEvent))
}

// One outstanding request per view. A manual refresh supersedes a pending poll.
// Results are keyed as well as aborted so a late response cannot cross identities.
function useMailboxQuery<T>(
  userId: string | null,
  kind: 'inbox' | 'thread' | 'unread',
  teamId?: string,
  threadId?: string,
) {
  const key = JSON.stringify([userId, kind, teamId, threadId])
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>()
  const run = useRef<() => void>(() => {})
  const refresh = useCallback(() => run.current(), [])
  const clear = useCallback(() => setResult(undefined), [])
  useEffect(() => {
    if (!userId) {
      setResult(undefined)
      return
    }
    const owner = userId
    const interval = kind === 'unread' ? 30000 : kind === 'thread' ? 6000 : 15000
    let active: AbortController | null = null
    let timer: number | undefined
    function cancel() {
      window.clearTimeout(timer)
      active?.abort()
      active = null
    }
    function clearAccess() {
      cancel()
      setResult(undefined)
    }
    function load() {
      cancel()
      if (document.hidden) return
      const request = new AbortController()
      active = request
      const action = { kind, ...(teamId && { teamId }), ...(threadId && { threadId }) }
      void network<T>(owner, action, request.signal)
        .then((data) => {
          if (active === request) setResult({ key, data })
        })
        .catch((e) => {
          if (active !== request || denied(e, owner, teamId)) return
          setResult((previous) => ({
            key,
            // A temporary connection failure shouldn't erase a draft.
            data: previous?.key === key ? previous.data : undefined,
            error: 'Couldn’t load messages. Please try again.',
          }))
        })
        .finally(() => {
          if (active !== request) return
          active = null
          timer = window.setTimeout(load, interval)
        })
    }
    function resume() {
      if (!active) load()
    }
    run.current = load
    window.addEventListener(lostEvent(owner, teamId), clearAccess)
    load()
    document.addEventListener('visibilitychange', load)
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    if (kind === 'unread') window.addEventListener(badgeEvent, load)
    return () => {
      run.current = () => {}
      window.removeEventListener(lostEvent(owner, teamId), clearAccess)
      cancel()
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener(badgeEvent, load)
    }
  }, [userId, teamId, threadId, kind, key])
  return { ...(result?.key === key ? result : {}), refresh, clear }
}

export function useUnread(userId: string | null, teamId?: string): number {
  return useMailboxQuery<{ count: number }>(userId, 'unread', teamId).data?.count ?? 0
}

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
function today(time: string) {
  return new Date(time).toDateString() === new Date().toDateString()
}

function Avatar({ name }: { name: string }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join('')
  const palette = ['#dcd0ff', '#ffe893', '#ffb8bb', '#a7f1cf', '#cce6ff']
  return (
    <span
      aria-hidden
      className={styles.avatar}
      style={{ background: palette[(name.codePointAt(0) ?? 0) % palette.length] }}
    >
      {letters.toUpperCase()}
    </span>
  )
}

function Illustration() {
  return (
    <span aria-hidden className={styles.art}>
      <MessageCircleMore />
      <Mail />
      <Sparkles />
    </span>
  )
}

function Waiting({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <div className={styles.center}>
      {error ? (
        <>
          <CircleAlert aria-hidden />
          <p role="alert">{error}</p>
          <button className="btn" onClick={retry}>
            <RefreshCw aria-hidden />
            Retry
          </button>
        </>
      ) : (
        <p role="status">Loading messages…</p>
      )}
    </div>
  )
}

function Back({ onBack }: { onBack: () => void }) {
  return (
    <button aria-label="Back to conversations" className={'round ' + styles.back} onClick={onBack}>
      <ArrowLeft aria-hidden />
    </button>
  )
}

// On phones with an overlay keyboard the layout viewport can remain full height.
// Keep the active list, form or chat within the actual area above the keyboard.
function useKeyboard(frame: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const view = window.visualViewport
    const root = frame.current
    if (!view || !root) return
    function resize() {
      if (!root || !view) return
      const keyboard =
        view.scale === 1 && innerHeight - view.height > 110 && root.contains(document.activeElement)
      root.toggleAttribute('data-keyboard', keyboard)
      root.style.setProperty('--visible-height', view.height + 'px')
      root.style.setProperty('--visible-top', view.offsetTop + 'px')
    }
    view.addEventListener('resize', resize)
    view.addEventListener('scroll', resize)
    return () => {
      view.removeEventListener('resize', resize)
      view.removeEventListener('scroll', resize)
    }
  }, [frame])
}

type ComposeProps = Scope & {
  contact?: Contact
  threadId?: string
  onSent: (id: string) => void
  disabled?: boolean
}

function Composer({ userId, team, contact, threadId, onSent, disabled }: ComposeProps) {
  const [alias, setAlias] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const pending = useOperation()
  const attempt = useRef<{ payload: string; id: string } | null>(null)
  const valid =
    body.trim().length > 0 && body.length <= 2000 && (!contact || (!!alias.trim() && alias.length <= 60))
  useLayoutEffect(() => {
    const field = input.current
    if (!field || contact) return
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 4 + 'px'
  }, [body, contact])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || disabled || !valid || (!threadId && !contact) || (team && contact)) return
    const action = contact
      ? { kind: 'contact', jobId: contact.jobId, alias: alias.trim(), body: body.trim() }
      : { kind: 'send', threadId, ...(team && { teamId: team.id }), body: body.trim() }
    const payload = JSON.stringify(action)
    // An ambiguous network failure can be retried with the same idempotency key.
    if (attempt.current?.payload !== payload) attempt.current = { payload, id: crypto.randomUUID() }
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setError('')
    try {
      const result = await network<{ threadId: string }>(
        userId,
        { ...action, requestId: attempt.current.id },
        request.signal,
      )
      if (request.signal.aborted) return
      attempt.current = null
      setBody('')
      onSent(result.threadId)
    } catch (e) {
      if (!request.signal.aborted && !denied(e, userId, team?.id))
        setError(e instanceof NetworkError ? e.message : 'Couldn’t confirm delivery. Try sending again.')
    } finally {
      pending.current = null
      if (!request.signal.aborted) setBusy(false)
    }
  }
  return (
    <form className={contact ? styles.contactForm : styles.composer} onSubmit={submit} aria-busy={busy}>
      {contact && (
        <>
          <label>
            Display name
            <input
              autoComplete="off"
              maxLength={60}
              required
              placeholder="Choose a name or alias"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              readOnly={busy}
            />
          </label>
          <p className={styles.privacy}>
            <LockKeyhole aria-hidden />
            The team sees your chosen name, messages and read receipts. Your email, profile, saves and
            applications stay private.
          </p>
        </>
      )}
      {error && (
        <p className={styles.error} role="alert">
          <CircleAlert aria-hidden />
          {error}
        </p>
      )}
      <div className={styles.write}>
        <label>
          <span className={contact ? undefined : 'sr'}>{contact ? 'First message' : 'Message'}</span>
          <textarea
            ref={input}
            placeholder={contact ? 'What would you like to ask about this role?' : 'Write a message…'}
            value={body}
            rows={contact ? 4 : 1}
            maxLength={2000}
            required
            disabled={disabled}
            readOnly={busy}
            onChange={(e) => {
              setBody(e.target.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
        </label>
        {(contact || body.length > 1800) && (
          <small className={styles.length}>{body.length} / 2,000</small>
        )}
        <button
          type="submit"
          className={'btn yellow ' + styles.send}
          disabled={!valid || busy || disabled}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          aria-label={busy ? 'Sending message' : 'Send message'}
        >
          <span>{busy ? 'Sending…' : contact ? 'Send message' : 'Send'}</span>
          <Send aria-hidden />
        </button>
      </div>
    </form>
  )
}

function Introduction({
  contact,
  userId,
  onBack,
  onSent,
}: {
  contact: Contact
  userId: string
  onBack: () => void
  onSent: (id: string) => void
}) {
  return (
    <section className={styles.newMessage} aria-label="New conversation">
      <div className={styles.title}>
        <Back onBack={onBack} />
        <Mail aria-hidden />
        <h2>New message</h2>
        <button className={'textBtn ' + styles.cancel} onClick={onBack}>
          Cancel
        </button>
      </div>
      <div className={styles.newContent}>
        <div className={styles.recipient}>
          <Avatar name={contact.company} />
          <div>
            <h3>{contact.company}</h3>
            <p>{contact.title}</p>
          </div>
        </div>
        <div className={styles.caution}>
          <ShieldAlert aria-hidden />
          <p>
            <strong>{contact.verified ? 'Verified company.' : 'Unverified company.'}</strong> Avoid
            sharing sensitive details. A message starts a conversation and does not submit an
            application.
          </p>
        </div>
        <Composer userId={userId} contact={contact} onSent={onSent} />
      </div>
    </section>
  )
}

function History({
  messages,
  team,
  thread,
  scroll,
  onScroll,
}: {
  messages: Message[]
  team?: Team
  thread: Thread
  scroll: RefObject<HTMLDivElement | null>
  onScroll: () => void
}) {
  const me = team ? 'company' : 'seeker'
  const other = team ? thread.alias : thread.company
  const lastSent = messages.findLast((m) => m.side === me)?.id
  return (
    <div
      ref={scroll}
      className={styles.history}
      role="log"
      tabIndex={0}
      aria-label="Messages"
      aria-live="polite"
      aria-relevant="additions"
      onScroll={onScroll}
    >
      {messages.map((message, index) => {
        const date = new Date(message.sentAt)
        const newDay =
          !index || new Date(messages[index - 1].sentAt).toDateString() !== date.toDateString()
        const mine = message.side === me
        return (
          <div key={message.id} className={mine ? styles.mine : styles.theirs}>
            {newDay && (
              <div className={styles.date}>
                <span>{today(message.sentAt) ? 'Today' : fullDate.format(date)}</span>
              </div>
            )}
            <div className={styles.bubble} dir="auto">
              <span className="sr">{mine ? 'You' : other} sent </span>
              {message.body}
            </div>
            <div className={styles.stamp}>
              <time dateTime={message.sentAt}>{clock.format(date)}</time>
              {mine &&
                message.id === lastSent &&
                (message.lastRead ? (
                  <>
                    <CheckCheck aria-hidden />
                    Seen
                  </>
                ) : (
                  <>
                    <Check aria-hidden />
                    Sent
                  </>
                ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Conversation({
  userId,
  team,
  threadId,
  onBack,
  onChange,
}: Scope & {
  threadId: string
  onBack: () => void
  onChange: () => void
}) {
  const { data, error, refresh } = useMailboxQuery<ConversationData>(
    userId,
    'thread',
    team?.id,
    threadId,
  )
  const [nearBottom, setNearBottom] = useState(true)
  const [readThrough, setReadThrough] = useState('')
  const [blocking, setBlocking] = useState(false)
  const pendingBlock = useOperation()
  const [blockError, setBlockError] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const latest = data?.messages.at(-1)
  const thread = data?.thread
  function toBottom() {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
    setNearBottom(true)
  }
  useLayoutEffect(() => {
    if (nearBottom) toBottom()
  }, [latest?.id, nearBottom])
  useEffect(() => {
    if (!thread?.unread || !latest || !nearBottom || document.hidden || readThrough === latest.id) return
    const request = new AbortController()
    void network(
      userId,
      { kind: 'read', ...(team && { teamId: team.id }), threadId, lastMessageId: latest.id },
      request.signal,
    )
      .then(() => {
        if (request.signal.aborted) return
        setReadThrough(latest.id)
        onChange()
        refreshBadge()
      })
      .catch((e) => {
        if (!request.signal.aborted) denied(e, userId, team?.id)
      })
    function pause() {
      if (document.hidden) request.abort()
    }
    document.addEventListener('visibilitychange', pause)
    return () => {
      request.abort()
      document.removeEventListener('visibilitychange', pause)
    }
  }, [thread, latest, nearBottom, readThrough, userId, team?.id, threadId, onChange])
  async function toggle() {
    if (!thread || team || blocking || pendingBlock.current) return
    const request = new AbortController()
    pendingBlock.current = request
    setBlocking(true)
    setBlockError('')
    try {
      await network(userId, { kind: 'block', threadId, blocked: !thread.blocked }, request.signal)
      if (request.signal.aborted) return
      onChange()
      refresh()
    } catch (e) {
      if (!request.signal.aborted && !denied(e, userId))
        setBlockError('Couldn’t update your block setting. Please try again.')
    } finally {
      pendingBlock.current = null
      if (!request.signal.aborted) setBlocking(false)
    }
  }
  if (!data || !thread)
    return (
      <div className={styles.detail}>
        <div className={styles.title}>
          <Back onBack={onBack} />
          <h2>Conversation</h2>
        </div>
        <Waiting error={error} retry={refresh} />
      </div>
    )
  const name = team ? thread.alias : thread.company
  const canSend = thread.canReply && !thread.blocked
  return (
    <section className={styles.detail} aria-label={'Conversation with ' + name}>
      <div className={styles.title}>
        <Back onBack={onBack} />
        <Avatar name={name} />
        <div className={styles.who}>
          <h2 title={name}>{name}</h2>
          <p title={thread.title}>{thread.title}</p>
        </div>
        {!team && (
          <button className={styles.block} onClick={toggle} disabled={blocking}>
            <Ban aria-hidden />
            {thread.blocked ? 'Unblock' : 'Block'}
          </button>
        )}
      </div>
      <div className={styles.identity}>
        {team ? (
          <>
            <LockKeyhole aria-hidden />
            Replying as {team.name}
          </>
        ) : (
          <>
            <ShieldAlert aria-hidden />
            {thread.verified ? 'Verified company' : 'Unverified company'} · You appear as {thread.alias}
          </>
        )}
      </div>
      {error && (
        <div className={styles.error} role="alert">
          Refresh failed.
          <button className="textBtn" onClick={refresh}>
            Retry
          </button>
        </div>
      )}
      {blockError && (
        <p className={styles.error} role="alert">
          {blockError}
        </p>
      )}
      <div className={styles.timeline}>
        <History
          messages={data.messages}
          team={team}
          thread={thread}
          scroll={scroll}
          onScroll={() => {
            const el = scroll.current
            if (el) setNearBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 30)
          }}
        />
        {!nearBottom && (
          <button className={styles.jump} onClick={toBottom}>
            Latest messages <ArrowDown aria-hidden />
          </button>
        )}
      </div>
      {canSend ? (
        <Composer
          userId={userId}
          team={team}
          threadId={threadId}
          disabled={blocking}
          onSent={() => {
            setNearBottom(true)
            refresh()
            onChange()
          }}
        />
      ) : (
        <p className={styles.closed} role="status">
          <LockKeyhole aria-hidden />
          {thread.blocked && !team
            ? 'You blocked this conversation. Unblock to exchange messages again.'
            : 'Replies are off for this conversation.'}
        </p>
      )}
    </section>
  )
}

function Mailbox({ userId, team, contact, onExit }: Props) {
  const { data, error, refresh, clear } = useMailboxQuery<{ threads: Thread[] }>(
    userId,
    'inbox',
    team?.id,
  )
  const [query, setQuery] = useState('')
  const [selected, select] = useState<string | null>(null)
  const [starting, setStarting] = useState(!!contact && !team)
  const threads = data?.threads ?? []
  const frame = useRef<HTMLDivElement>(null)
  useKeyboard(frame)
  const unread = threads.filter((t) => t.unread).length
  const previousUnread = useRef<number | null>(null)
  useEffect(() => {
    if (!data) return
    if (previousUnread.current !== null && previousUnread.current !== unread) refreshBadge()
    previousUnread.current = unread
  }, [unread, data])
  const search = query.trim().toLowerCase()
  const shown = threads.filter((t) =>
    [t.alias, t.company, t.title, t.last].some((v) => v.toLowerCase().includes(search)),
  )
  const existing = starting && contact ? threads.find((t) => t.jobId === contact.jobId)?.id : undefined
  useLayoutEffect(() => {
    if (starting && existing) {
      setStarting(false)
      select(existing)
    }
  }, [starting, existing])
  const current = selected || existing
  const vanished = !!(current && data && !threads.some((t) => t.id === current))
  useLayoutEffect(() => {
    if (vanished) window.dispatchEvent(new Event(lostEvent(userId, team?.id)))
  }, [vanished, userId, team?.id])
  const open = starting || !!current
  function back() {
    if (contact && starting) onExit()
    else select(null)
  }
  function show(id: string) {
    setStarting(false)
    select(id)
  }
  function sent(id: string) {
    clear()
    show(id)
    setQuery('')
    refresh()
  }
  if (vanished) return null
  return (
    <div className={styles.frame} ref={frame}>
      <div className={styles.mailbox} data-open={open}>
        <section className={styles.index} aria-label="Conversation list">
          <div className={styles.indexHeader}>
            <div className={styles.heading}>
              <h2>{team ? 'Team inbox' : 'My inbox'}</h2>
              {!!unread && <b aria-label={unread + ' unread conversations'}>{unread}</b>}
              <button aria-label="Exit inbox" className="round" onClick={onExit}>
                <X aria-hidden />
              </button>
            </div>
            {team && <p title={team.name}>{team.name}</p>}
            <div className={styles.search}>
              <Search aria-hidden />
              <input
                type="search"
                value={query}
                aria-label="Search conversations"
                placeholder="Search conversations"
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          {data && error && (
            <div className={styles.error} role="alert">
              Refresh failed.
              <button className="textBtn" onClick={refresh}>
                Retry
              </button>
            </div>
          )}
          {!data ? (
            <Waiting error={error} retry={refresh} />
          ) : !shown.length ? (
            <div className={styles.center}>
              <Mail aria-hidden />
              <h3>{search ? 'No matches' : 'No messages yet'}</h3>
              <p>
                {search
                  ? 'Try another name or role.'
                  : team
                    ? 'When a candidate writes about a job, their message will appear here.'
                    : 'Start a conversation from a job with a message button.'}
              </p>
              {search && (
                <button className="textBtn" onClick={() => setQuery('')}>
                  Clear search
                </button>
              )}
            </div>
          ) : (
            <div className={styles.threads}>
              {shown.map((t) => {
                const name = team ? t.alias : t.company
                return (
                  <button
                    className={styles.row}
                    key={t.id}
                    onClick={() => show(t.id)}
                    aria-current={current === t.id ? 'true' : undefined}
                  >
                    <Avatar name={name} />
                    <span className={styles.preview}>
                      <span className={styles.byline}>
                        <strong>{name}</strong>
                        <time dateTime={t.updatedAt}>
                          {today(t.updatedAt)
                            ? clock.format(new Date(t.updatedAt))
                            : shortDate.format(new Date(t.updatedAt))}
                        </time>
                      </span>
                      <span>{t.title}</span>
                      <span className={styles.snippet}>{t.last}</span>
                    </span>
                    {t.unread && (
                      <span className={styles.dot}>
                        <span className="sr">Unread</span>
                      </span>
                    )}
                    {t.blocked && <Ban className={styles.muted} aria-label="Blocked" />}
                  </button>
                )
              })}
            </div>
          )}
        </section>
        <div className={styles.pane}>
          {current ? (
            <Conversation
              key={current}
              userId={userId}
              team={team}
              threadId={current}
              onBack={back}
              onChange={refresh}
            />
          ) : starting && contact && !team ? (
            data ? (
              <Introduction userId={userId} contact={contact} onBack={back} onSent={sent} />
            ) : (
              <div className={styles.detail}>
                <div className={styles.title}>
                  <Back onBack={back} />
                  <h2>New message</h2>
                </div>
                <Waiting error={error} retry={refresh} />
              </div>
            )
          ) : (
            <div className={styles.center}>
              <Illustration />
              <h2>{threads.length ? 'Choose a conversation' : 'A little room for questions'}</h2>
              <p>
                {threads.length
                  ? 'Select a thread to see the full conversation about that job.'
                  : team
                    ? 'Your team can reply once a candidate starts a conversation.'
                    : 'Message a hiring team about a role. Your profile stays private, and sending a message never submits an application.'}
              </p>
              {!threads.length && (
                <button className="btn yellow" onClick={onExit}>
                  <ArrowLeft aria-hidden />
                  Go back
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function AccessBoundary(props: Props) {
  const [lost, setLost] = useState(false)
  const event = lostEvent(props.userId, props.team?.id)
  useLayoutEffect(() => {
    const reset = () => setLost(true)
    window.addEventListener(event, reset)
    return () => window.removeEventListener(event, reset)
  }, [event])
  if (!lost) return <Mailbox {...props} />
  return (
    <div className={styles.frame}>
      <section className={styles.lost}>
        <div className={styles.center}>
          <LockKeyhole aria-hidden />
          <h2>Conversation unavailable</h2>
          <p role="alert">Your session or access may have changed. Reopen your inbox to check.</p>
          <button className="btn yellow" onClick={props.onExit}>
            <ArrowLeft aria-hidden />
            Exit inbox
          </button>
        </div>
      </section>
    </div>
  )
}

export default function Inbox(props: Props) {
  const scope = JSON.stringify([props.userId, props.team?.id, props.contact?.jobId])
  return <AccessBoundary key={scope} {...props} />
}

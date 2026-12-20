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
  FileCheck2,
  LockKeyhole,
  Mail,
  MessageCircleMore,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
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
  initialThreadId?: string
  directCount?: number
  onTeamInbox?: () => void
  onDiscover?: () => void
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

function EmptyMailbox({
  team,
  directCount,
  onTeamInbox,
  onDiscover,
  onExit,
}: Pick<Props, 'team' | 'directCount' | 'onTeamInbox' | 'onDiscover' | 'onExit'>) {
  const noPosts = directCount === 0
  const discover = !team && onDiscover
  return (
    <section className={styles.empty}>
      <div className={styles.heading}>
        <h2>{team ? 'Team inbox' : 'My inbox'}</h2>
        <button aria-label="Exit inbox" className="round" onClick={onExit}>
          <X aria-hidden />
        </button>
      </div>
      <div className={styles.center}>
        <Illustration />
        <h2>No messages yet</h2>
        {team ? (
          <p>
            Applications and questions about your jobs will appear here. You can also introduce your team
            to candidates who opted in, then follow up once they reply.
          </p>
        ) : noPosts && onTeamInbox ? (
          <>
            <p>
              Only your hiring team has direct jobs here right now. You can’t apply to or message your
              own team.
            </p>
            <p>Open the team inbox for questions and applications from candidates.</p>
            <button type="button" className="btn ink" onClick={onTeamInbox}>
              <Mail aria-hidden />
              Open team inbox
            </button>
          </>
        ) : (
          <>
            <p>
              {noPosts && 'No direct jobs are available right now. '}
              {noPosts ? 'When one appears, open it' : 'Open a job in Direct posts'} and choose{' '}
              <strong>Message team</strong> to ask the company a question. Sending a message doesn’t
              submit an application.
            </p>
            {noPosts && <p>You can still browse other jobs and apply on employers’ websites.</p>}
          </>
        )}
        <button className="btn yellow" onClick={discover || onExit}>
          {discover ? <Search aria-hidden /> : <ArrowLeft aria-hidden />}
          {team
            ? 'Back to Hiring'
            : !discover
              ? 'Go back'
              : noPosts
                ? 'Browse jobs'
                : 'Find direct jobs'}
        </button>
      </div>
    </section>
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
            The team sees your chosen name, messages and read receipts. Sending a message won’t share
            your email, profile or saved jobs.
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
        <div className={styles.caution} data-verified={!!contact.verified}>
          {contact.verified ? <ShieldCheck aria-hidden /> : <ShieldAlert aria-hidden />}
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
  onIgnore,
  scroll,
  onScroll,
}: {
  messages: Message[]
  team?: Team
  thread: Thread
  onIgnore: () => void
  scroll: RefObject<HTMLDivElement | null>
  onScroll: () => void
}) {
  const me = team ? 'company' : 'seeker'
  const other = team ? thread.alias : thread.company
  const lastSent = messages.findLast((m) => m.side === me)?.id
  const invitation = !team && thread.introduced && thread.pending && !thread.blocked
  return (
    <div
      ref={scroll}
      className={styles.history}
      tabIndex={0}
      role="region"
      aria-label="Conversation history"
      onScroll={onScroll}
    >
      {thread.introduced && !invitation && (
        <p className={styles.origin}>
          <Mail aria-hidden />
          {team ? 'Your team sent an introduction' : 'Company introduction'}
        </p>
      )}
      <div role="log" aria-label="Messages" aria-live="polite" aria-relevant="additions">
        {messages.map((message, index) => {
          const date = new Date(message.sentAt)
          const newDay =
            !index || new Date(messages[index - 1].sentAt).toDateString() !== date.toDateString()
          const mine = message.side === me
          return (
            <div key={message.id} className={mine ? styles.mine : styles.theirs}>
              {newDay && !invitation && (
                <div className={styles.date}>
                  <span>{today(message.sentAt) ? 'Today' : fullDate.format(date)}</span>
                </div>
              )}
              <div className={styles.bubble} data-application={!!message.application} dir="auto">
                {message.application && (
                  <strong className={styles.applicationNote}>
                    <FileCheck2 aria-hidden />
                    Application note
                  </strong>
                )}
                <span className="sr">{mine ? 'You' : other} sent </span>
                {message.body}
              </div>
              <div className={styles.stamp}>
                <time dateTime={message.sentAt}>
                  {invitation && (today(message.sentAt) ? 'Today' : fullDate.format(date)) + ' · '}
                  {clock.format(date)}
                </time>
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
      {invitation && (
        <div className={styles.invitation} role="note" aria-label="Company introduction">
          <div>
            <Mail aria-hidden />
            <strong>Company introduction</strong>
            <button type="button" onClick={onIgnore} title="Return to your inbox without replying">
              Ignore
            </button>
          </div>
          <p>Replying lets this team follow up here, even if you opt out of new introductions.</p>
          <p>
            You share your alias, messages and read receipts. Replies don’t send emails or submit
            applications.
          </p>
        </div>
      )}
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
    if (!nearBottom || !scroll.current) return
    toBottom()
    // Keep the latest message in view as the composer, keyboard or disclosure resizes.
    const observer = new ResizeObserver(toBottom)
    observer.observe(scroll.current)
    return () => observer.disconnect()
  }, [latest?.id, nearBottom, thread?.pending, thread?.blocked])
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
  const pending = thread.introduced && thread.pending
  const canSend =
    thread.canReply && !thread.blocked && (!team || (!pending && thread.companyCanSend !== false))
  const waiting = team && pending && !thread.blocked
  const blockLabel = thread.blocked ? 'Unblock' : 'Block'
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
          <button
            className={styles.block}
            onClick={toggle}
            disabled={blocking}
            title={blockLabel + ' messages across all jobs at this company. Your history stays here.'}
          >
            <Ban aria-hidden />
            <span>
              {blockLabel}
              <small aria-hidden>All jobs</small>
            </span>
          </button>
        )}
      </div>
      <div className={styles.identity} data-verified={!!thread.verified}>
        {thread.verified ? <ShieldCheck aria-hidden /> : <ShieldAlert aria-hidden />}
        {thread.verified ? 'Verified company' : 'Unverified company'} ·{' '}
        {team ? 'Replying as ' + team.name : 'Chatting as ' + thread.alias}
      </div>
      {thread.appliedAt && (
        <div className={styles.receipt} role="status">
          <FileCheck2 aria-hidden />
          <strong>Application submitted</strong>
          <time dateTime={thread.appliedAt}>{fullDate.format(new Date(thread.appliedAt))}</time>
        </div>
      )}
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
          onIgnore={onBack}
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
      {canSend && !team && thread.introduced && !pending && thread.companyCanSend === false && (
        <p className={styles.paused} role="status">
          You can still write, but the team can’t reply right now.
        </p>
      )}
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
            ? 'You blocked this company across all jobs. Your history stays here. Unblock to exchange messages again.'
            : waiting
              ? 'Waiting for a reply. Your team can follow up once the candidate responds.'
              : 'Replies are off for this conversation.'}
        </p>
      )}
    </section>
  )
}

function Mailbox({
  userId,
  team,
  contact,
  initialThreadId,
  onExit,
  onDiscover,
  directCount,
  onTeamInbox,
}: Props) {
  const { data, error, refresh, clear } = useMailboxQuery<{ threads: Thread[] }>(
    userId,
    'inbox',
    team?.id,
  )
  const [query, setQuery] = useState('')
  const [applicationsOnly, setApplicationsOnly] = useState(false)
  const [selected, select] = useState<string | null>(initialThreadId || null)
  const [starting, setStarting] = useState(!!contact && !team && !initialThreadId)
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
  const shown = threads.filter(
    (t) =>
      (!applicationsOnly || t.appliedAt) &&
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
  if (!open && data && !error && !threads.length) {
    return (
      <div className={styles.frame} ref={frame}>
        <EmptyMailbox
          onTeamInbox={onTeamInbox}
          team={team}
          directCount={directCount}
          onDiscover={onDiscover}
          onExit={onExit}
        />
      </div>
    )
  }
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
            {team && (
              <div className={styles.filters} role="group" aria-label="Filter conversations">
                <button aria-pressed={!applicationsOnly} onClick={() => setApplicationsOnly(false)}>
                  All
                </button>
                <button aria-pressed={applicationsOnly} onClick={() => setApplicationsOnly(true)}>
                  <FileCheck2 aria-hidden />
                  Applications
                </button>
              </div>
            )}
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
              <h3>
                {search ? 'No matches' : applicationsOnly ? 'No applications yet' : 'No messages yet'}
              </h3>
              <p>
                {search
                  ? 'Try another name or role.'
                  : applicationsOnly
                    ? 'When someone applies directly to one of your jobs, their application will appear here.'
                    : team
                      ? 'Candidate messages and introductions from your team will appear here.'
                      : 'Message a team from a job listing or opt in to company introductions.'}
              </p>
              {search && (
                <button className="textBtn" onClick={() => setQuery('')}>
                  Clear search
                </button>
              )}
              {applicationsOnly && !search && (
                <button className="textBtn" onClick={() => setApplicationsOnly(false)}>
                  Show all conversations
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
                      {t.appliedAt ? (
                        <span className={styles.tag} data-application="true">
                          Application
                        </span>
                      ) : (
                        t.introduced &&
                        t.pending &&
                        !t.blocked && (
                          <span className={styles.tag}>
                            {team ? 'Introduction sent' : 'Company introduction'}
                          </span>
                        )
                      )}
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
          {open && !data ? (
            <div className={styles.detail}>
              <div className={styles.title}>
                <Back onBack={back} />
                <h2>{current ? 'Conversation' : 'New message'}</h2>
              </div>
              <Waiting error={error} retry={refresh} />
            </div>
          ) : current ? (
            <Conversation
              key={current}
              userId={userId}
              team={team}
              threadId={current}
              onBack={back}
              onChange={refresh}
            />
          ) : starting && contact && !team ? (
            <Introduction userId={userId} contact={contact} onBack={back} onSent={sent} />
          ) : (
            <div className={styles.center}>
              <Illustration />
              <h2>{applicationsOnly ? 'Review applications' : 'Choose a conversation'}</h2>
              <p>
                {applicationsOnly
                  ? 'Select a candidate to read their application note and conversation.'
                  : 'Select a thread to see the full conversation about that job.'}
              </p>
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
  const scope = JSON.stringify([
    props.userId,
    props.team?.id,
    props.contact?.jobId,
    props.initialThreadId,
  ])
  return <AccessBoundary key={scope} {...props} />
}

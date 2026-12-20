import { useEffect, useRef, useState } from 'react'
import { emptyState, type Change, type State, type Job } from '../lib/types'
import { reduceChange } from '../lib/changes'

type Entry = { revision: number; change: Change; requestId: string }
export function useAccount(userId: string | null, database: boolean) {
  const sync = !!userId && database
  const [state, setState] = useState<State>(emptyState)
  const [status, setStatus] = useState<'ready' | 'busy' | 'failed' | 'loading'>(
    sync ? 'loading' : 'ready',
  )
  const [warning, setWarning] = useState('')
  const local = useRef(emptyState)
  const queue = useRef<Entry[]>([])
  const active = useRef(false)
  const generation = useRef(0)
  async function reload(message = '') {
    const token = ++generation.current
    setStatus('loading')
    try {
      const response = await fetch('/api/state', { cache: 'no-store' })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (token !== generation.current) return
      if (data.userId !== userId) throw Error()
      queue.current = []
      local.current = data.state
      setState(data.state)
      setWarning(message)
      setStatus('ready')
    } catch {
      if (token === generation.current) {
        setStatus('failed')
        setWarning('Couldn’t load your account. Retry before making changes.')
      }
    }
  }
  useEffect(() => {
    if (sync) void reload()
    return () => {
      ++generation.current
    }
  }, [sync, userId])
  useEffect(() => {
    function before(e: BeforeUnloadEvent) {
      if (queue.current.length) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [])
  async function drain() {
    if (active.current) return
    active.current = true
    const token = generation.current
    setStatus('busy')
    try {
      while (queue.current.length) {
        const entry = queue.current[0]
        const response = await fetch('/api/state', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-seeker': userId! },
          body: JSON.stringify(entry),
          signal: AbortSignal.timeout(20000),
        })
        if (token !== generation.current) return
        if (response.status === 409 || response.status === 410 || response.status === 400) {
          await reload(
            response.status === 409
              ? 'Your account changed elsewhere. Latest progress restored. Check recent changes.'
              : 'A change couldn’t be saved. Latest progress restored.',
          )
          return
        }
        if (!response.ok) throw Error()
        queue.current.shift()
      }
      setStatus('ready')
      setWarning('')
    } catch {
      if (token === generation.current) {
        setStatus('failed')
        setWarning('Changes pending. Retry sync before leaving this page.')
      }
    } finally {
      active.current = false
    }
  }
  function change(c: Change, job?: Job) {
    if (status === 'failed' || status === 'loading') return false
    const revision = local.current.revision
    local.current = reduceChange(local.current, c, job)
    setState(local.current)
    setWarning('')
    if (sync) {
      queue.current.push({ revision, change: c, requestId: crypto.randomUUID() })
      void drain()
    }
    return true
  }
  return {
    state,
    change,
    status,
    warning,
    reload,
    retry: () => (queue.current.length ? drain() : reload()),
    dismiss: () => setWarning(''),
  }
}

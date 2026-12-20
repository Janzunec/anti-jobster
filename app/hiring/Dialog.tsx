'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import s from './Hiring.module.css'

export default function Dialog({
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

'use client'

import { Building2, ChevronDown, UserRound } from 'lucide-react'
import type { Team } from '../lib/network'
import s from './workspace-switch.module.css'

type Props = {
  team: Team | null
  hiring: boolean
  onOpen: () => void
}

export default function WorkspaceSwitch({ team, hiring, onOpen }: Props) {
  const name = hiring ? team?.name || 'Hiring' : 'Personal'
  const Icon = hiring ? Building2 : UserRound
  return (
    <button
      type="button"
      className={s.trigger}
      data-hiring={hiring}
      aria-haspopup="dialog"
      aria-label={'Switch workspace, ' + name}
      title={'Switch workspace, ' + name}
      onClick={onOpen}
    >
      <span className={s.icon}>
        <Icon aria-hidden />
      </span>
      <span className={s.label}>
        <small>Workspace</small>
        <strong>{name}</strong>
      </span>
      <ChevronDown className={s.chevron} aria-hidden />
    </button>
  )
}

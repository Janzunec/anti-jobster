import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { play as cue, press, release, setEnabled, unlock } from 'cuelume'

const preferenceKey = 'anti-jobster.sound'
const tap = { theme: 'mech', volume: 0.48 } as const

export function useSounds(jobDetails: boolean) {
  const [enabled, showEnabled] = useState(false)
  const [available, setAvailable] = useState(true)
  const pressed = useRef<Element | null>(null)
  const preference = useRef<string | null>(null)

  useEffect(() => {
    if (!window.AudioContext) {
      setAvailable(false)
      return
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      const active = preference.current ? preference.current === 'on' : !reduce.matches
      showEnabled(active)
      setEnabled(active)
    }
    const read = () => {
      try {
        preference.current = localStorage.getItem(preferenceKey)
      } catch {
        // A private browser may disallow local storage. Keep the tab's preference.
      }
      sync()
    }
    read()
    reduce.addEventListener('change', sync)
    window.addEventListener('storage', read)
    return () => {
      reduce.removeEventListener('change', sync)
      window.removeEventListener('storage', read)
      setEnabled(false)
    }
  }, [])

  // One short mechanical latch per accepted decision, across every input method.
  function play(action: 'tap' | 'pass' | 'save') {
    if (!enabled) return
    if (action === 'tap') cue('tap', tap)
    else if (action === 'save') cue('open', { theme: 'mech', volume: 0.44 })
    else cue('close', { theme: 'mech', volume: 0.4 })
  }

  function toggle() {
    preference.current = enabled ? 'off' : 'on'
    showEnabled(!enabled)
    setEnabled(!enabled)
    if (!enabled) {
      void unlock()
      cue('tap', tap)
    }
    try {
      localStorage.setItem(preferenceKey, preference.current)
    } catch {
      // The in-memory setting still works.
    }
  }

  // Scope delegation to this workspace. The card, pass/save controls and sound
  // switch own their cues. Never play while typing in a field or dragging a card.
  function control(e: MouseEvent) {
    if (!enabled) return null
    const target = (e.target as Element).closest('button:enabled,a[href],input[type=checkbox]:enabled')
    if (!target || !e.currentTarget.contains(target) || target.hasAttribute('data-own-cue')) return null
    if (jobDetails && target.matches('.modalFoot button')) return null
    return target
  }
  const events = {
    onPointerDownCapture(e: PointerEvent) {
      pressed.current = null
      if (e.pointerType !== 'mouse' || !e.isPrimary || e.button !== 0) return
      const target = control(e)
      if (target?.matches('button')) {
        pressed.current = target
        press('tap', { ...tap, input: 'mouse' })
      }
    },
    onPointerCancelCapture() {
      pressed.current = null
    },
    onClickCapture(e: MouseEvent) {
      const target = control(e)
      const down = pressed.current
      pressed.current = null
      if (!target) return
      if (down && e.detail > 0) {
        if (target === down) release('tap')
        return
      }
      const pointer = (e.nativeEvent as globalThis.PointerEvent).pointerType
      const input =
        e.detail === 0 ? 'keyboard' : pointer === 'touch' || pointer === 'pen' ? pointer : 'mouse'
      cue('tap', { ...tap, input })
    },
  }
  return { enabled, available, toggle, play, events }
}

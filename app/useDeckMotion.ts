import { useLayoutEffect, useRef } from 'react'

// The live card can change immediately, even during a flight. A frozen copy
// belongs to the viewport so the deck's stacking and clipping don't affect it.
function fly(node: HTMLElement, save: boolean, flights: Map<Animation, HTMLElement>) {
  if (!node.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const style = getComputedStyle(node)
  const box = node.getBoundingClientRect()
  const width = parseFloat(style.width)
  const height = parseFloat(style.height)
  const cx = box.left + box.width / 2
  const cy = box.top + box.height / 2
  const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform)
  const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
  const scale = parseFloat(style.scale) || 1
  const direction = save ? 1 : -1
  // The half-diagonal covers every corner, even if the drag started at an angle.
  const distance = Math.max(0, save ? innerWidth - cx : cx) + Math.hypot(width, height) / 2 + 20
  const duration = Math.min(540, Math.max(360, 285 + distance * 0.17))
  const copy = node.cloneNode(true) as HTMLElement
  copy.classList.remove('jobCard')
  copy.dataset.flight = node.dataset.id
  delete copy.dataset.id
  copy.dataset.swipe = save ? 'save' : 'pass'
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  Object.assign(copy.style, {
    position: 'fixed',
    pointerEvents: 'none',
    zIndex: '20',
    left: cx - width / 2 + 'px',
    top: cy - height / 2 + 'px',
    width: width + 'px',
    height: height + 'px',
    animation: 'none',
    transition: 'none',
    transform: 'none',
  })
  copy.style.setProperty('--swipe', '1')
  document.body.append(copy)

  // Carry the current finger position, tilt and in-progress arrival scale
  // through release. Lift slightly, then arc down past the edge without fading.
  const frames = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8
    const x = t * direction * distance
    const y = t * (140 * t - 116)
    const tilt = angle + (direction * 14 - angle) * t
    return {
      transform: `translate3d(${x}px, ${y}px, 0) rotate(${tilt}deg) scale(${scale + (1 - scale) * t})`,
    }
  })
  const motion = copy.animate(frames, {
    duration,
    easing: 'cubic-bezier(.30,.06,.55,1)',
    fill: 'both',
  })
  flights.set(motion, copy)
  motion.onfinish = motion.oncancel = () => {
    copy.remove()
    flights.delete(motion)
  }
}

export function useDeckMotion(onDeck: boolean, revision: number) {
  const card = useRef<HTMLElement>(null)
  const flights = useRef(new Map<Animation, HTMLElement>())
  // Guard two handlers targeting the same render, never block the next job.
  const committed = useRef(false)
  useLayoutEffect(() => {
    committed.current = false
  }, [revision, onDeck])

  function clear() {
    for (const [motion, copy] of flights.current) {
      motion.cancel()
      copy.remove()
    }
    flights.current.clear()
  }
  useLayoutEffect(() => {
    if (!onDeck) return
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    preference.addEventListener('change', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      preference.removeEventListener('change', clear)
      document.removeEventListener('visibilitychange', clear)
      clear()
    }
  }, [onDeck])

  function leave(save: boolean) {
    committed.current = true
    if (card.current) fly(card.current, save, flights.current)
  }
  function undo() {
    committed.current = true
    clear()
  }
  return { card, committed, leave, undo }
}

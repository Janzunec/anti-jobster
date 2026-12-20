'use client'

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { publicView } from '../lib/web-analytics'

function beforeSend(event: BeforeSendEvent) {
  return publicView(event, window.location.href, document.referrer)
}

export function WebAnalytics() {
  const path = usePathname()
  const [allowed, setAllowed] = useState<string | null>(null)
  useEffect(() => {
    const view = beforeSend({ type: 'pageview', url: path })
    setAllowed(view ? path : null)
  }, [path])
  if (path !== allowed) return null
  return <Analytics beforeSend={beforeSend} />
}

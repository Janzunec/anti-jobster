import type { BeforeSendEvent } from '@vercel/analytics/next'

const publicPaths = new Set(['/', '/promo', '/privacy'])

// Check the document as well as the SDK event. The SDK can derive a route
// from search parameters and may collect the document referrer independently.
export function publicView(
  event: BeforeSendEvent,
  currentUrl: string,
  referrer: string,
): BeforeSendEvent | null {
  if (event.type !== 'pageview') return null
  try {
    const current = new URL(currentUrl)
    const page = new URL(event.url, current.origin)
    const canonical = current.origin + current.pathname
    if (
      current.protocol !== 'https:' ||
      !publicPaths.has(current.pathname) ||
      current.href !== canonical ||
      page.href !== canonical
    )
      return null
    if (referrer) {
      const from = new URL(referrer)
      if (from.href !== from.origin + from.pathname) return null
      if (from.origin === current.origin ? !publicPaths.has(from.pathname) : from.pathname !== '/')
        return null
    }
    return { type: 'pageview', url: canonical }
  } catch {
    return null
  }
}

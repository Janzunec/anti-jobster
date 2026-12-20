import { clerkMiddleware } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { clerkConfigured, clerkProxy } from './lib/session'

export default clerkConfigured
  ? clerkMiddleware({
      proxyUrl: clerkProxy,
      frontendApiProxy: clerkProxy ? { enabled: true, path: clerkProxy } : undefined,
    })
  : () => NextResponse.next()
export const config = {
  matcher: [
    '/',
    '/api/state',
    '/api/setup',
    '/api/review',
    '/review',
    '/api/network',
    '/sign-in(.*)',
    '/sign-up(.*)',
    '/__clerk/:path*',
  ],
}

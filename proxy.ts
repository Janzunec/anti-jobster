import { clerkMiddleware } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { clerkConfigured } from './lib/session'

export default clerkConfigured ? clerkMiddleware() : () => NextResponse.next()
export const config = {
  matcher: ['/', '/api/state', '/sign-in(.*)', '/sign-up(.*)', '/__clerk/(.*)'],
}

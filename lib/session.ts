import { auth } from '@clerk/nextjs/server'
import { allowClerk } from './clerk-config'

// Public discovery works even on a fresh checkout. No demo user is ever trusted.
export const clerkConfigured = allowClerk({
  publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  secretKey: process.env.CLERK_SECRET_KEY,
  vercelEnv: process.env.VERCEL_ENV,
  targetEnv: process.env.VERCEL_TARGET_ENV,
})

// The Marketplace instance on the stable Vercel subdomain uses same-origin FAPI.
export const clerkProxy =
  clerkConfigured &&
  process.env.VERCEL_ENV === 'production' &&
  process.env.VERCEL_PROJECT_PRODUCTION_URL?.endsWith('.vercel.app')
    ? '/__clerk'
    : undefined

export async function seekerSession() {
  if (!clerkConfigured) return null
  const { userId, isAuthenticated, has } = await auth()
  if (!isAuthenticated || !userId) return null
  const plan = process.env.CLERK_GOLD_PLAN
  return { userId, gold: !!plan && has({ plan }) }
}

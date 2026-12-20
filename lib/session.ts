import { auth } from '@clerk/nextjs/server'

// Public discovery works even on a fresh checkout. No demo user is ever trusted.
export const clerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
)
export async function seekerSession() {
  if (!clerkConfigured) return null
  const { userId, isAuthenticated, has } = await auth()
  if (!isAuthenticated || !userId) return null
  const plan = process.env.CLERK_GOLD_PLAN
  return { userId, gold: !!plan && has({ plan }) }
}

type ClerkConfig = {
  publishableKey?: string
  secretKey?: string
  vercelEnv?: string
  targetEnv?: string
}

// Local builds and Vercel previews also run with NODE_ENV=production.
// Check key mode here and leave credential and session verification to Clerk.
export function allowClerk({
  publishableKey = '',
  secretKey = '',
  vercelEnv,
  targetEnv,
}: ClerkConfig): boolean {
  if (/^pk_live_\S+$/.test(publishableKey) && /^sk_live_\S+$/.test(secretKey)) return true
  const production = [vercelEnv, targetEnv].some((env) => env?.trim().toLowerCase() === 'production')
  return !production && /^pk_test_\S+$/.test(publishableKey) && /^sk_test_\S+$/.test(secretKey)
}

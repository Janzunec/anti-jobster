import { clerkConfigured } from '../../../lib/session'
import { redirect } from 'next/navigation'
import { SignIn } from '@clerk/nextjs'
import { Suspense } from 'react'

export default function SignInPage() {
  if (!clerkConfigured) redirect('/')
  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
      <Suspense>
        <SignIn />
      </Suspense>
    </div>
  )
}

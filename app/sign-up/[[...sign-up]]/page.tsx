import { clerkConfigured } from '../../../lib/session'
import { redirect } from 'next/navigation'
import { SignUp } from '@clerk/nextjs'
import { Suspense } from 'react'

export default function SignUpPage() {
  if (!clerkConfigured) redirect('/')
  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
      <Suspense>
        <SignUp />
      </Suspense>
    </div>
  )
}

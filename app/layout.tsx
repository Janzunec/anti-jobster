import { ClerkProvider } from '@clerk/nextjs'
import { clerkConfigured, clerkProxy } from '../lib/session'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/bricolage-grotesque/wght.css'
import '@fontsource/kalam/latin-700.css'
import './globals.css'

export const metadata = {
  title: 'Anti-Jobster — Discover jobs',
  description:
    'Give your scrolling a job. Explore roles, save your favorites and keep track of applications.',
}
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {clerkConfigured ? (
          <ClerkProvider
            appearance={{ variables: { colorPrimary: '#201e21', borderRadius: '14px' } }}
            proxyUrl={clerkProxy}
            signInUrl="/sign-in"
            signUpUrl="/sign-up"
            afterSignOutUrl="/"
          >
            {children}
          </ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  )
}

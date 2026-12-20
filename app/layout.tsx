import { WebAnalytics } from './web-analytics'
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
            localization={{
              signIn: {
                start: {
                  title: 'Sign in to Anti-Jobster',
                  titleCombined: 'Sign in to Anti-Jobster',
                  subtitle: 'Pick up where you left off.',
                  subtitleCombined: 'Pick up where you left off.',
                },
              },
              signUp: {
                start: {
                  title: 'Join Anti-Jobster',
                  titleCombined: 'Join Anti-Jobster',
                  subtitle: 'Keep your saved jobs and applications in one place.',
                  subtitleCombined: 'Keep your saved jobs and applications in one place.',
                },
              },
            }}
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
        {process.env.VERCEL_ENV === 'production' && <WebAnalytics />}
      </body>
    </html>
  )
}

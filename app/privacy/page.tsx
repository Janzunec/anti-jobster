import { ArrowLeft } from 'lucide-react'
import s from './privacy.module.css'

export const metadata = { title: 'Privacy policy · Anti-Jobster' }

export default function Privacy() {
  return (
    <main className={s.page}>
      <article>
        <a className={s.back} href="/">
          <ArrowLeft /> Back to Anti-Jobster
        </a>
        <img src="/mark.svg" width="68" height="68" alt="" />
        <h1>Privacy policy</h1>
        <p>
          Anti-Jobster helps you discover open roles, save jobs and track applications. You can browse as
          a guest. Saving a job does not send an application or contact an employer.
        </p>
        <h2>Signing in with Google or GitHub</h2>
        <p>
          Clerk handles authentication. If you choose Google, we request your Google account identifier,
          basic profile (such as your name and picture) and email address. GitHub sign-in requests read
          access to your profile and email addresses. Clerk uses this information to create or locate
          your account, show your profile and manage your login. Clerk stores connected account details
          and uses cookies to keep you signed in.
        </p>
        <p>
          The job database links your records to your Clerk user ID. Your sign-in profile is not used to
          rank jobs. The app does not request access to Gmail messages, Google Drive or GitHub
          repositories. We do not sell Google user data or use it for advertising.
        </p>
        <h2>Job search data</h2>
        <p>
          When signed in, your target role, skills, filters, decisions, saved listings, application
          status and notes are stored in Neon PostgreSQL so you can return on another device. Ranking
          runs in your browser. You can change preferences, turn off learning or clear passes in Profile.
          You can remove saved jobs and logged applications directly from their lists.
        </p>
        <p>
          Guest choices last only in this tab until you reload or switch accounts. Your sound setting is
          kept in this browser. Interview practice answers stay on the page and are included in copies
          you choose to print or download.
        </p>
        <h2>Setup, hiring and private conversations</h2>
        <p>
          We save setup drafts and the optional answers you choose to provide, including work history,
          education, skills, availability and job preferences. You can review or change them in Profile.
          Company teams cannot see those answers, your sign-in details, saves, passes or application
          notes.
        </p>
        <p>
          Company names, descriptions and websites can be shown publicly with published jobs. Company
          profiles start unverified. A platform reviewer may verify the company after checking
          representation. Review evidence and decisions are kept privately for the company owner and
          platform reviewer. A company owner can manage openings, see the team roster and create or
          revoke recruiter invitations. The first signed-in person who accepts a valid invitation joins
          as a recruiter. Share the link privately. We keep its digest on the server and may hold the
          link in your browser tab for up to 15 minutes while you sign in.
        </p>
        <p>
          When you choose to start a conversation, we store the display name you enter, the role,
          messages, timestamps and read status in Neon. The company owner and currently assigned
          recruiter can see this history, including after reassignment or closure. Removed recruiters
          lose access. Blocking a conversation stops replies and keeps the history. Messages are private
          to the participants and are not end-to-end encrypted. Avoid sharing sensitive information.
        </p>
        <h2>What other services receive</h2>
        <p>
          Vercel hosts the app. Vercel and Clerk may process network and device information, including
          your IP address, to deliver and secure the service. We fetch public job listings from employer
          boards without sending them your job history. Opening an employer link takes you to another
          site with its own privacy policy.
        </p>
        <p>
          We use <a href="https://vercel.com/docs/analytics/privacy-policy">Vercel Web Analytics</a> for
          aggregate visits and page views on Discover, the interview kit and this policy. Reports can
          include referring sites, countries, browsers and devices. We exclude sign-in and sign-up
          routes, URLs with queries or fragments, and activity such as job searches, saves and
          application updates. We never send setup answers, invitation codes or messages as analytics
          events.
        </p>
        <h2>Retention and your choices</h2>
        <p>
          Signing out leaves your information in your account for later visits. Search, company and
          messaging records remain until removed or cleared. Removing a connected login or deleting a
          Clerk identity does not automatically erase separate job records. To request access to or
          deletion of those records, use the app support contact shown on the Google consent screen.
          Never include a password or a verification code.
        </p>
        <p>
          You can also revoke access through{' '}
          <a href="https://myaccount.google.com/connections">Google connections</a> or{' '}
          <a href="https://github.com/settings/applications">GitHub authorized apps</a>.
        </p>
      </article>
    </main>
  )
}

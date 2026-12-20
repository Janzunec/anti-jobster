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
          a guest. Saving, passing and updating your tracker are private actions. You decide whether to
          share a recruiter card, send a message or submit an application.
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
          status and notes are stored in Neon PostgreSQL so you can return on another device. We also
          save setup drafts and optional answers about your work, education, availability and
          preferences. Job recommendations run in your browser. In Profile you can edit setup, turn off
          learning or clear passes. You can remove saved jobs and tracker entries directly from their
          lists.
        </p>
        <p>
          Guest swipes and tracker changes last until you reload or switch accounts. If you choose to
          apply or message before signing in, your tab may save the opening ID and which form to reopen
          for a 15-minute sign-in window. You still choose whether to submit it. Your sound setting stays
          in this browser. Interview practice answers stay on the page and in copies you choose to print
          or download.
        </p>
        <h2>Who can find you</h2>
        <p>
          <strong>Recruiter visibility is off by default.</strong> If you choose to share a card during
          setup or in Profile, you can preview the generated alias, target role and skills. Only the
          owner and the assigned recruiter for a matching published opening can see the card. They can
          see which skills or role overlap and whether they already have a conversation with you about
          that opening. The same alias appears across matching openings. Companies may be unverified.
        </p>
        <p>
          The server checks your shared role and skills against each opening. It also checks your saved
          filters and the locations, work arrangements and job types you chose during setup. Teams don’t
          receive these settings, other setup answers, sign-in details, saves, passes or private tracker
          notes. Your choices to save or pass do not affect who can find your card.
        </p>
        <p>
          Your shared card is separate from your private profile. Open{' '}
          <strong>Profile → Recruiter visibility</strong> to edit or hide it. Hiding clears the shared
          role and skills and stops new introductions. The alias stays linked to your account. Existing
          conversations, including introductions already delivered, remain in Inbox.
        </p>
        <h2>Messages, applications and blocking</h2>
        <p>
          For jobs posted directly here, you can message the company or submit an application even with
          your card hidden. An application sends your display name and application note to the company’s
          inbox and records the job in your private tracker. An existing chat uses its current display
          name. Editing or removing a tracker entry does not change or withdraw a sent application. Jobs
          imported from employer boards use the employer’s own application site.
        </p>
        <p>
          We store the opening, display name, messages, application notes, timestamps and read status in
          Neon. The company owner and currently assigned recruiter can read the thread. A replacement
          recruiter gains access to the existing history. Removed recruiters lose access. Closing the
          opening keeps existing conversations. Messages are not end-to-end encrypted. Avoid including
          sensitive information.
        </p>
        <p>
          A company can send one pending introduction at a time through your shared card. Reading or
          ignoring it leaves the conversation paused for the company. Replying or applying in that thread
          lets the team follow up, even after you hide your card. We record company and sender
          identifiers and send times to limit introductions.
        </p>
        <p>
          Use <strong>Block</strong> in Inbox to hide your card from that company and stop messages and
          new applications across all its openings. We keep the block and the conversation history. You
          can unblock the company in Inbox.
        </p>
        <h2>Hiring teams and verification</h2>
        <p>
          A company’s name, website, description and verification status can appear with its published
          jobs. Owners manage company details, openings, recruiter assignments and invitations. When
          Clerk Organizations is enabled, Clerk also processes company names, account and organization
          identifiers, membership and roles. We check membership against the team records in Neon.
        </p>
        <p>
          A recruiter invitation shows the company, role and display name before acceptance. A link works
          once and expires in 48 hours. Share it privately. We keep a digest on the server. Your tab may
          store the invitation code to resume the invitation during a 15-minute sign-in window. The owner
          sees the recruiter’s display name on the roster. Job seekers see company replies under the
          company name.
        </p>
        <p>
          Companies start unverified. An owner may request a review of their authority to represent the
          company. We record the company details, evidence, decisions and review dates. Only the owner
          and the platform reviewer can see the review notes in the app. Changing the company name or
          website resets the badge. Never submit passwords, identity documents or sensitive records as
          evidence.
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
          messaging records, applications and review history remain until removed or cleared. Removing a
          connected login or deleting a Clerk identity does not automatically erase separate records
          stored in Neon. To request access to or deletion of those records, use the app support contact
          shown on the Google consent screen. Never include a password or a verification code.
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

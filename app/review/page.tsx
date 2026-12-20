import { seekerSession } from '../../lib/session'
import Review from './Review'
export const dynamic = 'force-dynamic'
export const metadata = { title: 'Company verification · Anti-Jobster', robots: { index: false } }
export default async function ReviewPage() {
  const user = await seekerSession()
  return user ? (
    <Review userId={user.userId} />
  ) : (
    <div className="gate">
      <a className="btn yellow" href="/sign-in">
        Sign in to Anti-Jobster
      </a>
    </div>
  )
}

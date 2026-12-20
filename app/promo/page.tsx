import { ArrowUpRight } from 'lucide-react'
import Ticket from './ticket'
import s from './promo.module.css'

export const metadata = {
  title: 'Asian Lives Matter · Free interview prep kit | Anti-Jobster',
  description:
    'Use your code to unlock a free STAR worksheet, timed interview practice and a follow-up email template.',
}

export default function Promo() {
  return (
    <main className={s.page}>
      <div className={s.bar}>
        <a className="brand" href="/">
          <img width="42" height="42" alt="" src="/mark.svg" />
          Anti-Jobster
        </a>
        <a href="/" className={s.browse}>
          Browse jobs <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
      <Ticket />
    </main>
  )
}

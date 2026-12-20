'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Check,
  Download,
  Heart,
  LockKeyholeOpen,
  Mail,
  Pause,
  Play,
  Printer,
  RotateCcw,
  Ticket as TicketIcon,
  Timer,
} from 'lucide-react'
import { Sky } from '../art'
import s from './promo.module.css'

const steps = [
  {
    title: 'Situation',
    seconds: 15,
    prompt: 'Where were you? What went wrong or needed to change?',
    example: 'At our café, drinks were piling up at the pickup counter during the lunch rush.',
  },
  {
    title: 'Task',
    seconds: 10,
    prompt: 'What were you personally responsible for?',
    example: 'As shift lead, I needed to reduce mix-ups without adding another person to the shift.',
  },
  {
    title: 'Action',
    seconds: 45,
    prompt: 'What did you do, in what order, and why?',
    example:
      'I watched one rush and noticed people couldn’t hear names over the grinder. I numbered the cups to match receipts, marked a pickup lane with tape and showed the team how to call out both the number and the name.',
  },
  {
    title: 'Result',
    seconds: 20,
    prompt: 'What changed? Use a real number or a specific observation.',
    example:
      'We remade two drinks the next Friday, down from eight the Friday before. The manager kept the numbered cups.',
  },
]
const prompts = [
  'Tell me about a time you fixed a problem nobody had assigned to you.',
  'When did you disagree with a teammate? How did you reach a decision?',
  'Tell me about a mistake you made. What did you change afterward?',
  'Describe a time you had too much to do. How did you choose what came first?',
]
const review =
  'After each take, ask yourself what you did personally and how you know it helped. Try again with one less detail about the setup.'
const exampleTitle = 'How I cut down on drink mix-ups'
const template = `Subject: Thank you for the [role] conversation

Hi [name],

Thanks for telling me about [specific challenge] at [company]. I enjoyed hearing how your team [specific detail].

In my last [role or project], I [action and result]. I’d love to bring that experience to [team goal].

Is there anything else I can share before [next step]?

Best,
[your name]`

function Practice() {
  const [seconds, setSeconds] = useState(90)
  const [running, setRunning] = useState(false)
  const deadline = useRef(0)
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))
      setSeconds(left)
      if (!left) setRunning(false)
    }, 200)
    return () => window.clearInterval(id)
  }, [running])
  function toggle() {
    if (!running) {
      deadline.current = Date.now() + (seconds || 90) * 1000
      if (!seconds) setSeconds(90)
    }
    setRunning(!running)
  }
  return (
    <div className={s.clock}>
      <span role="timer">
        <Timer aria-hidden="true" />
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
      <button type="button" className="btn yellow" onClick={toggle}>
        {running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        {running ? 'Pause' : seconds === 90 ? 'Start' : seconds ? 'Resume' : 'Again'}
      </button>
      <button
        type="button"
        className="round"
        aria-label="Reset timer"
        onClick={() => {
          setSeconds(90)
          setRunning(false)
        }}
      >
        <RotateCcw aria-hidden="true" />
      </button>
      <span className="sr" role="status">
        {!seconds && 'Time’s up. Review your answer.'}
      </span>
    </div>
  )
}

function Workbook() {
  const title = useRef<HTMLHeadingElement>(null)
  const [answers, setAnswers] = useState(() => steps.map(() => ''))
  useEffect(() => {
    title.current?.focus()
  }, [])

  function download() {
    const text = [
      'ANTI-JOBSTER  /  Asian Lives Matter',
      'INTERVIEW PREP KIT',
      'My 90-second STAR story',
      ...steps.map(
        ({ title, seconds, prompt }, i) =>
          title +
          ' (' +
          seconds +
          ' seconds)\n' +
          prompt +
          '\n' +
          (answers[i].trim() || '_____________________________'),
      ),
      'Practice prompts',
      ...prompts.map((prompt, i) => i + 1 + '. ' + prompt),
      review,
      'Fictional example — ' + exampleTitle,
      ...steps.map(({ title, example }) => title + '\n' + example),
      'Follow-up email',
      template,
    ].join('\n\n')
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'anti-jobster-interview-kit.txt'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return (
    <div className={s.kit}>
      <div className={s.intro}>
        <div>
          <div className={s.unlocked}>
            <Check aria-hidden="true" /> Kit unlocked
          </div>
          <h1 tabIndex={-1} ref={title}>
            Interview prep kit
          </h1>
          <p className={s.printOnly}>Anti-Jobster · Asian Lives Matter</p>
        </div>
        <div className={s.actions}>
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer aria-hidden="true" /> Print
          </button>
          <button type="button" className="btn yellow" onClick={download}>
            <Download aria-hidden="true" />
            Download kit
          </button>
        </div>
      </div>
      <p className={s.notice}>
        Your answers stay in this tab. Print or download the text file before leaving to keep them.
      </p>
      <div className={s.columns}>
        <section className={s.sheet}>
          <h2>Your 90-second story</h2>
          <p>
            Pick one moment from work, school or volunteering. Write a few lines for each part of STAR.
          </p>
          {steps.map(({ title, seconds, prompt }, i) => (
            <div className={s.step} key={title}>
              <label htmlFor={'answer-' + i}>
                <b aria-hidden="true">{title[0]}</b>
                {title}
                <small>{seconds} sec</small>
              </label>
              <p id={'hint-' + i}>{prompt}</p>
              <textarea
                rows={i === 2 ? 4 : 2}
                id={'answer-' + i}
                aria-describedby={'hint-' + i}
                autoComplete="off"
                spellCheck={false}
                value={answers[i]}
                onChange={(event) => {
                  const next = [...answers]
                  next[i] = event.target.value
                  setAnswers(next)
                }}
              />
              <div className={s.printOnly}>{answers[i]}</div>
            </div>
          ))}
        </section>
        <div className={s.guides}>
          <section className={s.sheet}>
            <h2>Try it out loud</h2>
            <ol>
              {prompts.map((prompt) => (
                <li key={prompt}>{prompt}</li>
              ))}
            </ol>
            <Practice />
            <p>{review}</p>
          </section>
          <section className={s.sheet}>
            <span className={s.example}>Fictional example</span>
            <h2>{exampleTitle}</h2>
            {steps.map(({ title, example }) => (
              <p key={title}>
                <strong>{title}.</strong> {example}
              </p>
            ))}
          </section>
        </div>
      </div>
      <section className={s.mail}>
        <h2>
          <Mail aria-hidden="true" /> Follow-up email
        </h2>
        <p>Copy this draft and replace the brackets with details from your conversation.</p>
        <div>{template}</div>
      </section>
    </div>
  )
}

export default function Ticket() {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const code = useRef<HTMLInputElement>(null)

  function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = code.current?.value.trim().toUpperCase()
    if (value === 'ASIANLIVES') setOpen(true)
    else {
      setError(
        value
          ? 'That code didn’t match. Check the spelling and try again.'
          : 'Enter a promo code to unlock the kit.',
      )
      code.current?.focus()
      code.current?.select()
    }
  }

  if (open) return <Workbook />
  return (
    <div className={s.stage}>
      <div className={s.ticket}>
        <Sky />
        <div className={s.copy}>
          <p className={s.campaign}>
            <Heart aria-hidden="true" fill="#ff9a94" /> Asian Lives Matter
          </p>
          <h1>Interview prep kit</h1>
          <p>
            Turn one work story into a 90-second answer. Practice with a timer and take a follow-up email
            template with you.
          </p>
        </div>
        <form className={s.form} onSubmit={redeem} autoComplete="off">
          <label htmlFor="promo-code">Promo code</label>
          <div className={s.redeem}>
            <div>
              <TicketIcon aria-hidden="true" />
              <input
                id="promo-code"
                placeholder="Enter code"
                autoCapitalize="characters"
                spellCheck={false}
                aria-invalid={Boolean(error)}
                aria-describedby="code-error"
                ref={code}
                onChange={() => setError('')}
              />
            </div>
            <button type="submit" className="btn yellow">
              <LockKeyholeOpen aria-hidden="true" /> Unlock free kit
            </button>
          </div>
          <p role="alert" id="code-error">
            {error}
          </p>
          <small>Open to everyone. No account needed.</small>
        </form>
      </div>
    </div>
  )
}

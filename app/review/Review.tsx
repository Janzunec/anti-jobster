'use client'
import { useEffect, useState } from 'react'
import { BadgeCheck, Building2, ArrowLeft } from 'lucide-react'
import type { ReviewRow } from '../../lib/review'
export default function Review({ userId }: { userId: string }) {
  const [data, set] = useState<{ admin: boolean; rows: ReviewRow[] }>()
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [done, report] = useState('')
  async function load(row?: ReviewRow, action?: string, note?: string) {
    wait(true)
    fail('')
    report('')
    try {
      const r = await fetch('/api/review', {
        method: row ? 'POST' : 'GET',
        cache: 'no-store',
        headers: { 'x-seeker': userId, 'Content-Type': 'application/json' },
        body: row ? JSON.stringify({ teamId: row.id, version: row.version, action, note }) : undefined,
      })
      const d = await r.json()
      if (!r.ok) {
        fail(d.error)
        return
      }
      set(d)
      if (row)
        report(
          action === 'approve'
            ? 'Company verified.'
            : action === 'request'
              ? 'Request submitted.'
              : 'Decision recorded.',
        )
    } catch {
      fail('Couldn’t load reviews. Please retry.')
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  return (
    <div className="mainList" style={{ margin: 'auto', maxWidth: 820 }}>
      <a className="textBtn" href="/" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <ArrowLeft /> Anti-Jobster
      </a>
      <div>
        <h1>{data?.admin ? 'Company review' : 'Company verification'}</h1>
        <p>
          {data?.admin
            ? 'Platform reviewer · Check the company and evidence before deciding.'
            : 'Show that you represent your company. An Anti-Jobster reviewer checks each request.'}
        </p>
      </div>
      {done && (
        <p role="status" className="notice">
          {done}
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="textBtn" onClick={() => load()}>
            Retry
          </button>
        </p>
      )}
      {busy && <p role="status">Checking…</p>}
      {data && !data.rows.length && (
        <p>No companies to review. Only company owners can request verification.</p>
      )}
      {data?.rows.map((r) => {
        const decide = data.admin && (r.action === 'request' || r.owned || r.verified)
        const request = !decide && !r.verified && r.owned && r.action !== 'request'
        return (
          <article className="panel fields" key={r.id + r.version} style={{ overflowWrap: 'anywhere' }}>
            <h2>{r.name}</h2>
            <strong style={{ display: 'flex', gap: 6 }}>
              {r.verified ? (
                <>
                  <BadgeCheck />
                  Verified company
                </>
              ) : (
                <>
                  <Building2 />
                  {r.action === 'request' ? 'Awaiting review' : 'Unverified company'}
                </>
              )}
            </strong>
            <p>
              {r.website || 'No website listed'}
              {r.owned ? ' · You own this company' : ''}
            </p>
            {r.events.length > 0 && (
              <details open={r.action === 'request' || undefined}>
                <summary>Review history ({r.events.length})</summary>
                {r.events.map((e, i) => (
                  <div key={i} style={{ paddingBlock: 10 }}>
                    <small>
                      {new Date(e.date).toLocaleDateString()} · {e.action}
                    </small>
                    <p>{e.note}</p>
                  </div>
                ))}
              </details>
            )}
            {(request || decide) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement
                  if (button?.value)
                    void load(r, button.value, String(new FormData(e.currentTarget).get('note')))
                }}
                style={{ display: 'grid', gap: 12 }}
              >
                <label>
                  {decide ? 'Reason for decision' : 'Evidence of representation'}
                  <textarea
                    maxLength={1800}
                    minLength={12}
                    name="note"
                    required
                    rows={3}
                    placeholder={
                      decide
                        ? 'Explain how you checked the company and its representative.'
                        : 'Include a public company page showing your role or other evidence.'
                    }
                  />
                </label>
                <small>
                  {decide
                    ? 'Your note is visible to the company owner.'
                    : 'First add a website in Hiring → Company. Only the owner and platform reviewer can read this evidence.'}{' '}
                  Never include passwords, identity documents or sensitive details. Name or website
                  changes reset verification.
                </small>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {request ? (
                    <button className="btn yellow" value="request" disabled={busy || !r.website}>
                      Request verification
                    </button>
                  ) : r.verified ? (
                    <button className="btn" value="revoke" disabled={busy}>
                      Revoke verification
                    </button>
                  ) : (
                    <>
                      <button value="approve" className="btn yellow" disabled={busy}>
                        Approve company
                      </button>
                      {r.action === 'request' && (
                        <button value="reject" className="btn" disabled={busy}>
                          Reject request
                        </button>
                      )}
                    </>
                  )}
                </div>
              </form>
            )}
          </article>
        )
      })}
    </div>
  )
}

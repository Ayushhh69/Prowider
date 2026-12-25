'use client'
// src/app/admin/disputes/View.tsx
// Bad-lead reports from providers. Accepting one returns a lead credit.
import { useState } from 'react'
import { api, formatWhen, useLoad } from '@/lib/client'
import { DISPUTE_REASONS, STATUS_LABELS, isLeadStatus } from '@/lib/leads'
import { FLAG_LABELS } from '@/lib/screening'

type Dispute = {
  id: number
  status: string
  reason: string
  note: string
  adminNote: string
  createdAt: string
  resolvedAt: string | null
  provider: { id: number; name: string }
  lead: { reference: string; name: string; phone: string; phoneVerified: boolean; city: string; service: string; description: string; flags: string[]; assignedAt: string; status: string }
}

export default function DisputesView() {
  const { data, error, loading, reload } = useLoad<Dispute[]>('/api/admin/disputes')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [failed, setFailed] = useState<Record<number, string>>({})

  async function decide(id: number, decision: 'accept' | 'reject') {
    setBusy(id)
    try {
      await api(`/api/admin/disputes/${id}`, { method: 'PATCH', body: { decision, adminNote: notes[id] ?? '' } })
      await reload()
    } catch (err) {
      setFailed((f) => ({ ...f, [id]: err instanceof Error ? err.message : 'Not saved.' }))
    } finally {
      setBusy(null)
    }
  }

  const open = (data ?? []).filter((d) => d.status === 'open')
  const decided = (data ?? []).filter((d) => d.status !== 'open')

  const lead = (d: Dispute) => (
    <>
      <dl className="facts">
        <div><dt>Request</dt><dd><span className="mono">{d.lead.reference}</span>, {d.lead.service} in {d.lead.city}</dd></div>
        <div><dt>Customer</dt><dd>{d.lead.name}, <span className="mono">{d.lead.phone}</span> ({d.lead.phoneVerified ? 'verified' : 'not verified'})</dd></div>
        <div><dt>Provider marked it</dt><dd>{isLeadStatus(d.lead.status) ? STATUS_LABELS[d.lead.status] : d.lead.status}</dd></div>
        {d.lead.flags.length > 0 && <div><dt>Screening</dt><dd>{d.lead.flags.map((f) => FLAG_LABELS[f] ?? f).join(', ')}</dd></div>}
      </dl>
      <p>{d.lead.description}</p>
    </>
  )

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Disputes</h1>
          <p className="page-subtitle">Leads that providers reported as bad. Accept a report to return one lead credit.</p>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert">{error} <button type="button" className="btn btn-sm" onClick={reload}>Try again</button></div>}

      {loading ? (
        <div className="stack" aria-busy="true"><span className="visually-hidden">Loading reports…</span><span className="skel skel-w80" /><span className="skel skel-w60" /></div>
      ) : data && data.length === 0 ? (
        <div className="empty"><h2>No reports</h2><p>When a provider reports a wrong number, a duplicate or spam, it appears here for you to decide.</p></div>
      ) : (
        <>
          <section aria-labelledby="open-title">
            <h2 id="open-title">To decide ({open.length})</h2>
            {open.length === 0 ? <p className="meta">Nothing waiting.</p> : (
              <ul className="rows">
                {open.map((d) => (
                  <li key={d.id} className="row">
                    <div className="row-main">
                      <span className="row-title">{d.provider.name}: {DISPUTE_REASONS[d.reason] ?? d.reason}</span>
                      <span className="meta">{formatWhen(d.createdAt)}</span>
                    </div>
                    {d.note && <p>&ldquo;{d.note}&rdquo;</p>}
                    {lead(d)}
                    <div className="form decide">
                    <div className="field">
                      <label htmlFor={`admin-note-${d.id}`}>Note to the provider <span className="optional">optional</span></label>
                      <input id={`admin-note-${d.id}`} maxLength={1000} value={notes[d.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [d.id]: e.target.value }))} />
                    </div>
                    <div className="actions">
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy === d.id} onClick={() => decide(d.id, 'accept')}>Accept and credit</button>
                      <button type="button" className="btn btn-sm" disabled={busy === d.id} onClick={() => decide(d.id, 'reject')}>Reject</button>
                      {failed[d.id] && <span className="field-help is-error" role="alert">{failed[d.id]}</span>}
                    </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {decided.length > 0 && (
            <section aria-labelledby="decided-title">
              <h2 id="decided-title">Decided</h2>
              <ul className="rows rows-bare">
                {decided.map((d) => (
                  <li key={d.id} className="row">
                    <div className="row-main">
                      <span className="row-title">{d.provider.name}: {DISPUTE_REASONS[d.reason] ?? d.reason}</span>
                      <span className={`tag ${d.status === 'accepted' ? 'tag-in' : 'tag-out'}`}>{d.status === 'accepted' ? 'Accepted, 1 credit' : 'Rejected'}</span>
                    </div>
                    <p className="meta"><span className="mono">{d.lead.reference}</span>{d.resolvedAt ? `, decided ${formatWhen(d.resolvedAt)}` : ''}</p>
                    {d.adminNote && <p className="meta">{d.adminNote}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  )
}

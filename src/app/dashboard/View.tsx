'use client'
// src/app/dashboard/View.tsx
// The leads screen. A provider sees its own leads and works them: status,
// private note, follow-up date, report a bad lead. An admin sees every
// provider. The server decides which; this view only draws what it is given.
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, formatDay, formatWhen, useLoad } from '@/lib/client'
import { BUDGET_LABELS, DISPUTE_REASONS, LEAD_STATUSES, STATUS_LABELS, URGENCY_LABELS, isLeadStatus, leadMatchesQuery, type LeadStatus } from '@/lib/leads'
import { FLAG_LABELS } from '@/lib/screening'

type Lead = {
  id: number
  assignmentId: number
  reference: string
  status: string
  statusUpdatedAt: string | null
  serviceId: number
  customerName: string
  phone: string
  phoneVerified: boolean
  city: string
  pincode: string | null
  service: string
  description: string
  urgency: string
  budget: string
  flags: string[]
  assignedAt: string
  creditSpent: boolean
  note: string
  followUpAt: string | null
  dispute: { status: string; reason: string; adminNote: string } | null
  review: { rating: number; comment: string } | null
}

type Provider = {
  id: number
  name: string
  status: string
  paused: boolean
  plan: string | null
  monthlyQuota: number
  quotaUsed: number
  remainingQuota: number
  credits: number
  cycleEndsAt: string
  planLapsed: boolean
  thisMonthCount: number
  leads: Lead[]
}

type Filters = { q: string; provider: string; status: LeadStatus | ''; service: string }
const NO_FILTERS: Filters = { q: '', provider: '', status: '', service: '' }

function readFilters(search: string): Filters {
  const params = new URLSearchParams(search)
  const status = params.get('status')
  const provider = params.get('provider') ?? ''
  const service = params.get('service') ?? ''
  return { q: params.get('q') ?? '', provider: /^\d{1,9}$/.test(provider) ? provider : '', status: isLeadStatus(status) ? status : '', service: /^\d{1,9}$/.test(service) ? service : '' }
}

function filterQuery(filters: Filters): string {
  const params = new URLSearchParams()
  if (filters.q.trim()) params.set('q', filters.q.trim())
  if (filters.provider) params.set('provider', filters.provider)
  if (filters.status) params.set('status', filters.status)
  if (filters.service) params.set('service', filters.service)
  return params.toString()
}

function QuotaBar({ used, max }: { used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (used / max) * 100) : 100
  return (
    <div className="quota-bar" role="img" aria-label={`${used} of ${max} leads used`}>
      <div className={`quota-bar-fill${pct >= 100 ? ' is-high' : ''}`} style={{ '--fill': pct / 100 } as React.CSSProperties} />
    </div>
  )
}

const isDue = (lead: Lead) => !!lead.followUpAt && new Date(lead.followUpAt).getTime() <= Date.now() && lead.status !== 'won' && lead.status !== 'lost'

function LeadDetails({ lead, canWork, onChanged }: { lead: Lead; canWork: boolean; onChanged: () => void }) {
  const [note, setNote] = useState(lead.note)
  const [followUp, setFollowUp] = useState(lead.followUpAt ? lead.followUpAt.slice(0, 10) : '')
  const [saved, setSaved] = useState<string | null>(null)
  const [reporting, setReporting] = useState(false)
  const [reason, setReason] = useState('')
  const [reportNote, setReportNote] = useState('')
  const [reportError, setReportError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function saveNote(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/assignments/${lead.assignmentId}`, { method: 'PATCH', body: { note, followUpAt: followUp || null } })
      setSaved('Saved.')
      onChanged()
    } catch (err) {
      setSaved(err instanceof Error ? err.message : 'Not saved.')
    } finally {
      setBusy(false)
    }
  }

  async function report(e: React.FormEvent) {
    e.preventDefault()
    if (!reason) return setReportError('Choose a reason.')
    setBusy(true)
    setReportError(null)
    try {
      await api(`/api/assignments/${lead.assignmentId}/dispute`, { body: { reason, note: reportNote } })
      setReporting(false)
      onChanged()
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Not sent.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="lead-open" id={`lead-details-${lead.assignmentId}`}>
      <dl className="lead-details">
        <div>
          <dt>Reference</dt>
          <dd className="mono">{lead.reference}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>
            <a className="mono" href={`tel:${lead.phone}`}>{lead.phone}</a> {lead.phoneVerified ? '(verified)' : '(not verified)'}
          </dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>{formatWhen(lead.assignedAt)}{lead.creditSpent ? ', paid with a credit' : ''}</dd>
        </div>
        <div>
          <dt>Status changed</dt>
          <dd>{lead.statusUpdatedAt ? formatWhen(lead.statusUpdatedAt) : 'Not yet'}</dd>
        </div>
        <div className="lead-details-wide">
          <dt>What they need</dt>
          <dd>{lead.description}</dd>
        </div>
        {lead.review && (
          <div className="lead-details-wide">
            <dt>Customer review</dt>
            <dd><span className="mono">{lead.review.rating}</span> out of 5{lead.review.comment ? `: ${lead.review.comment}` : ''}</dd>
          </div>
        )}
      </dl>

      {canWork && (
        <form className="form lead-note" onSubmit={saveNote}>
          <div className="field">
            <label htmlFor={`note-${lead.assignmentId}`}>Private note</label>
            <textarea id={`note-${lead.assignmentId}`} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setSaved(null) }} />
          </div>
          <div className="field field-short">
            <label htmlFor={`follow-${lead.assignmentId}`}>Follow up on</label>
            <input id={`follow-${lead.assignmentId}`} type="date" value={followUp} onChange={(e) => { setFollowUp(e.target.value); setSaved(null) }} />
          </div>
          <div className="actions">
            <button type="submit" className="btn btn-sm" disabled={busy}>Save note</button>
            <span className="field-help" role="status">{saved ?? 'Only you see this.'}</span>
          </div>
        </form>
      )}

      {lead.dispute ? (
        <p className="meta" role="status">
          Reported as bad ({DISPUTE_REASONS[lead.dispute.reason] ?? lead.dispute.reason}):{' '}
          {lead.dispute.status === 'open' ? 'waiting for the operator.' : lead.dispute.status === 'accepted' ? 'accepted, one credit returned.' : 'not accepted.'}
          {lead.dispute.adminNote ? ` Operator: ${lead.dispute.adminNote}` : ''}
        </p>
      ) : canWork && lead.status !== 'won' ? (
        reporting ? (
          <form className="form lead-note" onSubmit={report}>
            <div className="field field-short">
              <label htmlFor={`reason-${lead.assignmentId}`}>What is wrong with this lead?</label>
              <select id={`reason-${lead.assignmentId}`} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose a reason</option>
                {Object.entries(DISPUTE_REASONS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`report-note-${lead.assignmentId}`}>Details <span className="optional">optional</span></label>
              <textarea id={`report-note-${lead.assignmentId}`} maxLength={1000} value={reportNote} onChange={(e) => setReportNote(e.target.value)} />
            </div>
            <div className="actions">
              <button type="submit" className="btn btn-sm" disabled={busy}>Send report</button>
              <button type="button" className="btn btn-sm" onClick={() => setReporting(false)}>Cancel</button>
              <span className={`field-help${reportError ? ' is-error' : ''}`} role="status">{reportError ?? 'If the operator agrees, you get one lead credit back.'}</span>
            </div>
          </form>
        ) : (
          <div className="actions">
            <button type="button" className="btn btn-sm" onClick={() => setReporting(true)}>Report a bad lead</button>
          </div>
        )
      ) : null}
    </div>
  )
}

export default function DashboardView({ role, services }: { role: 'admin' | 'provider'; services: { id: number; name: string }[] }) {
  const { data, error, loading, reload } = useLoad<Provider[]>('/api/providers')
  const providers = data ?? []
  const [sseStatus, setSseStatus] = useState<'connecting' | 'connected' | 'error'>('connecting')
  const [expanded, setExpanded] = useState<number | null>(null)
  const [fresh, setFresh] = useState(false)
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [openLead, setOpenLead] = useState<number | null>(null)
  const [saving, setSaving] = useState<number[]>([])
  const [statusErrors, setStatusErrors] = useState<Record<number, string>>({})
  const [optimistic, setOptimistic] = useState<Record<number, LeadStatus>>({})
  const sourceRef = useRef<EventSource | null>(null)
  const isAdmin = role === 'admin'

  // ── Filters live in the URL, so a filtered view can be bookmarked ─────
  useEffect(() => {
    const sync = () => setFilters(readFilters(window.location.search))
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  const applyFilters = useCallback((next: Filters) => {
    setFilters(next)
    const qs = filterQuery(next)
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname)
  }, [])

  // ── Live updates: the event says something changed, the API says what ──
  useEffect(() => {
    let closed = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let flash: ReturnType<typeof setTimeout> | undefined

    const connect = () => {
      if (closed) return
      const es = new EventSource('/api/events')
      sourceRef.current = es
      es.addEventListener('connected', () => setSseStatus('connected'))
      es.addEventListener('lead_assigned', () => {
        setFresh(true)
        clearTimeout(flash)
        flash = setTimeout(() => setFresh(false), 4000)
        reload()
      })
      for (const name of ['quota_reset', 'lead_status', 'dispute']) es.addEventListener(name, () => reload())
      es.onerror = () => {
        setSseStatus('error')
        es.close()
        retry = setTimeout(connect, 3000)
      }
    }
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      clearTimeout(flash)
      sourceRef.current?.close()
    }
  }, [reload])

  async function changeStatus(assignmentId: number, next: LeadStatus) {
    setOptimistic((o) => ({ ...o, [assignmentId]: next }))
    setSaving((ids) => [...ids, assignmentId])
    setStatusErrors(({ [assignmentId]: _gone, ...rest }) => rest)
    try {
      await api(`/api/assignments/${assignmentId}`, { method: 'PATCH', body: { status: next } })
      await reload()
    } catch {
      setStatusErrors((errors) => ({ ...errors, [assignmentId]: 'The status was not saved. Try again.' }))
    } finally {
      setOptimistic(({ [assignmentId]: _gone, ...rest }) => rest)
      setSaving((ids) => ids.filter((id) => id !== assignmentId))
    }
  }

  const noData = loading || (error !== null && providers.length === 0)
  const leadFiltersOn = Boolean(filters.q.trim() || filters.status || filters.service)
  const anyFilterOn = leadFiltersOn || Boolean(filters.provider)

  const visible = providers
    .filter((p) => !filters.provider || String(p.id) === filters.provider)
    .map((p) => ({
      provider: p,
      leads: p.leads.filter(
        (l) => (!filters.status || (isLeadStatus(l.status) ? l.status : 'new') === filters.status) && (!filters.service || String(l.serviceId) === filters.service) && leadMatchesQuery(l, filters.q)
      ),
    }))
    .filter((entry) => !leadFiltersOn || entry.leads.length > 0 || !isAdmin)

  const total = providers.reduce((s, p) => s + p.leads.length, 0)
  const shown = visible.reduce((s, entry) => s + entry.leads.length, 0)
  const exportQuery = filterQuery(filters)
  const mine = !isAdmin ? providers[0] : undefined
  const allLeads = providers.flatMap((p) => p.leads)
  const dueCount = allLeads.filter(isDue).length

  const stats = isAdmin
    ? [
        { label: 'Providers', value: providers.length },
        { label: 'Leads this month', value: providers.reduce((s, p) => s + p.thisMonthCount, 0) },
        { label: 'Waiting for a first reply', value: allLeads.filter((l) => l.status === 'new').length },
        { label: 'At their limit', value: providers.filter((p) => p.remainingQuota === 0 && p.credits === 0).length },
      ]
    : [
        { label: 'New', value: allLeads.filter((l) => l.status === 'new').length },
        { label: 'Follow-ups due', value: dueCount },
        { label: 'Won', value: allLeads.filter((l) => l.status === 'won').length },
        { label: 'Leads left this cycle', value: mine ? mine.remainingQuota + mine.credits : 0 },
      ]

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{isAdmin ? 'All leads' : 'Your leads'}</h1>
          <p className="page-subtitle">
            {isAdmin ? 'Every provider and what it has received.' : mine ? `${mine.name}. New leads appear here as they are assigned.` : 'New leads appear here as they are assigned.'}
          </p>
        </div>
        <div className="page-tools">
          <span className={`tag ${sseStatus === 'connected' ? 'tag-in' : 'tag-out'}`} role="status">
            {sseStatus === 'connected' ? 'Live' : sseStatus === 'error' ? 'Reconnecting…' : 'Connecting…'}
          </span>
          <a className="btn" href={`/api/leads/export${exportQuery ? `?${exportQuery}` : ''}`} download>
            Export CSV
          </a>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error} <button type="button" className="btn btn-sm" onClick={reload}>Try again</button>
        </div>
      )}

      {mine && mine.status !== 'active' && (
        <div className="alert" role="status">
          {mine.status === 'pending' ? 'Your application is waiting for the operator. You will start receiving leads once it is approved.' : 'Your application was not approved. Contact the operator if you think this is a mistake.'}
        </div>
      )}
      {mine && mine.status === 'active' && mine.paused && (
        <div className="alert" role="status">
          You are paused and receive no new leads. <Link href="/account">Resume under Account</Link>.
        </div>
      )}
      {mine && mine.status === 'active' && !mine.paused && mine.remainingQuota === 0 && mine.credits === 0 && (
        <div className="alert" role="status">
          You have used this cycle&rsquo;s leads. New ones start on {formatDay(mine.cycleEndsAt)}, or <Link href="/account">add a top-up</Link>.
        </div>
      )}
      {fresh && (
        <p className="alert alert-success" role="status">
          A new lead just arrived.
        </p>
      )}

      <dl className="stats dash-stats">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{noData ? '-' : s.value}</dd>
          </div>
        ))}
      </dl>

      {total > 0 && (
        <form className={`filters${isAdmin ? '' : ' filters-3'}`} role="search" aria-label="Filter leads" onSubmit={(e) => e.preventDefault()}>
          <div className="field filters-search">
            <label htmlFor="filter-q">Search leads</label>
            <input id="filter-q" name="q" type="search" placeholder="Name, city, phone or PW-000042" value={filters.q} onChange={(e) => applyFilters({ ...filters, q: e.target.value })} />
          </div>
          {isAdmin && (
            <div className="field">
              <label htmlFor="filter-provider">Provider</label>
              <select id="filter-provider" name="provider" value={filters.provider} onChange={(e) => applyFilters({ ...filters, provider: e.target.value })}>
                <option value="">All providers</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="filter-status">Status</label>
            <select id="filter-status" name="status" value={filters.status} onChange={(e) => applyFilters({ ...filters, status: isLeadStatus(e.target.value) ? e.target.value : '' })}>
              <option value="">All statuses</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-service">Service</label>
            <select id="filter-service" name="service" value={filters.service} onChange={(e) => applyFilters({ ...filters, service: e.target.value })}>
              <option value="">All services</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <p className="meta filters-count" role="status">
            {anyFilterOn ? <>Showing <span className="mono">{shown}</span> of <span className="mono">{total}</span> leads.{' '}<button type="button" className="link-button" onClick={() => applyFilters(NO_FILTERS)}>Clear filters</button></> : <><span className="mono">{total}</span> {total === 1 ? 'lead' : 'leads'}</>}
          </p>
        </form>
      )}

      {loading ? (
        <div className="providers" aria-busy="true">
          <span className="visually-hidden">Loading leads…</span>
          {[0, 1].map((n) => (
            <div key={n} className="provider" aria-hidden="true">
              <div className="provider-skel">
                <span className="skel skel-w40" />
                <span className="skel skel-w80" />
                <span className="skel skel-w60" />
              </div>
            </div>
          ))}
        </div>
      ) : providers.length === 0 ? (
        !error && (
          <div className="empty">
            <h2>No providers yet</h2>
            <p>Leads have nobody to go to until there is at least one active provider.</p>
            {isAdmin && <Link href="/admin/providers" className="btn">Add a provider</Link>}
          </div>
        )
      ) : anyFilterOn && shown === 0 ? (
        <div className="empty">
          <h2>No leads match these filters</h2>
          <p>Widen the search, or clear the filters to see every lead again.</p>
          <button type="button" className="btn" onClick={() => applyFilters(NO_FILTERS)}>Clear filters</button>
        </div>
      ) : (
        <div className={`providers${visible.length === 1 ? ' is-single' : ''}`}>
          {visible.map(({ provider, leads }) => {
            const isExpanded = expanded === provider.id || !isAdmin
            const shownLeads = leadFiltersOn || isExpanded ? leads : leads.slice(0, 3)
            return (
              <section key={provider.id} className="provider" aria-labelledby={`provider-${provider.id}`}>
                <div className="provider-head">
                  <h2 id={`provider-${provider.id}`}>{isAdmin ? provider.name : 'This cycle'}</h2>
                  <div className="provider-tags">
                    {provider.status !== 'active' && <span className="tag tag-out">{provider.status === 'pending' ? 'Awaiting approval' : 'Not approved'}</span>}
                    {provider.paused && <span className="tag tag-out">Paused</span>}
                    {provider.plan && <span className="tag tag-out">{provider.plan}{provider.planLapsed ? ', lapsed' : ''}</span>}
                  </div>
                </div>

                <div className="provider-quota">
                  <span>
                    <span className="mono">{provider.quotaUsed} / {provider.monthlyQuota}</span> leads used
                    {provider.credits > 0 && <>, <span className="mono">{provider.credits}</span> {provider.credits === 1 ? 'credit' : 'credits'} in hand</>}
                  </span>
                  <span className="meta">Renews {formatDay(provider.cycleEndsAt)}</span>
                  <QuotaBar used={provider.quotaUsed} max={provider.monthlyQuota} />
                </div>

                {provider.leads.length === 0 ? (
                  <p className="provider-empty">{isAdmin ? 'No leads assigned yet.' : 'No leads yet. When a customer asks for one of your services in your area, it lands here and in your email.'}</p>
                ) : (
                  <>
                    <ul className="leads">
                      {shownLeads.map((lead) => {
                        const isOpen = openLead === lead.assignmentId
                        const status: LeadStatus = optimistic[lead.assignmentId] ?? (isLeadStatus(lead.status) ? lead.status : 'new')
                        const statusError = statusErrors[lead.assignmentId]
                        const tags = [URGENCY_LABELS[lead.urgency], BUDGET_LABELS[lead.budget], ...lead.flags.map((f) => FLAG_LABELS[f] ?? f)].filter(Boolean)
                        return (
                          <li key={lead.assignmentId} className="lead-row">
                            <div className="lead-who">
                              <span className="lead-name">{lead.customerName}</span>
                              <span className="lead-meta">{lead.service} in {lead.pincode ? `${lead.city} ${lead.pincode}` : lead.city}</span>
                              <span className="lead-meta">{formatWhen(lead.assignedAt)}</span>
                            </div>
                            <div className="lead-what">
                              <span className="lead-desc">{lead.description}</span>
                              {(tags.length > 0 || isDue(lead) || lead.dispute?.status === 'open') && (
                                <div className="lead-tags">
                                  {isDue(lead) && <span className="tag tag-full">Follow-up due</span>}
                                  {lead.dispute?.status === 'open' && <span className="tag tag-out">Reported</span>}
                                  {tags.map((t) => <span key={t} className="tag">{t}</span>)}
                                </div>
                              )}
                            </div>

                            <div className="lead-work">
                              <a className="lead-phone" href={`tel:${lead.phone}`}>{lead.phone}</a>
                              <button type="button" className="btn btn-sm" aria-expanded={isOpen} aria-controls={isOpen ? `lead-details-${lead.assignmentId}` : undefined} onClick={() => setOpenLead(isOpen ? null : lead.assignmentId)}>
                                {isOpen ? 'Close' : 'Open'}
                              </button>
                              <label className="visually-hidden" htmlFor={`lead-status-${lead.assignmentId}`}>Status of {lead.customerName}{isAdmin ? ` for ${provider.name}` : ''}</label>
                              <select id={`lead-status-${lead.assignmentId}`} className="lead-status" data-status={status} value={status} disabled={saving.includes(lead.assignmentId)} aria-invalid={statusError ? true : undefined} onChange={(e) => { if (isLeadStatus(e.target.value)) changeStatus(lead.assignmentId, e.target.value) }}>
                                {LEAD_STATUSES.map((s) => (
                                  <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                                ))}
                              </select>
                              {statusError && <span className="field-help is-error" role="alert">{statusError}</span>}
                            </div>

                            {isOpen && <LeadDetails lead={lead} canWork={!isAdmin} onChanged={reload} />}
                          </li>
                        )
                      })}
                    </ul>
                    {isAdmin && !leadFiltersOn && leads.length > 3 && (
                      <div className="provider-more">
                        <button type="button" className="btn btn-sm" aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : provider.id)}>
                          {isExpanded ? 'Show fewer' : `Show all ${leads.length}`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

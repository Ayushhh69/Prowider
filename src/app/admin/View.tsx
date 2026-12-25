'use client'
// src/app/admin/View.tsx
// The operator's overview. Every figure comes from GET /api/admin/overview,
// which computes it from the database on each request.
import Link from 'next/link'
import { useState } from 'react'
import { api, formatMinutes, formatMoney, formatPercent, formatWhen, useLoad } from '@/lib/client'

type Funnel = { assigned: number; responded: number; won: number; lost: number; winRate: number | null; medianResponseMinutes: number | null }
type Overview = {
  days: number
  totals: Funnel & { leads: number; underPlaced: number; unplacedOpen: number; openDisputes: number; pendingProviders: number }
  leadsPerDay: { day: string; count: number }[]
  byProvider: (Funnel & { id: number; name: string; status: string; paused: boolean })[]
  byService: (Funnel & { id: number; name: string })[]
  unplaced: { id: number; name: string; phone: string; city: string; pincode: string | null; service: string; description: string; reason: string; createdAt: string }[]
  notifications: { sent: number; failed: number; skipped: number; recentProblems: { id: number; channel: string; kind: string; status: string; detail: string; recipient: string; provider: string | null; createdAt: string }[] }
  revenue: { currency: string; total: number; inWindow: number; payments: number; byMonth: { month: string; amountMinor: number }[] }
  setup: { email: boolean; sms: boolean; whatsapp: boolean; billing: boolean; phoneVerification: string; sessionSecret: boolean; webhookSecret: boolean; testTools: boolean }
}

/** Leads per day as bars. One series, so no legend; the table below it carries the same numbers for screen readers. */
function DayBars({ data }: { data: { day: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count))
  const total = data.reduce((s, d) => s + d.count, 0)
  const label = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  return (
    <figure className="chart">
      <figcaption className="meta">
        Leads per day, {label(data[0].day)} to {label(data[data.length - 1].day)}. Busiest day: <span className="mono">{max === 1 && total === 0 ? 0 : max}</span>.
      </figcaption>
      <div className="bars" role="img" aria-label={`${total} leads over ${data.length} days; the busiest day had ${total === 0 ? 0 : max}.`}>
        {data.map((d) => (
          <span key={d.day} className="bar" style={{ '--h': d.count / max } as React.CSSProperties} title={`${label(d.day)}: ${d.count}`} />
        ))}
      </div>
      <div className="bars-axis meta" aria-hidden="true">
        <span>{label(data[0].day)}</span>
        <span>{label(data[data.length - 1].day)}</span>
      </div>
    </figure>
  )
}

function FunnelTable({ caption, rows }: { caption: string; rows: (Funnel & { id: number; name: string; note?: string })[] }) {
  return (
    <div className="table-wrap">
      <table className="table-stack">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{caption.startsWith('By provider') ? 'Provider' : 'Service'}</th>
            <th scope="col" className="num">Leads</th>
            <th scope="col" className="num">Replied to</th>
            <th scope="col" className="num">Won</th>
            <th scope="col" className="num">Win rate</th>
            <th scope="col" className="num">Median first reply</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.name}{r.note ? <span className="meta"> {r.note}</span> : null}</th>
              <td className="num mono" data-label="Leads">{r.assigned}</td>
              <td className="num mono" data-label="Replied to">{r.responded}</td>
              <td className="num mono" data-label="Won">{r.won}</td>
              <td className="num mono" data-label="Win rate">{formatPercent(r.winRate)}</td>
              <td className="num mono wide" data-label="Median first reply">{formatMinutes(r.medianResponseMinutes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function OverviewView() {
  const [days, setDays] = useState(30)
  const { data, error, loading, reload } = useLoad<Overview>(`/api/admin/overview?days=${days}`)
  const [resolving, setResolving] = useState<number | null>(null)

  async function resolve(id: number) {
    setResolving(id)
    try {
      await api(`/api/admin/unplaced/${id}`, { method: 'PATCH', body: {} })
      await reload()
    } finally {
      setResolving(null)
    }
  }

  const header = (
    <div className="page-header">
      <div>
        <h1>Overview</h1>
        <p className="page-subtitle">How leads, providers, delivery and payments are doing.</p>
      </div>
      <div className="field field-inline">
        <label htmlFor="days">Period</label>
        <select id="days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>
    </div>
  )

  if (loading && !data) return <>{header}<div className="stack" aria-busy="true"><span className="visually-hidden">Loading the figures…</span><span className="skel skel-w40" /><span className="skel skel-w80" /><span className="skel skel-w60" /></div></>
  if (!data) return <>{header}<div className="alert alert-error" role="alert">{error ?? 'The figures could not be loaded.'} <button type="button" className="btn btn-sm" onClick={reload}>Try again</button></div></>

  const t = data.totals
  const s = data.setup
  const todo = [
    !s.sessionSecret && 'SESSION_SECRET is not set: nobody can sign in after a restart.',
    !s.email && 'Email (SMTP) is not configured: providers are not told about new leads.',
    s.phoneVerification === 'unavailable' && 'No SMS gateway: the request form is closed until one is set, or PHONE_VERIFICATION=off.',
    s.phoneVerification === 'dev' && 'Development mode: phone codes are shown on screen, not sent.',
    s.phoneVerification === 'off' && 'Phone verification is switched off: leads arrive marked "not verified".',
    !s.billing && 'Online payment is not configured: assign plans and record payments by hand under Billing.',
    s.testTools && 'Test tools are switched on (ENABLE_TEST_TOOLS=1). Switch them off on a public site.',
  ].filter(Boolean) as string[]

  // Failures are listed one by one; skipped attempts repeat one reason many times, so they are counted by reason.
  const failed = data.notifications.recentProblems.filter((n) => n.status === 'failed')
  const groups = new Map<string, { key: string; channel: string; detail: string; count: number; last: string; who: Set<string> }>()
  for (const n of data.notifications.recentProblems) {
    if (n.status === 'failed') continue
    const key = `${n.channel}|${n.detail}`
    const g = groups.get(key)
    const entry = g ?? { key, channel: n.channel, detail: n.detail, count: 0, last: n.createdAt, who: new Set<string>() }
    entry.count += 1
    if (n.createdAt > entry.last) entry.last = n.createdAt
    if (n.provider) entry.who.add(n.provider)
    if (!g) groups.set(key, entry)
  }
  const skipped = [...groups.values()].sort((x, y) => y.count - x.count)

  return (
    <>
      {header}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <dl className="stats dash-stats">
        <div><dt>Leads</dt><dd>{t.leads}</dd></div>
        <div><dt>Win rate</dt><dd>{formatPercent(t.winRate)}</dd></div>
        <div><dt>Median first reply</dt><dd>{formatMinutes(t.medianResponseMinutes)}</dd></div>
        <div><dt>Revenue in period</dt><dd>{formatMoney(data.revenue.inWindow, data.revenue.currency)}</dd></div>
      </dl>

      {(t.unplacedOpen > 0 || t.openDisputes > 0 || t.pendingProviders > 0 || data.notifications.failed > 0) && (
        <section aria-labelledby="attention-title" className="attention">
          <h2 id="attention-title">Needs you</h2>
          <ul className="plain-list">
            {t.pendingProviders > 0 && <li><Link href="/admin/providers">{t.pendingProviders} provider {t.pendingProviders === 1 ? 'application' : 'applications'} to review</Link></li>}
            {t.openDisputes > 0 && <li><Link href="/admin/disputes">{t.openDisputes} bad-lead {t.openDisputes === 1 ? 'report' : 'reports'} to decide</Link></li>}
            {t.unplacedOpen > 0 && <li><a href="#unplaced-title">{t.unplacedOpen} {t.unplacedOpen === 1 ? 'request' : 'requests'} nobody could take</a></li>}
            {data.notifications.failed > 0 && <li><a href="#delivery-title">{data.notifications.failed} failed {data.notifications.failed === 1 ? 'notification' : 'notifications'}</a></li>}
          </ul>
        </section>
      )}

      <section aria-labelledby="volume-title">
        <h2 id="volume-title">Volume</h2>
        <DayBars data={data.leadsPerDay} />
        {t.underPlaced > 0 && <p className="meta"><span className="mono">{t.underPlaced}</span> of these went to fewer than three providers.</p>}
      </section>

      <section aria-labelledby="provider-title">
        <h2 id="provider-title">By provider</h2>
        <FunnelTable caption="By provider: leads, replies, wins and reply time" rows={data.byProvider.map((p) => ({ ...p, note: p.status !== 'active' ? `(${p.status})` : p.paused ? '(paused)' : undefined }))} />
      </section>

      <section aria-labelledby="service-title">
        <h2 id="service-title">By service</h2>
        <FunnelTable caption="By service: leads, replies, wins and reply time" rows={data.byService} />
      </section>

      <section aria-labelledby="unplaced-title">
        <h2 id="unplaced-title">Requests nobody could take</h2>
        {data.unplaced.length === 0 ? (
          <p className="meta">None waiting. A request lands here when no provider covers the area or has leads left.</p>
        ) : (
          <ul className="rows rows-bare">
            {data.unplaced.map((u) => (
              <li key={u.id} className="row">
                <div className="row-main">
                  <span className="row-title">{u.name}, <a className="mono" href={`tel:${u.phone}`}>{u.phone}</a></span>
                  <button type="button" className="btn btn-sm" disabled={resolving === u.id} onClick={() => resolve(u.id)}>Mark handled</button>
                </div>
                <p className="meta">{u.service} in {u.pincode ? `${u.city} ${u.pincode}` : u.city}, {formatWhen(u.createdAt)}. {u.reason}</p>
                <p>{u.description}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="delivery-title">
        <h2 id="delivery-title">Delivery</h2>
        <p className="meta">
          In this period: <span className="mono">{data.notifications.sent}</span> sent, <span className="mono">{data.notifications.failed}</span> failed, <span className="mono">{data.notifications.skipped}</span> skipped.
          Email {s.email ? 'on' : 'not configured'}, SMS {s.sms ? 'on' : 'not configured'}, WhatsApp {s.whatsapp ? 'on' : 'not configured'}.
        </p>
        {failed.length > 0 && (
          <div className="table-wrap">
            <table className="table-stack">
              <caption className="visually-hidden">Notifications that failed</caption>
              <thead><tr><th scope="col">Failed</th><th scope="col">Channel</th><th scope="col">To</th><th scope="col">Why</th></tr></thead>
              <tbody>
                {failed.map((n) => (
                  <tr key={n.id}>
                    <th scope="row">{formatWhen(n.createdAt)}</th>
                    <td data-label="Channel">{n.channel}</td>
                    <td data-label="To">{n.provider ?? n.recipient ?? ''}</td>
                    <td data-label="Why" className="wide">{n.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {skipped.length > 0 && (
          <div className="table-wrap">
            <table className="table-stack">
              <caption className="visually-hidden">Notifications that were not attempted, by reason</caption>
              <thead><tr><th scope="col">Not attempted because</th><th scope="col">Channel</th><th scope="col">Providers</th><th scope="col" className="num">Times</th><th scope="col" className="num">Last</th></tr></thead>
              <tbody>
                {skipped.map((g) => (
                  <tr key={g.key}>
                    <th scope="row">{g.detail}</th>
                    <td data-label="Channel">{g.channel}</td>
                    <td data-label="Providers" className="wide">{[...g.who].sort().join(', ')}</td>
                    <td className="num mono" data-label="Times">{g.count}</td>
                    <td className="num" data-label="Last">{formatWhen(g.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="revenue-title">
        <h2 id="revenue-title">Revenue</h2>
        <p className="meta">Recorded, paid payments only: <span className="mono">{formatMoney(data.revenue.total, data.revenue.currency)}</span> in all, from <span className="mono">{data.revenue.payments}</span> {data.revenue.payments === 1 ? 'payment' : 'payments'}.</p>
        <div className="table-wrap">
          <table className="revenue-table">
            <caption className="visually-hidden">Revenue by month</caption>
            <thead><tr><th scope="col">Month</th><th scope="col" className="num">Paid</th></tr></thead>
            <tbody>
              {data.revenue.byMonth.map((m) => (
                <tr key={m.month}><th scope="row">{new Date(`${m.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</th><td className="num mono">{formatMoney(m.amountMinor, data.revenue.currency)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {todo.length > 0 && (
        <section aria-labelledby="setup-title">
          <h2 id="setup-title">Setup</h2>
          <ul className="plain-list">
            {todo.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>
      )}
    </>
  )
}

'use client'
// src/app/account/View.tsx
// A provider's own settings: availability and areas, the public profile,
// where leads are sent, the plan and payments, and the password.
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { api, formatDay, formatMoney, useLoad } from '@/lib/client'

type Plan = { id: number; name: string; kind: string; leads: number; priceMinor: number; currency: string; isExample: boolean }
type Account = {
  email: string
  provider: { id: number; name: string; status: string; about: string; city: string; contactEmail: string | null; contactPhone: string | null; areas: string[]; paused: boolean; services: string[]; plan: { id: number; name: string } | null }
  quota: { monthlyQuota: number; quotaUsed: number; remainingQuota: number; credits: number; cycleEndsAt: string; planLapsed: boolean; paidThrough: string | null }
  billingConfigured: boolean
  plans: Plan[]
  payments: { id: number; kind: string; plan: string | null; leads: number; amountMinor: number; currency: string; status: string; source: string; createdAt: string }[]
}

function useSaver(reload: () => void) {
  const [state, setState] = useState<{ busy: boolean; message: string | null; failed: boolean }>({ busy: false, message: null, failed: false })
  async function save(path: string, body: unknown, method = 'PATCH', ok = 'Saved.') {
    setState({ busy: true, message: null, failed: false })
    try {
      const data = await api<Record<string, unknown>>(path, { method, body })
      setState({ busy: false, message: ok, failed: false })
      reload()
      return data
    } catch (err) {
      setState({ busy: false, message: err instanceof Error ? err.message : 'Not saved.', failed: true })
      return null
    }
  }
  return { ...state, save }
}

const Status = ({ s, idle = '' }: { s: { message: string | null; failed: boolean }; idle?: string }) => (
  <span className={`field-help${s.failed ? ' is-error' : ''}`} role="status">{s.message ?? idle}</span>
)

export default function AccountView() {
  const { data, error, loading, reload } = useLoad<Account>('/api/account')
  const [profile, setProfile] = useState({ about: '', city: '', contactEmail: '', contactPhone: '', areas: '' })
  const [passwords, setPasswords] = useState({ current: '', next: '' })
  const matching = useSaver(reload)
  const profileSave = useSaver(reload)
  const billing = useSaver(reload)
  const password = useSaver(() => {})

  useEffect(() => {
    if (data) setProfile({ about: data.provider.about, city: data.provider.city, contactEmail: data.provider.contactEmail ?? '', contactPhone: data.provider.contactPhone ?? '', areas: data.provider.areas.join(', ') })
  }, [data])

  if (loading) return <div className="stack" aria-busy="true"><span className="visually-hidden">Loading your account…</span><span className="skel skel-w40" /><span className="skel skel-w80" /><span className="skel skel-w60" /></div>
  if (!data) return <div className="alert alert-error" role="alert">{error ?? 'Your account could not be loaded.'} <button type="button" className="btn btn-sm" onClick={reload}>Try again</button></div>

  const { provider, quota } = data
  const areaList = profile.areas.split(/[,\n]/).map((a) => a.trim()).filter(Boolean)
  const monthly = data.plans.filter((p) => p.kind === 'monthly')
  const topups = data.plans.filter((p) => p.kind === 'topup')

  async function buy(planId: number) {
    const result = await billing.save('/api/billing/checkout', { planId }, 'POST', 'Opening the payment page…')
    if (result && typeof result.url === 'string') window.location.href = result.url
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Account</h1>
          <p className="page-subtitle">{provider.name}, signed in as {data.email}</p>
        </div>
        <Link href={`/providers/${provider.id}`} className="btn">View public profile</Link>
      </div>

      <div className="settings">
        <div className="settings-col">
        <section className="sheet" aria-labelledby="avail-title">
          <div className="sheet-head">
            <h2 id="avail-title">Availability and areas</h2>
            <span className="tag">{provider.status !== 'active' ? 'Awaiting approval' : provider.paused ? 'Paused' : 'Receiving leads'}</span>
          </div>
          <div className="sheet-body form">
            <p>{provider.paused ? 'You are paused. No new leads are assigned to you until you resume.' : 'Pause when you are busy or away. Leads already assigned stay with you.'}</p>
            <div className="actions">
              <button type="button" className="btn" disabled={matching.busy} onClick={() => matching.save('/api/account', { paused: !provider.paused }, 'PATCH', provider.paused ? 'Resumed.' : 'Paused.')}>
                {provider.paused ? 'Resume leads' : 'Pause leads'}
              </button>
            </div>
            <div className="field">
              <label htmlFor="areas">Cities or pincodes you cover</label>
              <textarea id="areas" value={profile.areas} onChange={(e) => setProfile((p) => ({ ...p, areas: e.target.value }))} aria-describedby="areas-help" />
              <p className="field-help" id="areas-help">Separate with commas. Leave empty to receive leads from everywhere.</p>
            </div>
            <div className="actions">
              <button type="button" className="btn" disabled={matching.busy} onClick={() => matching.save('/api/account', { areas: areaList })}>Save areas</button>
              <Status s={matching} idle={`Services: ${provider.services.join(', ') || 'none yet'}`} />
            </div>
          </div>
        </section>

        <section className="sheet" aria-labelledby="profile-title">
          <div className="sheet-head"><h2 id="profile-title">Profile and lead delivery</h2></div>
          <div className="sheet-body">
            <form className="form" onSubmit={(e) => { e.preventDefault(); profileSave.save('/api/account', { about: profile.about, city: profile.city, contactEmail: profile.contactEmail, contactPhone: profile.contactPhone }) }}>
              <div className="field">
                <label htmlFor="about">About your business</label>
                <textarea id="about" maxLength={600} value={profile.about} onChange={(e) => setProfile((p) => ({ ...p, about: e.target.value }))} aria-describedby="about-help" />
                <p className="field-help" id="about-help">Customers read this on your public profile.</p>
              </div>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="acc-city">City</label>
                  <input id="acc-city" maxLength={80} value={profile.city} onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="acc-phone">Phone for lead alerts</label>
                  <input id="acc-phone" type="tel" inputMode="tel" value={profile.contactPhone} onChange={(e) => setProfile((p) => ({ ...p, contactPhone: e.target.value }))} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="acc-email">Email for new leads</label>
                <input id="acc-email" type="email" value={profile.contactEmail} onChange={(e) => setProfile((p) => ({ ...p, contactEmail: e.target.value }))} aria-describedby="acc-email-help" />
                <p className="field-help" id="acc-email-help">Empty: leads go to your sign-in email, {data.email}.</p>
              </div>
              <div className="actions">
                <button type="submit" className="btn" disabled={profileSave.busy}>Save profile</button>
                <Status s={profileSave} />
              </div>
            </form>
          </div>
        </section>
        </div>
        <div className="settings-col">
        <section className="sheet" aria-labelledby="plan-title">
          <div className="sheet-head">
            <h2 id="plan-title">Plan and leads</h2>
            <span className="tag">{provider.plan ? `${provider.plan.name}${quota.planLapsed ? ', lapsed' : ''}` : 'No plan'}</span>
          </div>
          <div className="sheet-body form">
            <dl className="facts">
              <div><dt>Used this cycle</dt><dd><span className="mono">{quota.quotaUsed} / {quota.monthlyQuota}</span></dd></div>
              <div><dt>Credits</dt><dd><span className="mono">{quota.credits}</span></dd></div>
              <div><dt>Cycle renews</dt><dd>{formatDay(quota.cycleEndsAt)}</dd></div>
              {quota.paidThrough && <div><dt>Paid through</dt><dd>{formatDay(quota.paidThrough)}</dd></div>}
            </dl>
            {!data.billingConfigured && (
              <p className="alert" role="note">Online payment is not set up yet. To change plan or add leads, ask the operator, who can do it for you.</p>
            )}
            {[['Monthly plans', monthly, 'leads a month'], ['Top-ups', topups, 'extra leads, used after your monthly ones']].map(([title, list, unit]) =>
              (list as Plan[]).length > 0 && (
                <div key={title as string}>
                  <h3>{title as string}</h3>
                  <ul className="rows rows-bare">
                    {(list as Plan[]).map((p) => (
                      <li key={p.id} className="row row-line">
                        <div>
                          <span className="row-title">{p.name}</span>
                          <span className="meta"> {p.leads} {unit as string}</span>
                        </div>
                        <div className="actions">
                          <span className="mono">{formatMoney(p.priceMinor, p.currency)}</span>
                          {p.isExample && <span className="meta">Example price</span>}
                          {data.billingConfigured && <button type="button" className="btn btn-sm" disabled={billing.busy} onClick={() => buy(p.id)}>{p.kind === 'topup' ? 'Buy' : provider.plan?.id === p.id ? 'Renew' : 'Choose'}</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )}
            <Status s={billing} />
            {data.payments.length > 0 && (
              <div>
                <h3>Payments</h3>
                <table className="table-stack">
                  <thead><tr><th scope="col">Date</th><th scope="col">For</th><th scope="col" className="num">Amount</th><th scope="col">Status</th></tr></thead>
                  <tbody>
                    {data.payments.map((p) => (
                      <tr key={p.id}><th scope="row">{formatDay(p.createdAt)}</th><td data-label="For">{p.plan ?? p.kind}</td><td className="num mono" data-label="Amount">{formatMoney(p.amountMinor, p.currency)}</td><td data-label="Status">{p.status}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section className="sheet" aria-labelledby="password-title">
          <div className="sheet-head"><h2 id="password-title">Password</h2></div>
          <div className="sheet-body">
            <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await password.save('/api/auth/password', passwords, 'POST', 'Password changed. Other devices are signed out.')) setPasswords({ current: '', next: '' }) }}>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="pw-current">Current password</label>
                  <input id="pw-current" type="password" autoComplete="current-password" value={passwords.current} onChange={(e) => setPasswords((p) => ({ ...p, current: e.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="pw-next">New password</label>
                  <input id="pw-next" type="password" autoComplete="new-password" value={passwords.next} onChange={(e) => setPasswords((p) => ({ ...p, next: e.target.value }))} />
                </div>
              </div>
              <div className="actions">
                <button type="submit" className="btn" disabled={password.busy}>Change password</button>
                <Status s={password} idle="At least 10 characters." />
              </div>
            </form>
          </div>
        </section>
        </div>
      </div>
    </>
  )
}

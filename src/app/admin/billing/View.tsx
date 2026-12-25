'use client'
// src/app/admin/billing/View.tsx
// Plans and top-up packs with their prices, payments recorded so far, and a
// form to record a payment taken outside the app.
import { useState } from 'react'
import { api, formatDay, formatMoney, useLoad } from '@/lib/client'

type Plan = { id: number; name: string; kind: string; leads: number; priceMinor: number; currency: string; active: boolean; isExample: boolean; providers: number }
type Payment = { id: number; provider: string; plan: string | null; kind: string; leads: number; amountMinor: number; currency: string; status: string; source: string; note: string; createdAt: string }
type Data = { billingConfigured: boolean; plans: Plan[]; payments: Payment[] }
type Providers = { providers: { id: number; name: string }[] }

function PlanRow({ plan, onSaved }: { plan: Plan; onSaved: () => void }) {
  const [form, setForm] = useState({ name: plan.name, leads: String(plan.leads), price: String(plan.priceMinor / 100), active: plan.active })
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const p = `plan${plan.id}`

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/admin/plans/${plan.id}`, { method: 'PATCH', body: { name: form.name, leads: Number(form.leads), priceMinor: Math.round(Number(form.price) * 100), active: form.active } })
      setMessage({ text: 'Saved.', failed: false })
      onSaved()
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Not saved.', failed: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="row">
      <form className="plan-form" onSubmit={save}>
        <div className="field"><label htmlFor={`${p}-name`}>Name</label><input id={`${p}-name`} value={form.name} maxLength={60} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></div>
        <div className="field"><label htmlFor={`${p}-leads`}>{plan.kind === 'topup' ? 'Credits in pack' : 'Leads a month'}</label><input id={`${p}-leads`} type="number" min={1} value={form.leads} onChange={(e) => setForm((f) => ({ ...f, leads: e.target.value }))} /></div>
        <div className="field"><label htmlFor={`${p}-price`}>Price ({plan.currency})</label><input id={`${p}-price`} type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} /></div>
        <label className="check"><input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />On offer</label>
        <button type="submit" className="btn btn-sm" disabled={busy}>Save</button>
      </form>
      <p className={`field-help${message?.failed ? ' is-error' : ''}`} role="status">
        {message?.text ?? (plan.isExample ? 'Example price from the seed data. Set your own and save.' : plan.kind === 'monthly' ? `${plan.providers} ${plan.providers === 1 ? 'provider' : 'providers'} on this plan.` : '')}
      </p>
    </li>
  )
}

export default function BillingView() {
  const { data, error, loading, reload } = useLoad<Data>('/api/admin/plans')
  const providers = useLoad<Providers>('/api/admin/providers')
  const [fresh, setFresh] = useState({ name: '', kind: 'monthly', leads: '', price: '' })
  const [pay, setPay] = useState({ providerId: '', planId: '', amount: '', note: '' })
  const [message, setMessage] = useState<{ where: 'plan' | 'pay'; text: string; failed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(where: 'plan' | 'pay', fn: () => Promise<unknown>, ok: string) {
    setBusy(true)
    try {
      await fn()
      setMessage({ where, text: ok, failed: false })
      await reload()
    } catch (err) {
      setMessage({ where, text: err instanceof Error ? err.message : 'Not saved.', failed: true })
    } finally {
      setBusy(false)
    }
  }

  const header = (
    <div className="page-header">
      <div>
        <h1>Billing</h1>
        <p className="page-subtitle">What providers can buy, what it costs, and what has been paid.</p>
      </div>
    </div>
  )
  if (loading) return <>{header}<div className="stack" aria-busy="true"><span className="visually-hidden">Loading billing…</span><span className="skel skel-w80" /><span className="skel skel-w60" /></div></>
  if (!data) return <>{header}<div className="alert alert-error" role="alert">{error ?? 'Billing could not be loaded.'} <button type="button" className="btn btn-sm" onClick={reload}>Try again</button></div></>

  const currency = data.plans[0]?.currency ?? 'INR'
  const status = (where: 'plan' | 'pay', idle = '') => <span className={`field-help${message?.where === where && message.failed ? ' is-error' : ''}`} role="status">{message?.where === where ? message.text : idle}</span>

  return (
    <>
      {header}
      {!data.billingConfigured && (
        <p className="alert" role="note">
          Online payment is not configured (the RAZORPAY_* variables are not set), so providers cannot pay in the app. Put a provider on a plan under Providers, and record what they paid you here.
        </p>
      )}

      <section aria-labelledby="plans-title">
        <h2 id="plans-title">Plans and top-ups</h2>
        {data.plans.length === 0 ? <p className="meta">No plans yet. Add one below.</p> : (
          <ul className="rows">
            {data.plans.map((plan) => <PlanRow key={plan.id} plan={plan} onSaved={reload} />)}
          </ul>
        )}
        <form className="plan-form plan-new" onSubmit={(e) => { e.preventDefault(); run('plan', () => api('/api/admin/plans', { body: { name: fresh.name, kind: fresh.kind, leads: Number(fresh.leads), priceMinor: Math.round(Number(fresh.price) * 100), currency } }), 'Added.').then(() => setFresh({ name: '', kind: 'monthly', leads: '', price: '' })) }}>
          <div className="field"><label htmlFor="new-plan-name">New plan name</label><input id="new-plan-name" value={fresh.name} maxLength={60} onChange={(e) => setFresh((f) => ({ ...f, name: e.target.value }))} /></div>
          <div className="field"><label htmlFor="new-plan-kind">Kind</label><select id="new-plan-kind" value={fresh.kind} onChange={(e) => setFresh((f) => ({ ...f, kind: e.target.value }))}><option value="monthly">Monthly plan</option><option value="topup">Top-up pack</option></select></div>
          <div className="field"><label htmlFor="new-plan-leads">Leads</label><input id="new-plan-leads" type="number" min={1} value={fresh.leads} onChange={(e) => setFresh((f) => ({ ...f, leads: e.target.value }))} /></div>
          <div className="field"><label htmlFor="new-plan-price">Price ({currency})</label><input id="new-plan-price" type="number" min={0} step="0.01" value={fresh.price} onChange={(e) => setFresh((f) => ({ ...f, price: e.target.value }))} /></div>
          <button type="submit" className="btn btn-sm" disabled={busy}>Add</button>
        </form>
        {status('plan')}
      </section>

      <section aria-labelledby="record-title">
        <h2 id="record-title">Record a payment</h2>
        <form className="form form-narrow" onSubmit={(e) => { e.preventDefault(); run('pay', () => api('/api/admin/payments', { body: { providerId: Number(pay.providerId), planId: Number(pay.planId), amountMinor: pay.amount === '' ? undefined : Math.round(Number(pay.amount) * 100), note: pay.note } }), 'Recorded and applied.').then(() => setPay({ providerId: '', planId: '', amount: '', note: '' })) }}>
          <div className="field-row">
            <div className="field"><label htmlFor="pay-provider">Provider</label><select id="pay-provider" value={pay.providerId} onChange={(e) => setPay((f) => ({ ...f, providerId: e.target.value }))}><option value="">Choose</option>{(providers.data?.providers ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div className="field"><label htmlFor="pay-plan">Paid for</label><select id="pay-plan" value={pay.planId} onChange={(e) => setPay((f) => ({ ...f, planId: e.target.value }))}><option value="">Choose</option>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          </div>
          <div className="field-row">
            <div className="field"><label htmlFor="pay-amount">Amount ({currency}) <span className="optional">optional</span></label><input id="pay-amount" type="number" min={0} step="0.01" value={pay.amount} onChange={(e) => setPay((f) => ({ ...f, amount: e.target.value }))} aria-describedby="pay-amount-help" /><p className="field-help" id="pay-amount-help">Empty: the plan&rsquo;s price.</p></div>
            <div className="field"><label htmlFor="pay-note">Note <span className="optional">optional</span></label><input id="pay-note" maxLength={300} value={pay.note} onChange={(e) => setPay((f) => ({ ...f, note: e.target.value }))} /></div>
          </div>
          <div className="actions">
            <button type="submit" className="btn" disabled={busy}>Record payment</button>
            {status('pay', 'A plan payment starts a paid month for the provider; a top-up adds its credits.')}
          </div>
        </form>
      </section>

      <section aria-labelledby="payments-title">
        <h2 id="payments-title">Payments</h2>
        {data.payments.length === 0 ? <p className="meta">No payments recorded yet.</p> : (
          <div className="table-wrap">
            <table className="table-stack">
              <thead><tr><th scope="col">Provider</th><th scope="col">Date</th><th scope="col">For</th><th scope="col" className="num">Amount</th><th scope="col">Status</th><th scope="col">Source</th></tr></thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}><th scope="row">{p.provider}</th><td data-label="Date">{formatDay(p.createdAt)}</td><td data-label="For">{p.plan ?? p.kind}{p.note ? ` (${p.note})` : ''}</td><td className="num mono" data-label="Amount">{formatMoney(p.amountMinor, p.currency)}</td><td data-label="Status">{p.status}</td><td data-label="Source">{p.source}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

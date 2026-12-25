'use client'
// src/app/admin/providers/View.tsx
// The operator manages providers: approve applications, set plan, quota,
// credits, areas and services, and create or reset a provider's login.
import { useState } from 'react'
import { api, formatDay, useLoad } from '@/lib/client'

type ServiceLink = { serviceId: number; mandatory: boolean }
type Row = {
  id: number
  name: string
  status: string
  paused: boolean
  city: string
  areas: string[]
  planId: number | null
  plan: string | null
  services: ServiceLink[]
  logins: { id: number; email: string; lastLoginAt: string | null }[]
  totalLeads: number
  monthlyQuota: number
  quotaUsed: number
  credits: number
  cycleEndsAt: string
  planLapsed: boolean
}
type Data = { billingConfigured: boolean; baseQuota: number; services: { id: number; name: string }[]; plans: { id: number; name: string; kind: string; leads: number }[]; providers: Row[] }

function Editor({ row, data, onSaved }: { row: Row; data: Data; onSaved: () => void }) {
  const [form, setForm] = useState({ name: row.name, planId: row.planId === null ? '' : String(row.planId), monthlyQuota: String(row.monthlyQuota), addCredits: '', areas: row.areas.join(', '), paused: row.paused })
  const [services, setServices] = useState<ServiceLink[]>(row.services)
  const [login, setLogin] = useState({ email: row.logins[0]?.email ?? '', password: '' })
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true)
    setMessage(null)
    try {
      await fn()
      setMessage({ text: ok, failed: false })
      onSaved()
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Not saved.', failed: true })
    } finally {
      setBusy(false)
    }
  }

  const patch = (body: Record<string, unknown>, ok = 'Saved.') => run(() => api(`/api/admin/providers/${row.id}`, { method: 'PATCH', body }), ok)

  function save(e: React.FormEvent) {
    e.preventDefault()
    const body: Record<string, unknown> = {
      name: form.name,
      paused: form.paused,
      areas: form.areas.split(/[,\n]/).map((a) => a.trim()).filter(Boolean),
      services,
    }
    const planId = form.planId === '' ? null : Number(form.planId)
    if (planId !== row.planId) body.planId = planId
    else if (Number(form.monthlyQuota) !== row.monthlyQuota) body.monthlyQuota = Number(form.monthlyQuota)
    if (form.addCredits.trim()) body.addCredits = Number(form.addCredits)
    patch(body).then(() => setForm((f) => ({ ...f, addCredits: '' })))
  }

  const toggleService = (serviceId: number, on: boolean) => setServices((list) => (on ? [...list, { serviceId, mandatory: false }] : list.filter((s) => s.serviceId !== serviceId)))
  const toggleMandatory = (serviceId: number, mandatory: boolean) => setServices((list) => list.map((s) => (s.serviceId === serviceId ? { ...s, mandatory } : s)))
  const p = `p${row.id}`

  return (
    <div className="editor">
      {row.status === 'pending' && (
        <div className="alert" role="status">
          <p>This business applied to join. Approving it puts it in the rotation for the services ticked below.</p>
          <div className="actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => patch({ status: 'active' }, 'Approved.')}>Approve</button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => patch({ status: 'rejected' }, 'Rejected.')}>Reject</button>
          </div>
        </div>
      )}
      {row.status === 'rejected' && (
        <div className="actions"><button type="button" className="btn btn-sm" disabled={busy} onClick={() => patch({ status: 'active' }, 'Approved.')}>Approve after all</button></div>
      )}

      <form className="form" onSubmit={save}>
        <div className="field-row">
          <div className="field">
            <label htmlFor={`${p}-name`}>Name</label>
            <input id={`${p}-name`} value={form.name} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor={`${p}-plan`}>Plan</label>
            <select id={`${p}-plan`} value={form.planId} onChange={(e) => setForm((f) => ({ ...f, planId: e.target.value }))} aria-describedby={`${p}-plan-help`}>
              <option value="">No plan ({data.baseQuota} leads a month)</option>
              {data.plans.filter((pl) => pl.kind === 'monthly').map((pl) => (
                <option key={pl.id} value={pl.id}>{pl.name} ({pl.leads} leads a month)</option>
              ))}
            </select>
            <p className="field-help" id={`${p}-plan-help`}>Changing it starts a new cycle today, without a payment.</p>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor={`${p}-quota`}>Leads per cycle</label>
            <input id={`${p}-quota`} type="number" min={0} value={form.monthlyQuota} disabled={(form.planId === '' ? null : Number(form.planId)) !== row.planId} onChange={(e) => setForm((f) => ({ ...f, monthlyQuota: e.target.value }))} aria-describedby={`${p}-quota-help`} />
            <p className="field-help" id={`${p}-quota-help`}>Set by the plan. Change it here for a one-off allowance.</p>
          </div>
          <div className="field">
            <label htmlFor={`${p}-credits`}>Add credits</label>
            <input id={`${p}-credits`} type="number" value={form.addCredits} placeholder="0" onChange={(e) => setForm((f) => ({ ...f, addCredits: e.target.value }))} aria-describedby={`${p}-credits-help`} />
            <p className="field-help" id={`${p}-credits-help`}>Has {row.credits}. A negative number takes some away.</p>
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${p}-areas`}>Cities or pincodes covered</label>
          <input id={`${p}-areas`} value={form.areas} onChange={(e) => setForm((f) => ({ ...f, areas: e.target.value }))} aria-describedby={`${p}-areas-help`} />
          <p className="field-help" id={`${p}-areas-help`}>Separate with commas. Empty means everywhere.</p>
        </div>
        <fieldset className="field checks">
          <legend>Services</legend>
          {data.services.map((s) => {
            const link = services.find((x) => x.serviceId === s.id)
            return (
              <div key={s.id} className="check-row">
                <label className="check"><input type="checkbox" checked={!!link} onChange={(e) => toggleService(s.id, e.target.checked)} />{s.name}</label>
                {link && <label className="check"><input type="checkbox" checked={link.mandatory} onChange={(e) => toggleMandatory(s.id, e.target.checked)} />Always gets this service&rsquo;s leads</label>}
              </div>
            )
          })}
          <label className="check"><input type="checkbox" checked={form.paused} onChange={(e) => setForm((f) => ({ ...f, paused: e.target.checked }))} />Paused: receives no new leads</label>
        </fieldset>
        <div className="actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Save provider</button>
          <span className={`field-help${message?.failed ? ' is-error' : ''}`} role="status">{message?.text ?? ''}</span>
        </div>
      </form>

      <form className="form" onSubmit={(e) => { e.preventDefault(); run(() => api(`/api/admin/providers/${row.id}/login`, { body: login }), 'Login saved. Give the provider the password; older sessions are signed out.').then(() => setLogin((l) => ({ ...l, password: '' }))) }}>
        <h3>Login</h3>
        <div className="field-row">
          <div className="field">
            <label htmlFor={`${p}-email`}>Sign-in email</label>
            <input id={`${p}-email`} type="email" autoComplete="off" value={login.email} onChange={(e) => setLogin((l) => ({ ...l, email: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor={`${p}-password`}>New password</label>
            <input id={`${p}-password`} type="text" autoComplete="off" value={login.password} onChange={(e) => setLogin((l) => ({ ...l, password: e.target.value }))} aria-describedby={`${p}-password-help`} />
            <p className="field-help" id={`${p}-password-help`}>At least 10 characters. {row.logins[0] ? `Last sign-in: ${row.logins[0].lastLoginAt ? formatDay(row.logins[0].lastLoginAt) : 'never'}.` : 'This provider has no login yet.'}</p>
          </div>
        </div>
        <div className="actions">
          <button type="submit" className="btn btn-sm" disabled={busy}>{row.logins[0] ? 'Replace login' : 'Create login'}</button>
        </div>
      </form>
    </div>
  )
}

export default function ProvidersAdminView() {
  const { data, error, loading, reload } = useLoad<Data>('/api/admin/providers')
  const [open, setOpen] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [fresh, setFresh] = useState({ name: '', city: '', email: '', password: '', serviceIds: [] as number[] })
  const [addError, setAddError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setAddError(null)
    try {
      await api('/api/admin/providers', { body: fresh })
      setFresh({ name: '', city: '', email: '', password: '', serviceIds: [] })
      setAdding(false)
      await reload()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Not added.')
    } finally {
      setBusy(false)
    }
  }

  const serviceName = (id: number) => data?.services.find((s) => s.id === id)?.name ?? `Service ${id}`
  const sorted = data ? [...data.providers].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || a.id - b.id) : []

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Providers</h1>
          <p className="page-subtitle">Who receives leads, on which plan, for which services and areas.</p>
        </div>
        <button type="button" className="btn btn-primary" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>{adding ? 'Close' : 'Add a provider'}</button>
      </div>

      {error && <div className="alert alert-error" role="alert">{error} <button type="button" className="btn btn-sm" onClick={reload}>Try again</button></div>}

      {adding && data && (
        <section className="sheet form-sheet" aria-labelledby="add-title">
          <div className="sheet-head"><h2 id="add-title">New provider</h2></div>
          <div className="sheet-body">
            <form className="form" onSubmit={add}>
              <div className="field-row">
                <div className="field"><label htmlFor="new-name">Business name</label><input id="new-name" value={fresh.name} maxLength={100} onChange={(e) => setFresh((f) => ({ ...f, name: e.target.value }))} aria-required /></div>
                <div className="field"><label htmlFor="new-city">City</label><input id="new-city" value={fresh.city} maxLength={80} onChange={(e) => setFresh((f) => ({ ...f, city: e.target.value }))} /></div>
              </div>
              <fieldset className="field checks">
                <legend>Services</legend>
                {data.services.map((s) => (
                  <label key={s.id} className="check"><input type="checkbox" checked={fresh.serviceIds.includes(s.id)} onChange={(e) => setFresh((f) => ({ ...f, serviceIds: e.target.checked ? [...f.serviceIds, s.id] : f.serviceIds.filter((id) => id !== s.id) }))} />{s.name}</label>
                ))}
              </fieldset>
              <div className="field-row">
                <div className="field"><label htmlFor="new-email">Sign-in email <span className="optional">optional</span></label><input id="new-email" type="email" autoComplete="off" value={fresh.email} onChange={(e) => setFresh((f) => ({ ...f, email: e.target.value }))} /></div>
                <div className="field"><label htmlFor="new-password">Password</label><input id="new-password" type="text" autoComplete="off" value={fresh.password} onChange={(e) => setFresh((f) => ({ ...f, password: e.target.value }))} /></div>
              </div>
              <div className="actions">
                <button type="submit" className="btn btn-primary" disabled={busy}>Add provider</button>
                <span className={`field-help${addError ? ' is-error' : ''}`} role="status">{addError ?? 'It joins the end of each service\u2019s rotation.'}</span>
              </div>
            </form>
          </div>
        </section>
      )}

      {loading ? (
        <div className="stack" aria-busy="true"><span className="visually-hidden">Loading providers…</span><span className="skel skel-w80" /><span className="skel skel-w60" /><span className="skel skel-w80" /></div>
      ) : data && sorted.length === 0 ? (
        <div className="empty"><h2>No providers yet</h2><p>Add the first one, or wait for a business to apply.</p></div>
      ) : (
        <ul className="rows">
          {sorted.map((row) => (
            <li key={row.id} className="row">
              <div className="row-main">
                <span className="row-title">{row.name}</span>
                <div className="actions">
                  {row.status === 'pending' && <span className="tag tag-in">Applied</span>}
                  {row.status === 'rejected' && <span className="tag tag-out">Rejected</span>}
                  {row.paused && <span className="tag tag-out">Paused</span>}
                  <button type="button" className="btn btn-sm" aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)}>{open === row.id ? 'Close' : 'Manage'}</button>
                </div>
              </div>
              <dl className="facts facts-row">
                <div><dt>Plan</dt><dd>{row.plan ?? 'No plan'}{row.planLapsed ? ' (lapsed)' : ''}</dd></div>
                <div><dt>Leads used</dt><dd><span className="mono">{row.quotaUsed} of {row.monthlyQuota}</span>, <span className="mono">{row.credits}</span> {row.credits === 1 ? 'credit' : 'credits'}</dd></div>
                <div><dt>Renews</dt><dd>{formatDay(row.cycleEndsAt)}</dd></div>
                <div><dt>Services</dt><dd>{row.services.length ? row.services.map((s) => `${serviceName(s.serviceId)}${s.mandatory ? ' (always)' : ''}`).join(', ') : 'None'}</dd></div>
                <div><dt>Areas</dt><dd className="areas">{row.areas.length ? row.areas.join(', ') : 'All areas'}</dd></div>
                <div className="facts-wide"><dt>Login</dt><dd>{row.logins[0]?.email ?? 'None'}</dd></div>
              </dl>
              {open === row.id && data && <Editor row={row} data={data} onSaved={reload} />}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

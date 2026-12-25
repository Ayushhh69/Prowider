'use client'
// src/app/apply/View.tsx
// A business applies to receive leads. The account works at once; leads start
// after the operator approves it.
import Link from 'next/link'
import { useState } from 'react'
import { api, ApiError } from '@/lib/client'

const EMPTY = { name: '', email: '', password: '', phone: '', city: '', about: '', website: '' }

export default function ApplyView({ services }: { services: { id: number; name: string }[] }) {
  const [form, setForm] = useState(EMPTY)
  const [serviceIds, setServiceIds] = useState<number[]>([])
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const set = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (serviceIds.length === 0) {
      setFields({ services: 'Choose at least one service.' })
      return
    }
    setBusy(true)
    setError(null)
    setFields({})
    try {
      await api('/api/apply', { body: { ...form, serviceIds } })
      setDone(true)
    } catch (err) {
      const apiErr = err as ApiError
      setError(apiErr.message)
      setFields((apiErr.data?.fields as Record<string, string>) ?? {})
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <>
        <div className="page-header">
          <div>
            <h1>Application received</h1>
            <p className="page-subtitle">Your account is ready. Leads start once the operator has approved your business.</p>
          </div>
        </div>
        <div className="actions">
          <Link href="/login" className="btn btn-primary">Sign in</Link>
        </div>
      </>
    )
  }

  const input = (name: keyof typeof EMPTY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, help = '') => (
    <div className="field">
      <label htmlFor={`apply-${name}`}>{label}</label>
      <input id={`apply-${name}`} name={name} value={form[name]} onChange={set} aria-invalid={fields[name] ? true : undefined} aria-describedby={`apply-${name}-help`} {...props} />
      <p className={`field-help${fields[name] ? ' is-error' : ''}`} id={`apply-${name}-help`}>{fields[name] ?? help}</p>
    </div>
  )

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Become a provider</h1>
          <p className="page-subtitle">Apply once. The operator reviews each business before it receives leads.</p>
        </div>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <section className="sheet form-sheet" aria-label="Application">
        <div className="sheet-body">
          <form className="form" onSubmit={submit} noValidate>
            {input('name', 'Business name', { autoComplete: 'organization', maxLength: 100, 'aria-required': true })}
            <div className="field-row">
              {input('city', 'City', { autoComplete: 'address-level2', maxLength: 80, 'aria-required': true })}
              {input('phone', 'Phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel' }, 'For lead alerts by text, if the operator enables them')}
            </div>
            <fieldset className="field checks" aria-describedby="apply-services-help">
              <legend>Services you offer</legend>
              {services.map((s) => (
                <label key={s.id} className="check">
                  <input type="checkbox" checked={serviceIds.includes(s.id)} onChange={(e) => setServiceIds((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((id) => id !== s.id)))} />
                  {s.name}
                </label>
              ))}
              <p className={`field-help${fields.services ? ' is-error' : ''}`} id="apply-services-help">{fields.services ?? ''}</p>
            </fieldset>
            <div className="field">
              <label htmlFor="apply-about">About the business <span className="optional">optional</span></label>
              <textarea id="apply-about" name="about" maxLength={600} value={form.about} onChange={set} />
              <p className="field-help">Shown on your public profile. You can change it later.</p>
            </div>
            <div className="field-row">
              {input('email', 'Email', { type: 'email', autoComplete: 'username', 'aria-required': true }, 'You sign in with it, and leads are sent to it')}
              {input('password', 'Password', { type: 'password', autoComplete: 'new-password', 'aria-required': true }, 'At least 10 characters')}
            </div>
            <div className="visually-hidden" aria-hidden="true">
              <label htmlFor="apply-website">Leave this empty</label>
              <input id="apply-website" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
              {busy ? <><span className="spinner" />Sending…</> : 'Send application'}
            </button>
            <p className="note">By applying you accept the <Link href="/terms">terms</Link>. Already approved? <Link href="/login">Sign in</Link>.</p>
          </form>
        </div>
      </section>
    </>
  )
}

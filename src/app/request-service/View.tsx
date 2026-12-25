'use client'
// src/app/request-service/View.tsx
// The customer's request form: the fields, the phone check by one-time code,
// and the receipt with the reference.
import Link from 'next/link'
import { useRef, useState } from 'react'
import { api, ApiError } from '@/lib/client'
import { BUDGET_LABELS, LEAD_FIELDS, LEAD_LIMITS, URGENCY_LABELS, isValidPincode, normalizePhone, validateLead, validateLeadField, type LeadField, type LeadFieldErrors } from '@/lib/leads'

type Receipt = { lead: { id: number; name: string; service: string; reference: string }; assignedProviders: { id: number; name: string }[] }
type Mode = 'sms' | 'dev' | 'off' | 'unavailable'

const EMPTY = { name: '', phone: '', city: '', pincode: '', serviceId: '', urgency: '', budget: '', description: '', website: '' }

const FIELD_HELP: Record<LeadField, string> = {
  name: '',
  phone: '7 to 15 digits, country code optional',
  city: '',
  serviceId: '',
  description: `What you need done, up to ${LEAD_LIMITS.description} characters`,
}

export default function RequestForm({ services, otpMode }: { services: { id: number; name: string }[]; otpMode: Mode }) {
  const [form, setForm] = useState(EMPTY)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [fieldErrors, setFieldErrors] = useState<LeadFieldErrors & { pincode?: string }>({})
  const [touched, setTouched] = useState<Partial<Record<LeadField, boolean>>>({})
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  // Phone check: the code step, and the proof once the code was right
  const [codeStep, setCodeStep] = useState<{ phone: string; devCode?: string } | null>(null)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [proof, setProof] = useState<{ phone: string; token: string } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)

  const closed = otpMode === 'unavailable'

  function setFieldError(field: LeadField, message: string | null) {
    setFieldErrors((prev) => {
      const next = { ...prev }
      if (message) next[field] = message
      else delete next[field]
      return next
    })
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
    setError(null)
    // Once a field has been left, check it again on every change
    if ((LEAD_FIELDS as string[]).includes(name) && touched[name as LeadField]) setFieldError(name as LeadField, validateLeadField(name as LeadField, value))
  }

  function handleBlur(e: React.FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    const field = e.target.name as LeadField
    setTouched((prev) => ({ ...prev, [field]: true }))
    setFieldError(field, validateLeadField(field, e.target.value))
  }

  function focusField(field: string) {
    const el = formRef.current?.elements.namedItem(field)
    if (el instanceof HTMLElement) el.focus()
  }

  async function sendLead(phoneToken: string | null) {
    try {
      const data = await api<Receipt>('/api/leads', { body: { ...form, phoneToken } })
      setReceipt(data)
      setForm(EMPTY)
      setTouched({})
      setFieldErrors({})
      setCodeStep(null)
      setProof(null)
      setCode('')
      requestAnimationFrame(() => resultRef.current?.focus())
    } catch (err) {
      const apiErr = err as ApiError
      setError(apiErr.message)
      if (apiErr.data?.needsVerification) setProof(null)
      const serverFields = apiErr.data?.fields as LeadFieldErrors | undefined
      if (serverFields && typeof serverFields === 'object') {
        setFieldErrors(serverFields)
        const first = Object.keys(serverFields)[0]
        if (first) focusField(first)
      }
    }
  }

  async function requestCode(phone: string) {
    const data = await api<{ devCode?: string }>('/api/otp/request', { body: { phone } })
    setCodeStep({ phone, devCode: data.devCode })
    setCode('')
    setCodeError(null)
    requestAnimationFrame(() => codeRef.current?.focus())
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (closed) return

    // Check every field first and stop at the first one that needs fixing
    const errors: LeadFieldErrors & { pincode?: string } = validateLead(form)
    if (form.pincode.trim() && !isValidPincode(form.pincode)) errors.pincode = 'A pincode is 3 to 10 letters or digits.'
    setFieldErrors(errors)
    setTouched({ name: true, phone: true, city: true, serviceId: true, description: true })
    const firstInvalid = [...LEAD_FIELDS, 'pincode'].find((f) => errors[f as LeadField])
    if (firstInvalid) return focusField(firstInvalid)

    setLoading(true)
    setError(null)
    setReceipt(null)
    setCopied(null)
    try {
      const phone = normalizePhone(form.phone)
      if (otpMode === 'off') await sendLead(null)
      else if (proof && proof.phone === phone) await sendLead(proof.token)
      else await requestCode(phone)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault()
    if (!codeStep) return
    if (!/^\d{6}$/.test(code.trim())) return setCodeError('Enter the 6 digits of the code.')
    setLoading(true)
    setCodeError(null)
    try {
      const data = await api<{ token: string }>('/api/otp/verify', { body: { phone: codeStep.phone, code: code.trim() } })
      setProof({ phone: codeStep.phone, token: data.token })
      setCodeStep(null)
      await sendLead(data.token)
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  async function resendCode() {
    if (!codeStep) return
    setLoading(true)
    try {
      await requestCode(codeStep.phone)
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference)
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
  }

  // Shared wiring for a field: its state, its helper line and its error
  const fieldProps = (field: LeadField) => ({
    'aria-required': true,
    'aria-invalid': fieldErrors[field] ? true : undefined,
    'aria-describedby': `${field}-help`,
    onChange: handleChange,
    onBlur: handleBlur,
    disabled: closed,
  })
  const helpLine = (field: LeadField) => (
    <p className={`field-help${fieldErrors[field] ? ' is-error' : ''}`} id={`${field}-help`}>
      {fieldErrors[field] ?? FIELD_HELP[field]}
    </p>
  )

  if (receipt) {
    return (
      <div className="request-done">
        <div className="page-header">
          <div>
            <h1 tabIndex={-1} ref={resultRef}>
              Request received
            </h1>
            <p className="page-subtitle">
              Your {receipt.lead.service} request is with {receipt.assignedProviders.length} {receipt.assignedProviders.length === 1 ? 'provider' : 'providers'}. They will call you on the number you gave.
            </p>
          </div>
        </div>
        <section className="sheet" aria-label="Your reference">
          <div className="sheet-body receipt">
            <dl className="receipt-ref">
              <dt>Your reference</dt>
              <dd className="mono">{receipt.lead.reference}</dd>
            </dl>
            <div className="actions">
              <button type="button" className="btn btn-sm" onClick={() => copyReference(receipt.lead.reference)}>
                Copy reference
              </button>
              <Link className="btn btn-sm" href={`/track?ref=${receipt.lead.reference}`}>
                Track this request
              </Link>
            </div>
            <p className="field-help" role="status">
              {copied === 'yes' ? 'Copied.' : copied === 'failed' ? 'Copying is blocked here. Write the reference down.' : 'Keep it, with your phone number, to check progress and to review the provider you choose.'}
            </p>
          </div>
        </section>
        <section className="sheet" aria-labelledby="assigned-title">
          <div className="sheet-head">
            <h2 id="assigned-title">Who has your request</h2>
          </div>
          <ul className="plain-list">
            {receipt.assignedProviders.map((p) => (
              <li key={p.id}>
                <Link href={`/providers/${p.id}`}>{p.name}</Link>
              </li>
            ))}
          </ul>
        </section>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setReceipt(null)}>
            Send another request
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Request a service</h1>
          <p className="page-subtitle">Tell us what you need. Up to three local providers get your request and call you back.</p>
        </div>
      </div>

      {closed && (
        <div className="alert" role="alert">
          Requests are paused: phone verification is not set up on this server yet. Please come back later.
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {codeStep ? (
        <section className="sheet form-sheet" aria-labelledby="code-title">
          <div className="sheet-head">
            <h2 id="code-title">Confirm your phone number</h2>
          </div>
          <div className="sheet-body">
            <form className="form" onSubmit={handleVerify} noValidate>
              <p>
                We sent a 6-digit code to <span className="mono">{codeStep.phone}</span>. It lasts 10 minutes.
              </p>
              {codeStep.devCode && (
                <div className="alert" role="note" data-dev-code={codeStep.devCode}>
                  <p><strong>Development mode.</strong> No SMS gateway is configured, so nothing was sent.</p>
                  <p>Your code is <span className="mono">{codeStep.devCode}</span>. This never appears in production.</p>
                </div>
              )}
              <div className="field field-short">
                <label htmlFor="otp-code">Code</label>
                <input id="otp-code" name="code" ref={codeRef} className="mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-invalid={codeError ? true : undefined} aria-describedby="otp-help" />
                <p className={`field-help${codeError ? ' is-error' : ''}`} id="otp-help" role="status">
                  {codeError ?? ''}
                </p>
              </div>
              <div className="actions">
                <button type="submit" className="btn btn-primary" disabled={loading} aria-busy={loading}>
                  {loading ? <><span className="spinner" />Checking…</> : 'Confirm and send request'}
                </button>
                <button type="button" className="btn" onClick={resendCode} disabled={loading}>
                  Send a new code
                </button>
                <button type="button" className="btn" onClick={() => setCodeStep(null)} disabled={loading}>
                  Change the number
                </button>
              </div>
            </form>
          </div>
        </section>
      ) : (
        <section className="sheet form-sheet" aria-labelledby="enquiry-title">
          <div className="sheet-head">
            <h2 id="enquiry-title">Your request</h2>
          </div>
          <div className="sheet-body">
            <form className="form" onSubmit={handleSubmit} ref={formRef} noValidate>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="name">Full name</label>
                  <input id="name" name="name" type="text" autoComplete="name" maxLength={LEAD_LIMITS.name} value={form.name} required {...fieldProps('name')} />
                  {helpLine('name')}
                </div>
                <div className="field">
                  <label htmlFor="phone">Phone number</label>
                  <input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" value={form.phone} required {...fieldProps('phone')} />
                  {helpLine('phone')}
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="city">City</label>
                  <input id="city" name="city" type="text" autoComplete="address-level2" maxLength={LEAD_LIMITS.city} value={form.city} required {...fieldProps('city')} />
                  {helpLine('city')}
                </div>
                <div className="field">
                  <label htmlFor="pincode">Pincode <span className="optional">optional</span></label>
                  <input id="pincode" name="pincode" type="text" autoComplete="postal-code" maxLength={10} value={form.pincode} onChange={handleChange} disabled={closed} aria-invalid={fieldErrors.pincode ? true : undefined} aria-describedby="pincode-help" />
                  <p className={`field-help${fieldErrors.pincode ? ' is-error' : ''}`} id="pincode-help">
                    {fieldErrors.pincode ?? 'Helps match providers who work in your area'}
                  </p>
                </div>
              </div>

              <div className="field">
                <label htmlFor="serviceId">Service</label>
                <select id="serviceId" name="serviceId" value={form.serviceId} required {...fieldProps('serviceId')}>
                  <option value="">Choose a service</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                {helpLine('serviceId')}
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="urgency">When do you need it? <span className="optional">optional</span></label>
                  <select id="urgency" name="urgency" value={form.urgency} onChange={handleChange} disabled={closed}>
                    <option value="">Not said</option>
                    {Object.entries(URGENCY_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="budget">Size of the job <span className="optional">optional</span></label>
                  <select id="budget" name="budget" value={form.budget} onChange={handleChange} disabled={closed}>
                    <option value="">Not said</option>
                    {Object.entries(BUDGET_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="description">What do you need?</label>
                <textarea id="description" name="description" maxLength={LEAD_LIMITS.description} value={form.description} required {...fieldProps('description')} />
                {helpLine('description')}
              </div>

              {/* Hidden from people; a script that fills every field gives itself away */}
              <div className="visually-hidden" aria-hidden="true">
                <label htmlFor="website">Leave this empty</label>
                <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={handleChange} />
              </div>

              <button type="submit" className="btn btn-primary" disabled={loading || closed} aria-busy={loading}>
                {loading ? <><span className="spinner" />Sending…</> : otpMode === 'off' ? 'Send request' : 'Continue'}
              </button>
              <p className="note">
                {otpMode === 'off' ? 'Your details go only to the providers matched to your request.' : 'Next we text a code to confirm your number. Your details go only to the providers matched to your request.'}{' '}
                See the <Link href="/privacy">privacy notice</Link>.
              </p>
            </form>
          </div>
        </section>
      )}
    </>
  )
}

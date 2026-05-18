'use client'
// src/app/request-service/page.tsx
import { useState } from 'react'
import Nav from '@/components/Nav'

type AssignedProvider = { id: number; name: string }
type SuccessResult = {
  lead: { id: number; name: string; service: string }
  assignedProviders: AssignedProvider[]
}

export default function RequestServicePage() {
  const [form, setForm] = useState({
    name: '',
    phone: '',
    city: '',
    serviceId: '',
    description: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<SuccessResult | null>(null)

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }))
    setError(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setSuccess(null)

    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()

      if (!res.ok) {
        setError(data.error || 'Something went wrong')
        return
      }

      setSuccess(data)
      setForm({ name: '', phone: '', city: '', serviceId: '', description: '' })
    } catch {
      setError('Network error — please try again')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Nav />
      <main className="page">
        <div style={{ maxWidth: 560 }}>
          <div className="page-header">
            <div className="page-tag">Feature 1</div>
            <h1 className="page-title">Request a Service</h1>
            <p className="page-subtitle">Submit your enquiry. Providers will be notified instantly.</p>
          </div>

          {success && (
            <div style={{ marginBottom: 24 }}>
              <div className="alert alert-success">
                <span>✓</span>
                <div>
                  <strong>Lead #{success.lead.id} submitted successfully!</strong>
                  <div style={{ marginTop: 4, opacity: 0.8 }}>
                    {success.lead.service} enquiry from {success.lead.name}
                  </div>
                </div>
              </div>
              <div className="card" style={{ marginTop: 12 }}>
                <div className="card-header">
                  <span className="card-title">Assigned Providers</span>
                  <span className="badge badge-green">{success.assignedProviders.length} assigned</span>
                </div>
                <div className="card-body">
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {success.assignedProviders.map((p) => (
                      <span key={p.id} className="badge badge-accent">
                        {p.name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="alert alert-error" style={{ marginBottom: 24 }}>
              <span>✕</span>
              <span>{error}</span>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <span className="card-title">Enquiry Form</span>
            </div>
            <div className="card-body">
              <form className="form" onSubmit={handleSubmit}>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="name">Full Name</label>
                    <input
                      id="name"
                      name="name"
                      type="text"
                      placeholder="Rahul Sharma"
                      value={form.name}
                      onChange={handleChange}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="phone">Phone Number</label>
                    <input
                      id="phone"
                      name="phone"
                      type="tel"
                      placeholder="9999999999"
                      value={form.phone}
                      onChange={handleChange}
                      required
                    />
                  </div>
                </div>

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="city">City</label>
                    <input
                      id="city"
                      name="city"
                      type="text"
                      placeholder="Mumbai"
                      value={form.city}
                      onChange={handleChange}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="serviceId">Service Type</label>
                    <select
                      id="serviceId"
                      name="serviceId"
                      value={form.serviceId}
                      onChange={handleChange}
                      required
                    >
                      <option value="">Select a service</option>
                      <option value="1">Service 1</option>
                      <option value="2">Service 2</option>
                      <option value="3">Service 3</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="description">Description</label>
                  <textarea
                    id="description"
                    name="description"
                    placeholder="Describe your service requirements..."
                    value={form.description}
                    onChange={handleChange}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-full btn-lg"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <span className="spinner" />
                      Submitting...
                    </>
                  ) : (
                    'Submit Enquiry →'
                  )}
                </button>
              </form>
            </div>
          </div>

          <div style={{ marginTop: 16, padding: '12px 16px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
            <strong style={{ color: 'var(--text-dim)' }}>Note:</strong>{' '}
            The same phone number cannot submit a lead for the same service twice.
            Different services are allowed.
          </div>
        </div>
      </main>
    </>
  )
}

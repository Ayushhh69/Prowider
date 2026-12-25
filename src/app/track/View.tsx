'use client'
// src/app/track/View.tsx
// A customer checks a request with its reference and phone number, and can
// review a provider once that provider has marked the job agreed.
import Link from 'next/link'
import { useState } from 'react'
import { api, formatDay } from '@/lib/client'
import { CUSTOMER_STATUS_LABELS, isLeadStatus } from '@/lib/leads'

type Row = { id: number; name: string; status: string; canReview: boolean; reviewed: boolean }
type Result = { reference: string; service: string; city: string; createdAt: string; providers: Row[] }

export default function TrackView({ initialReference }: { initialReference: string }) {
  const [lookup, setLookup] = useState({ reference: initialReference, phone: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [reviewing, setReviewing] = useState<number | null>(null)
  const [review, setReview] = useState({ rating: '', comment: '' })
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function load() {
    setResult(await api<Result>('/api/leads/lookup', { body: lookup }))
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault()
    if (!lookup.reference.trim() || !lookup.phone.trim()) {
      setResult(null)
      return setError('Enter the reference and the phone number.')
    }
    setLoading(true)
    setError(null)
    try {
      await load()
    } catch (err) {
      setResult(null)
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  async function handleReview(e: React.FormEvent, providerId: number) {
    e.preventDefault()
    if (!review.rating) return setReviewError('Choose a rating.')
    setSaving(true)
    setReviewError(null)
    try {
      await api('/api/reviews', { body: { ...lookup, providerId, rating: Number(review.rating), comment: review.comment } })
      setReviewing(null)
      setReview({ rating: '', comment: '' })
      await load()
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Track a request</h1>
          <p className="page-subtitle">Enter the reference from your receipt and the phone number you used.</p>
        </div>
      </div>

      <section className="sheet form-sheet" aria-label="Find your request">
        <div className="sheet-body">
          <form className="form" onSubmit={handleLookup} noValidate>
            <div className="field-row">
              <div className="field">
                <label htmlFor="lookup-reference">Reference</label>
                <input id="lookup-reference" name="reference" type="text" className="mono" autoComplete="off" placeholder="PW-000042" value={lookup.reference} onChange={(e) => setLookup((prev) => ({ ...prev, reference: e.target.value }))} aria-required aria-describedby="lookup-help" />
              </div>
              <div className="field">
                <label htmlFor="lookup-phone">Phone number</label>
                <input id="lookup-phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" value={lookup.phone} onChange={(e) => setLookup((prev) => ({ ...prev, phone: e.target.value }))} aria-required aria-describedby="lookup-help" />
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={loading} aria-busy={loading}>
              {loading ? <><span className="spinner" />Checking…</> : 'Check progress'}
            </button>
            <p className={`field-help${error ? ' is-error' : ''}`} id="lookup-help" role="status">
              {error ?? ''}
            </p>
          </form>
        </div>
      </section>

      {result && (
        <section className="sheet" aria-labelledby="progress-title">
          <div className="sheet-head">
            <h2 id="progress-title">
              <span className="mono">{result.reference}</span>
            </h2>
            <span className="meta">
              {result.service} in {result.city}, sent {formatDay(result.createdAt)}
            </span>
          </div>
          {result.providers.length === 0 ? (
            <p className="sheet-body meta">No provider has been assigned to this request yet.</p>
          ) : (
            <ul className="rows">
              {result.providers.map((p) => (
                <li key={p.id} className="row">
                  <div className="row-main">
                    <Link href={`/providers/${p.id}`} className="row-title">{p.name}</Link>
                    <span className={`tag${p.status === 'contacted' || p.status === 'won' ? ' tag-green' : ''}`}>{CUSTOMER_STATUS_LABELS[isLeadStatus(p.status) ? p.status : 'new']}</span>
                  </div>
                  {p.reviewed && <p className="meta">You reviewed this provider. Thank you.</p>}
                  {p.canReview && reviewing !== p.id && (
                    <div className="actions">
                      <button type="button" className="btn btn-sm" onClick={() => { setReviewing(p.id); setReviewError(null) }}>
                        Write a review
                      </button>
                    </div>
                  )}
                  {p.canReview && reviewing === p.id && (
                    <form className="form" onSubmit={(e) => handleReview(e, p.id)} noValidate>
                      <div className="field field-short">
                        <label htmlFor={`rating-${p.id}`}>Rating for {p.name}</label>
                        <select id={`rating-${p.id}`} value={review.rating} onChange={(e) => setReview((r) => ({ ...r, rating: e.target.value }))} aria-required>
                          <option value="">Choose</option>
                          <option value="5">5, excellent</option>
                          <option value="4">4, good</option>
                          <option value="3">3, fine</option>
                          <option value="2">2, poor</option>
                          <option value="1">1, bad</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor={`comment-${p.id}`}>What was it like? <span className="optional">optional</span></label>
                        <textarea id={`comment-${p.id}`} maxLength={1000} value={review.comment} onChange={(e) => setReview((r) => ({ ...r, comment: e.target.value }))} />
                      </div>
                      <div className="actions">
                        <button type="submit" className="btn btn-primary btn-sm" disabled={saving} aria-busy={saving}>
                          {saving ? 'Saving…' : 'Publish review'}
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => setReviewing(null)}>
                          Cancel
                        </button>
                      </div>
                      <p className={`field-help${reviewError ? ' is-error' : ''}`} role="status">
                        {reviewError ?? 'Your first name is shown with the review on the provider\u2019s profile.'}
                      </p>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  )
}

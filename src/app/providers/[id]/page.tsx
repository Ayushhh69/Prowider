// src/app/providers/[id]/page.tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import Shell from '@/components/Shell'
import { publicProviders } from '@/lib/profiles'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  if (!/^\d{1,9}$/.test(id)) return null
  return (await publicProviders(parseInt(id, 10)))[0] ?? null
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const provider = await load((await params).id)
  return { title: provider ? provider.name : 'Provider not found' }
}

const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export default async function ProviderProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const provider = await load((await params).id)
  if (!provider) notFound()

  return (
    <Shell narrow>
      <div className="page-header">
        <div>
          <h1>{provider.name}</h1>
          <p className="page-subtitle">
            {[provider.services.join(', '), provider.city].filter(Boolean).join(' in ') || 'Service provider'}
          </p>
        </div>
        <Link href="/request-service" className="btn btn-primary">
          Request a service
        </Link>
      </div>

      <dl className="facts">
        <div>
          <dt>Rating</dt>
          <dd>{provider.rating !== null ? <><span className="mono">{provider.rating.toFixed(1)}</span> out of 5 from {provider.reviewCount} {provider.reviewCount === 1 ? 'review' : 'reviews'}</> : 'No reviews yet'}</dd>
        </div>
        <div>
          <dt>Works in</dt>
          <dd className="areas">{provider.areas.length ? provider.areas.join(', ') : 'All areas'}</dd>
        </div>
        <div>
          <dt>On Prowider since</dt>
          <dd>{day(provider.memberSince)}</dd>
        </div>
        {(provider.badge || provider.paused) && (
          <div>
            <dt>Availability</dt>
            <dd>{provider.paused ? 'Not taking new requests right now' : provider.badge}</dd>
          </div>
        )}
      </dl>

      {provider.about && (
        <section aria-labelledby="about-title" className="prose">
          <h2 id="about-title">About</h2>
          <p>{provider.about}</p>
        </section>
      )}

      <section aria-labelledby="reviews-title">
        <h2 id="reviews-title">Reviews</h2>
        {provider.reviews.length === 0 ? (
          <p className="meta">No reviews yet. Only customers whose job this provider took on can leave one.</p>
        ) : (
          <ul className="rows rows-bare">
            {provider.reviews.map((r) => (
              <li key={r.id} className="row">
                <div className="row-main">
                  <span className="row-title"><span className="mono">{r.rating}</span> out of 5</span>
                  <span className="meta">{r.author}, {r.service}, {day(r.createdAt)}</span>
                </div>
                {r.comment && <p>{r.comment}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  )
}

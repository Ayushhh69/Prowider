// src/app/providers/page.tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import Shell from '@/components/Shell'
import { publicProviders } from '@/lib/profiles'

export const metadata: Metadata = { title: 'Providers' }
export const dynamic = 'force-dynamic'

export default async function ProvidersPage() {
  const providers = await publicProviders()
  return (
    <Shell>
      <div className="page-header">
        <div>
          <h1>Providers</h1>
          <p className="page-subtitle">The businesses that receive requests sent through Prowider.</p>
        </div>
        <Link href="/request-service" className="btn btn-primary">
          Request a service
        </Link>
      </div>

      {providers.length === 0 ? (
        <div className="empty">
          <h2>No providers yet</h2>
          <p>Providers appear here once the operator has approved them.</p>
          <Link href="/apply" className="btn">Apply to join</Link>
        </div>
      ) : (
        <ul className="rows rows-bare">
          {providers.map((p) => (
            <li key={p.id} className="row">
              <div className="row-main">
                <Link href={`/providers/${p.id}`} className="row-title">{p.name}</Link>
                <span className="meta">
                  {p.rating !== null ? <><span className="mono">{p.rating.toFixed(1)}</span> out of 5, {p.reviewCount} {p.reviewCount === 1 ? 'review' : 'reviews'}</> : 'No reviews yet'}
                </span>
              </div>
              <p className="meta">{[p.services.join(', '), p.city].filter(Boolean).join(' in ')}</p>
              {p.badge && <p className="meta">{p.badge}</p>}
            </li>
          ))}
        </ul>
      )}
    </Shell>
  )
}

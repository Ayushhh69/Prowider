// src/app/page.tsx
import Link from 'next/link'
import Nav from '@/components/Nav'

export default function Home() {
  return (
    <>
      <Nav />
      <main className="page">
        <div style={{ maxWidth: 640 }}>
          <div className="page-tag">Prowider System</div>
          <h1 className="page-title">Mini Lead<br />Distribution</h1>
          <p className="page-subtitle" style={{ marginTop: 16, fontSize: 15, lineHeight: 1.7 }}>
            A simplified lead generation and distribution platform. Customers submit service enquiries.
            The system automatically assigns leads to providers based on business rules, quotas, and fair rotation.
          </p>

          <div style={{ marginTop: 40, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Link href="/request-service" className="btn btn-primary btn-lg">
              Submit a Lead →
            </Link>
            <Link href="/dashboard" className="btn btn-outline btn-lg">
              View Dashboard
            </Link>
          </div>

          <div className="grid-3" style={{ marginTop: 48 }}>
            {[
              { label: 'Services', value: '3', desc: 'Available service types' },
              { label: 'Providers', value: '8', desc: 'Active service providers' },
              { label: 'Quota', value: '10', desc: 'Monthly leads per provider' },
            ].map((s) => (
              <div key={s.label} className="card">
                <div className="card-body">
                  <div className="stat-value text-accent">{s.value}</div>
                  <div className="stat-label" style={{ marginTop: 4 }}>{s.label}</div>
                  <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-dim)' }}>{s.desc}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="card" style={{ marginTop: 24 }}>
            <div className="card-header">
              <span className="card-title">Assignment Rules</span>
            </div>
            <div className="card-body">
              <table style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Mandatory</th>
                    <th>Pool</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><span className="badge badge-accent">Service 1</span></td>
                    <td>Provider 1</td>
                    <td className="text-muted">Providers 2, 3, 4</td>
                  </tr>
                  <tr>
                    <td><span className="badge badge-accent">Service 2</span></td>
                    <td>Provider 5</td>
                    <td className="text-muted">Providers 6, 7, 8</td>
                  </tr>
                  <tr>
                    <td><span className="badge badge-accent">Service 3</span></td>
                    <td>Provider 1 + Provider 4</td>
                    <td className="text-muted">Providers 2, 3, 5, 6, 7, 8</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </>
  )
}

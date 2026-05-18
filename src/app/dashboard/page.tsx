'use client'
// src/app/dashboard/page.tsx
import { useState, useEffect, useCallback, useRef } from 'react'
import Nav from '@/components/Nav'

type Lead = {
  id: number
  customerName: string
  phone: string
  city: string
  service: string
  description: string
  assignedAt: string
}

type Provider = {
  id: number
  name: string
  monthlyQuota: number
  totalLeadsReceived: number
  thisMonthCount: number
  remainingQuota: number
  leads: Lead[]
}

function QuotaBar({ used, max }: { used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (used / max) * 100) : 0
  const color =
    pct >= 90 ? 'var(--red)' : pct >= 60 ? 'var(--accent)' : 'var(--green)'
  return (
    <div className="quota-bar">
      <div
        className="quota-bar-fill"
        style={{ width: `${pct}%`, background: color }}
      />
    </div>
  )
}

export default function DashboardPage() {
  const [providers, setProviders] = useState<Provider[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sseStatus, setSseStatus] = useState<'connecting' | 'connected' | 'error'>('connecting')
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [expandedProvider, setExpandedProvider] = useState<number | null>(null)
  const [newLeadFlash, setNewLeadFlash] = useState<number[]>([]) // provider IDs to flash
  const eventSourceRef = useRef<EventSource | null>(null)

  const fetchProviders = useCallback(async () => {
    try {
      const res = await fetch('/api/providers')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setProviders(data)
      setLastUpdate(new Date())
      setError(null)
    } catch {
      setError('Failed to load provider data')
    } finally {
      setLoading(false)
    }
  }, [])

  // Initial load
  useEffect(() => {
    fetchProviders()
  }, [fetchProviders])

  // SSE subscription for real-time updates
  useEffect(() => {
    const connect = () => {
      const es = new EventSource('/api/events')
      eventSourceRef.current = es

      es.addEventListener('connected', () => {
        setSseStatus('connected')
      })

      es.addEventListener('lead_assigned', (e) => {
        const data = JSON.parse(e.data)
        const affectedIds: number[] = data.assignedProviders?.map((p: { id: number }) => p.id) ?? []

        // Flash the affected provider cards
        setNewLeadFlash(affectedIds)
        setTimeout(() => setNewLeadFlash([]), 2000)

        // Refetch all provider data
        fetchProviders()
      })

      es.addEventListener('quota_reset', () => {
        fetchProviders()
      })

      es.onerror = () => {
        setSseStatus('error')
        es.close()
        // Reconnect after 3 seconds
        setTimeout(connect, 3000)
      }
    }

    connect()

    return () => {
      eventSourceRef.current?.close()
    }
  }, [fetchProviders])

  const totalLeads = providers.reduce((s, p) => s + p.thisMonthCount, 0)
  const avgQuotaUsed =
    providers.length > 0
      ? Math.round((providers.reduce((s, p) => s + p.thisMonthCount, 0) / providers.length) * 10) / 10
      : 0
  const atCapacity = providers.filter((p) => p.remainingQuota === 0).length

  return (
    <>
      <Nav />
      <main className="page">
        {/* Header */}
        <div className="page-header">
          <div className="flex items-center justify-between">
            <div>
              <div className="page-tag">Feature 3 + 4</div>
              <h1 className="page-title">Provider Dashboard</h1>
              <p className="page-subtitle">Real-time lead assignment monitor</p>
            </div>
            <div className="flex items-center gap-3">
              <div
                className="flex items-center gap-2"
                style={{ fontSize: 11, color: 'var(--text-muted)' }}
              >
                <span
                  className={`dot ${
                    sseStatus === 'connected'
                      ? 'dot-green'
                      : sseStatus === 'error'
                      ? 'dot-red'
                      : 'dot-yellow'
                  }`}
                />
                {sseStatus === 'connected'
                  ? 'Live'
                  : sseStatus === 'error'
                  ? 'Reconnecting...'
                  : 'Connecting...'}
              </div>
              {lastUpdate && (
                <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  Updated {lastUpdate.toLocaleTimeString()}
                </span>
              )}
              <button className="btn btn-outline" onClick={fetchProviders}>
                ↻ Refresh
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: 24 }}>
            <span>✕</span>
            <span>{error}</span>
          </div>
        )}

        {/* Summary stats */}
        <div className="grid-4" style={{ marginBottom: 32 }}>
          {[
            { label: 'Total Providers', value: providers.length, color: 'var(--text)' },
            { label: 'Leads This Month', value: totalLeads, color: 'var(--accent)' },
            { label: 'Avg Leads/Provider', value: avgQuotaUsed, color: 'var(--blue)' },
            { label: 'At Capacity', value: atCapacity, color: atCapacity > 0 ? 'var(--red)' : 'var(--green)' },
          ].map((s) => (
            <div key={s.label} className="card">
              <div className="card-body">
                <div className="stat-value" style={{ color: s.color }}>
                  {loading ? '—' : s.value}
                </div>
                <div className="stat-label" style={{ marginTop: 4 }}>
                  {s.label}
                </div>
              </div>
            </div>
          ))}
        </div>

        {loading ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: 40,
              color: 'var(--text-muted)',
            }}
          >
            <span className="spinner" />
            Loading providers...
          </div>
        ) : (
          <div className="grid-2" style={{ gap: 16 }}>
            {providers.map((provider) => {
              const isFlashing = newLeadFlash.includes(provider.id)
              const isExpanded = expandedProvider === provider.id
              const pct =
                provider.monthlyQuota > 0
                  ? (provider.thisMonthCount / provider.monthlyQuota) * 100
                  : 0

              return (
                <div
                  key={provider.id}
                  className="card"
                  style={{
                    outline: isFlashing ? '2px solid var(--accent)' : '2px solid transparent',
                    transition: 'outline 0.3s',
                  }}
                >
                  <div className="card-header">
                    <div className="flex items-center gap-3">
                      <div
                        style={{
                          width: 32,
                          height: 32,
                          background: 'var(--accent-dim)',
                          border: '1px solid var(--accent-border)',
                          borderRadius: 'var(--radius)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontFamily: 'var(--font-display)',
                          fontWeight: 800,
                          fontSize: 13,
                          color: 'var(--accent)',
                        }}
                      >
                        {provider.id}
                      </div>
                      <div>
                        <div className="card-title">{provider.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                          {provider.thisMonthCount} / {provider.monthlyQuota} leads this month
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {provider.remainingQuota === 0 ? (
                        <span className="badge badge-red">Full</span>
                      ) : (
                        <span className="badge badge-green">
                          {provider.remainingQuota} left
                        </span>
                      )}
                      {isFlashing && (
                        <span className="badge badge-accent">New!</span>
                      )}
                    </div>
                  </div>

                  <div style={{ padding: '12px 20px' }}>
                    <div className="flex justify-between" style={{ fontSize: 11, marginBottom: 6 }}>
                      <span style={{ color: 'var(--text-muted)' }}>Quota used</span>
                      <span style={{ color: 'var(--text-dim)' }}>{Math.round(pct)}%</span>
                    </div>
                    <QuotaBar used={provider.thisMonthCount} max={provider.monthlyQuota} />
                  </div>

                  <div style={{ padding: '0 20px 16px' }}>
                    <div className="flex justify-between items-center" style={{ marginBottom: 10 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                        Recent Leads ({provider.leads.length})
                      </span>
                      {provider.leads.length > 3 && (
                        <button
                          className="btn btn-outline"
                          style={{ padding: '4px 10px', fontSize: 10 }}
                          onClick={() => setExpandedProvider(isExpanded ? null : provider.id)}
                        >
                          {isExpanded ? 'Show less' : `Show all ${provider.leads.length}`}
                        </button>
                      )}
                    </div>

                    {provider.leads.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--text-dim)', fontStyle: 'italic' }}>
                        No leads assigned yet
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {(isExpanded ? provider.leads : provider.leads.slice(0, 3)).map((lead) => (
                          <div
                            key={lead.id}
                            style={{
                              padding: '10px 12px',
                              background: 'var(--surface-2)',
                              borderRadius: 'var(--radius)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            <div className="flex justify-between items-center">
                              <strong style={{ fontSize: 12 }}>{lead.customerName}</strong>
                              <span className="badge badge-accent" style={{ fontSize: 9 }}>
                                {lead.service}
                              </span>
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                              {lead.city} · {lead.phone}
                            </div>
                            <div
                              style={{
                                fontSize: 11,
                                color: 'var(--text-dim)',
                                marginTop: 4,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {lead.description}
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 4 }}>
                              {new Date(lead.assignedAt).toLocaleString()}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>
    </>
  )
}

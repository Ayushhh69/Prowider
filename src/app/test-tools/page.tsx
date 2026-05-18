'use client'
// src/app/test-tools/page.tsx
import { useState } from 'react'
import Nav from '@/components/Nav'

type LogEntry = {
  id: string
  time: string
  type: 'info' | 'success' | 'error' | 'warn'
  message: string
  detail?: string
}

function addEntry(
  setLog: React.Dispatch<React.SetStateAction<LogEntry[]>>,
  type: LogEntry['type'],
  message: string,
  detail?: string
) {
  const entry: LogEntry = {
    id: Math.random().toString(36).slice(2),
    time: new Date().toLocaleTimeString(),
    type,
    message,
    detail,
  }
  setLog((prev) => [entry, ...prev].slice(0, 100))
}

export default function TestToolsPage() {
  const [log, setLog] = useState<LogEntry[]>([])
  const [loadingReset, setLoadingReset] = useState(false)
  const [loadingWebhookRepeat, setLoadingWebhookRepeat] = useState(false)
  const [loadingGenerate, setLoadingGenerate] = useState(false)
  // Store one idempotency key per session to test idempotency
  const [webhookKey, setWebhookKey] = useState<string | null>(null)

  // ── Button 1: Reset quota (single webhook call, new key) ────────────────
  async function handleResetQuota() {
    setLoadingReset(true)
    const key = crypto.randomUUID()
    setWebhookKey(key)
    addEntry(setLog, 'info', `Calling webhook with new key: ${key.slice(0, 8)}...`)

    try {
      const res = await fetch('/api/webhook/reset-quota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotency_key: key }),
      })
      const data = await res.json()

      if (data.success && !data.duplicate) {
        addEntry(setLog, 'success', 'Quota reset successful', 'All providers reset to 10 leads/month')
      } else if (data.duplicate) {
        addEntry(setLog, 'warn', 'Duplicate webhook — no changes made', `First processed at: ${data.processedAt}`)
      } else {
        addEntry(setLog, 'error', 'Webhook failed', data.error)
      }
    } catch (err) {
      addEntry(setLog, 'error', 'Network error', String(err))
    } finally {
      setLoadingReset(false)
    }
  }

  // ── Button 2: Call webhook 5 times with the SAME key (idempotency test) ─
  async function handleRepeatWebhook() {
    if (!webhookKey) {
      addEntry(setLog, 'warn', 'No webhook key found', 'Click "Reset Provider Quota" first to generate a key')
      return
    }

    setLoadingWebhookRepeat(true)
    addEntry(setLog, 'info', `Calling webhook 5× with same key: ${webhookKey.slice(0, 8)}...`)

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        fetch('/api/webhook/reset-quota', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idempotency_key: webhookKey }),
        }).then((r) => r.json())
      )
    )

    let duplicates = 0
    let errors = 0
    let resets = 0

    for (const r of results) {
      if (r.status === 'fulfilled') {
        if (r.value.duplicate) duplicates++
        else if (r.value.success) resets++
        else errors++
      } else {
        errors++
      }
    }

    addEntry(
      setLog,
      duplicates === 5 || (duplicates + resets === 5 && resets <= 1) ? 'success' : 'warn',
      `Idempotency test complete`,
      `${resets} actual reset(s), ${duplicates} duplicate(s) blocked, ${errors} error(s)`
    )

    setLoadingWebhookRepeat(false)
  }

  // ── Button 3: Generate 10 leads simultaneously ──────────────────────────
  async function handleGenerateLeads() {
    setLoadingGenerate(true)
    addEntry(setLog, 'info', 'Firing 10 leads concurrently...')

    try {
      const res = await fetch('/api/test/generate-leads', { method: 'POST' })
      const data = await res.json()

      if (res.ok) {
        addEntry(
          setLog,
          data.failed === 0 ? 'success' : 'warn',
          `Generated ${data.succeeded}/${data.total} leads`,
          data.failed > 0
            ? `${data.failed} failed: ${data.failureReasons.join(', ')}`
            : 'All leads assigned correctly under concurrency'
        )
      } else {
        addEntry(setLog, 'error', 'Failed to generate leads', data.error)
      }
    } catch (err) {
      addEntry(setLog, 'error', 'Network error', String(err))
    } finally {
      setLoadingGenerate(false)
    }
  }

  const logColors: Record<LogEntry['type'], string> = {
    info: 'var(--text-muted)',
    success: 'var(--green)',
    error: 'var(--red)',
    warn: 'var(--accent)',
  }

  const logIcons: Record<LogEntry['type'], string> = {
    info: '›',
    success: '✓',
    error: '✕',
    warn: '⚠',
  }

  return (
    <>
      <Nav />
      <main className="page">
        <div className="page-header">
          <div className="page-tag">Feature 5</div>
          <h1 className="page-title">Test Tools</h1>
          <p className="page-subtitle">
            Webhook simulation panel — test idempotency, concurrency, and quota reset
          </p>
        </div>

        <div className="grid-2" style={{ gap: 24, alignItems: 'start' }}>
          {/* Left: Action buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* Button 1 */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">1. Reset Provider Quota</span>
                <span className="badge badge-green">Webhook</span>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                  Simulates a payment gateway confirming a provider subscription.
                  Generates a fresh idempotency key and resets all provider quotas to 10.
                  <br /><br />
                  The quota can <strong style={{ color: 'var(--text)' }}>only</strong> be reset via this webhook —
                  never from the normal customer UI.
                </p>
                <button
                  className="btn btn-success btn-full"
                  onClick={handleResetQuota}
                  disabled={loadingReset}
                >
                  {loadingReset ? <><span className="spinner" /> Calling...</> : '↻ Reset All Quotas to 10'}
                </button>
                {webhookKey && (
                  <div style={{ fontSize: 10, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
                    Current key: {webhookKey}
                  </div>
                )}
              </div>
            </div>

            {/* Button 2 */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">2. Test Idempotency</span>
                <span className="badge badge-accent">5× Same Key</span>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                  Calls the webhook 5 times simultaneously using the <strong style={{ color: 'var(--text)' }}>same idempotency key</strong>.
                  Only the first call should apply. All subsequent calls must be no-ops.
                  <br /><br />
                  Run "Reset Quota" first to generate a key.
                </p>
                <button
                  className="btn btn-outline btn-full"
                  onClick={handleRepeatWebhook}
                  disabled={loadingWebhookRepeat || !webhookKey}
                >
                  {loadingWebhookRepeat ? <><span className="spinner" /> Testing...</> : '⚡ Call Webhook 5× Same Key'}
                </button>
                {!webhookKey && (
                  <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                    ↑ Click button 1 first to generate a key
                  </div>
                )}
              </div>
            </div>

            {/* Button 3 */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">3. Concurrency Stress Test</span>
                <span className="badge badge-red">10 Leads</span>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                  Fires 10 lead creation requests <strong style={{ color: 'var(--text)' }}>simultaneously</strong> to
                  test the allocation system under load. Verifies that concurrent leads are assigned
                  correctly without index corruption or duplicate assignments.
                  <br /><br />
                  Check the Dashboard tab in real-time to see leads appearing.
                </p>
                <button
                  className="btn btn-danger btn-full"
                  onClick={handleGenerateLeads}
                  disabled={loadingGenerate}
                >
                  {loadingGenerate ? <><span className="spinner" /> Generating...</> : '⚡ Generate 10 Leads Now'}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Log output */}
          <div className="card" style={{ position: 'sticky', top: 80 }}>
            <div className="card-header">
              <span className="card-title">Activity Log</span>
              <div className="flex items-center gap-2">
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{log.length} entries</span>
                {log.length > 0 && (
                  <button
                    className="btn btn-outline"
                    style={{ padding: '4px 10px', fontSize: 10 }}
                    onClick={() => setLog([])}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div
              style={{
                height: 520,
                overflowY: 'auto',
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
              }}
            >
              {log.length === 0 ? (
                <div
                  style={{
                    padding: 24,
                    color: 'var(--text-dim)',
                    textAlign: 'center',
                    marginTop: 40,
                  }}
                >
                  No activity yet.
                  <br />
                  Click a button to start.
                </div>
              ) : (
                log.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      padding: '10px 16px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      gap: 10,
                    }}
                  >
                    <span style={{ color: logColors[entry.type], flexShrink: 0, width: 12 }}>
                      {logIcons[entry.type]}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ color: logColors[entry.type] }}>{entry.message}</div>
                      {entry.detail && (
                        <div style={{ color: 'var(--text-dim)', fontSize: 11, marginTop: 2 }}>
                          {entry.detail}
                        </div>
                      )}
                      <div style={{ color: 'var(--text-dim)', fontSize: 10, marginTop: 4 }}>
                        {entry.time}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </main>
    </>
  )
}

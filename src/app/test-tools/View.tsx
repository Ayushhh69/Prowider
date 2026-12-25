'use client'
// src/app/test-tools/View.tsx
import { useEffect, useState } from 'react'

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

export default function TestToolsView() {
  const [log, setLog] = useState<LogEntry[]>([])
  const [loadingReset, setLoadingReset] = useState(false)
  const [loadingWebhookRepeat, setLoadingWebhookRepeat] = useState(false)
  const [loadingGenerate, setLoadingGenerate] = useState(false)
  // Store one idempotency key per session to test idempotency
  const [webhookKey, setWebhookKey] = useState<string | null>(null)
  // null while asking the server; the tools only work when ENABLE_TEST_TOOLS=1
  const [enabled, setEnabled] = useState<boolean | null>(null)

  useEffect(() => {
    fetch('/api/test/status')
      .then((res) => setEnabled(res.ok))
      .catch(() => setEnabled(false))
  }, [])

  // ── Button 1: Reset quota (single webhook call, new key) ────────────────
  async function handleResetQuota() {
    setLoadingReset(true)
    const key = crypto.randomUUID()
    setWebhookKey(key)
    addEntry(setLog, 'info', `Calling webhook with new key: ${key.slice(0, 8)}…`)

    try {
      // A test-only route runs the same reset as the webhook, so the webhook
      // secret never reaches the browser
      const res = await fetch('/api/test/reset-quota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotency_key: key }),
      })
      const data = await res.json()

      if (data.success && !data.duplicate) {
        addEntry(setLog, 'success', 'Quota reset successful', 'Every provider is back to its plan or base monthly number')
      } else if (data.duplicate) {
        addEntry(setLog, 'warn', 'Duplicate webhook, no changes made', `First processed at: ${data.processedAt}`)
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
      addEntry(setLog, 'warn', 'No webhook key found', 'Click “Reset Provider Quota” first to generate a key')
      return
    }

    setLoadingWebhookRepeat(true)
    addEntry(setLog, 'info', `Calling webhook 5× with same key: ${webhookKey.slice(0, 8)}…`)

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        fetch('/api/test/reset-quota', {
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
    addEntry(setLog, 'info', 'Firing 10 leads concurrently…')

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

  const logLevels: Record<LogEntry['type'], string> = {
    info: 'info',
    success: 'ok',
    error: 'fail',
    warn: 'warn',
  }

  return (
    <>
        <div className="page-header">
          <div>
            <h1>Test tools</h1>
            <p className="page-subtitle">
              Webhook simulation panel: test idempotency, concurrency, and quota reset
            </p>
          </div>
        </div>

        {enabled === false && (
          <div className="sheet" role="status">
            <section className="tool" aria-labelledby="tools-disabled">
              <div className="tool-head">
                <h2 id="tools-disabled">Test tools are disabled</h2>
              </div>
              <p>
                These tools write test data to the database, so they are switched off on this deployment.
                Set <span className="mono">ENABLE_TEST_TOOLS=1</span> in the server environment and restart to use them.
              </p>
            </section>
          </div>
        )}

        <div className="tools" hidden={enabled !== true}>
          {/* Left: Action buttons */}
          <div className="sheet">
            {/* Button 1 */}
            <section className="tool" aria-labelledby="tool-1">
              <div className="tool-head">
                <h2 id="tool-1">1. Reset provider quota</h2>
                <span className="meta">Webhook</span>
              </div>
              <p>
                Simulates a payment gateway confirming a provider subscription.
                Generates a fresh idempotency key and returns every provider to its plan's monthly number (the base number where there is no plan).
              </p>
              <p>
                The quota can <strong>only</strong> be reset via this webhook,
                never from the normal customer UI.
              </p>
              <button
                type="button"
                className="btn"
                onClick={handleResetQuota}
                disabled={loadingReset}
                aria-busy={loadingReset}
              >
                {loadingReset ? <><span className="spinner" /> Calling…</> : 'Reset all quotas'}
              </button>
              {webhookKey && (
                <div className="tool-key">
                  Current key: <span className="mono">{webhookKey}</span>
                </div>
              )}
            </section>

            {/* Button 2 */}
            <section className="tool" aria-labelledby="tool-2">
              <div className="tool-head">
                <h2 id="tool-2">2. Test idempotency</h2>
                <span className="meta">5 calls, same key</span>
              </div>
              <p>
                Calls the webhook 5 times simultaneously using the <strong>same idempotency key</strong>.
                Only the first call should apply. All subsequent calls must be no-ops.
              </p>
              <p>Run “Reset Quota” first to generate a key.</p>
              <button
                type="button"
                className="btn"
                onClick={handleRepeatWebhook}
                disabled={loadingWebhookRepeat || !webhookKey}
                aria-busy={loadingWebhookRepeat}
                aria-describedby={!webhookKey ? 'tool-2-why' : undefined}
              >
                {loadingWebhookRepeat ? <><span className="spinner" /> Testing…</> : 'Call the webhook 5 times'}
              </button>
              {!webhookKey && (
                <div className="tool-key" id="tool-2-why">
                  Click button 1 first to generate a key
                </div>
              )}
            </section>

            {/* Button 3 */}
            <section className="tool" aria-labelledby="tool-3">
              <div className="tool-head">
                <h2 id="tool-3">3. Concurrency stress test</h2>
                <span className="meta">10 leads</span>
              </div>
              <p>
                Fires 10 lead creation requests <strong>simultaneously</strong> to
                test the allocation system under load. Verifies that concurrent leads are assigned
                correctly without index corruption or duplicate assignments.
              </p>
              <p>Check the Dashboard tab in real-time to see leads appearing.</p>
              <button
                type="button"
                className="btn"
                onClick={handleGenerateLeads}
                disabled={loadingGenerate}
                aria-busy={loadingGenerate}
              >
                {loadingGenerate ? <><span className="spinner" /> Generating…</> : 'Generate 10 leads'}
              </button>
            </section>
          </div>

          {/* Right: Log output */}
          <section className="sheet log-panel" aria-labelledby="log-title">
            <div className="sheet-head">
              <h2 id="log-title">Activity log</h2>
              <div className="page-tools">
                <span className="meta">
                  <span className="mono">{log.length}</span> entries
                </span>
                {log.length > 0 && (
                  <button type="button" className="btn btn-sm" onClick={() => setLog([])}>
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="log" tabIndex={0} role="log" aria-labelledby="log-title">
              {log.length === 0 ? (
                <div className="log-empty">
                  No activity yet.
                  <br />
                  Click a button to start.
                </div>
              ) : (
                log.map((entry) => (
                  <div key={entry.id} className={`log-entry is-${entry.type}`}>
                    <span className="log-level">{logLevels[entry.type]}</span>
                    <div>
                      <div className="log-message">{entry.message}</div>
                      {entry.detail && <div className="log-detail">{entry.detail}</div>}
                      <div className="log-time">{entry.time}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
    </>
  )
}

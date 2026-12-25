'use client'
// src/components/AuthForms.tsx
// Sign in, ask for a reset link, and choose a new password: three small forms
// with the same frame.
import Link from 'next/link'
import { useState } from 'react'
import { api } from '@/lib/client'

type Props = { mode: 'login'; next?: string } | { mode: 'forgot' } | { mode: 'reset'; token: string }

const COPY = {
  login: { title: 'Sign in', sub: 'For providers and the operator. Customers do not need an account.', button: 'Sign in', busy: 'Signing in…' },
  forgot: { title: 'Reset your password', sub: 'Enter the email you sign in with and we will send a link that lasts one hour.', button: 'Email me a link', busy: 'Sending…' },
  reset: { title: 'Choose a new password', sub: 'At least 10 characters. Signing in elsewhere will need the new one.', button: 'Save password', busy: 'Saving…' },
}

export function AuthForm(props: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const copy = COPY[props.mode]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (props.mode === 'login') {
        const data = await api<{ home: string }>('/api/auth/login', { body: { email, password } })
        window.location.href = props.next || data.home
        return
      }
      if (props.mode === 'forgot') {
        const data = await api<{ message: string }>('/api/auth/forgot', { body: { email } })
        setDone(data.message)
      } else {
        await api('/api/auth/reset', { body: { token: props.token, password } })
        setDone('Your password is changed. You can sign in with it now.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{copy.title}</h1>
          <p className="page-subtitle">{copy.sub}</p>
        </div>
      </div>
      <section className="sheet form-sheet" aria-label={copy.title}>
        <div className="sheet-body">
          {done ? (
            <div className="form">
              <p role="status">{done}</p>
              <div className="actions">
                <Link href="/login" className="btn btn-primary">Go to sign in</Link>
              </div>
            </div>
          ) : (
            <form className="form" onSubmit={submit} noValidate>
              {props.mode !== 'reset' && (
                <div className="field">
                  <label htmlFor="email">Email</label>
                  <input id="email" name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} aria-required aria-describedby="auth-help" />
                </div>
              )}
              {props.mode !== 'forgot' && (
                <div className="field">
                  <label htmlFor="password">{props.mode === 'reset' ? 'New password' : 'Password'}</label>
                  <input id="password" name="password" type="password" autoComplete={props.mode === 'reset' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} aria-required aria-describedby="auth-help" />
                </div>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
                {busy ? <><span className="spinner" />{copy.busy}</> : copy.button}
              </button>
              <p className={`field-help${error ? ' is-error' : ''}`} id="auth-help" role="status">
                {error ?? ''}
              </p>
              {props.mode === 'login' && (
                <>
                  <p className="note"><Link href="/forgot-password">Forgot your password?</Link></p>
                  <p className="note">New here? <Link href="/apply">Apply to become a provider</Link>.</p>
                </>
              )}
            </form>
          )}
        </div>
      </section>
    </>
  )
}

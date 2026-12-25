'use client'
// src/components/Nav.tsx
// The top bar. Its links depend on who is signed in: a visitor sees the
// customer pages, a provider its leads and account, an admin the operator pages.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'

export type NavUser = { email: string; role: 'admin' | 'provider'; providerName: string | null } | null

const LINKS = {
  visitor: [
    ['/request-service', 'Request a service'],
    ['/track', 'Track a request'],
    ['/providers', 'Providers'],
  ],
  provider: [
    ['/dashboard', 'Leads'],
    ['/account', 'Account'],
  ],
  admin: [
    ['/admin', 'Overview'],
    ['/dashboard', 'Leads'],
    ['/admin/providers', 'Providers'],
    ['/admin/disputes', 'Disputes'],
    ['/admin/billing', 'Billing'],
    ['/test-tools', 'Tools'],
  ],
} as const

export default function Nav({ user }: { user: NavUser }) {
  const pathname = usePathname()
  const [leaving, setLeaving] = useState(false)
  const links = LINKS[user ? user.role : 'visitor']

  async function signOut() {
    setLeaving(true)
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    window.location.href = '/'
  }

  return (
    <nav className="nav" aria-label="Main">
      <div className="nav-inner">
        <Link href="/" className="nav-logo">
          Prowider
        </Link>
        <ul className="nav-links">
          {links.map(([href, label]) => {
            const active = pathname === href
            return (
              <li key={href}>
                <Link href={href} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
                  {label}
                </Link>
              </li>
            )
          })}
          <li className="nav-end">
            {user ? (
              <button type="button" className="nav-button" onClick={signOut} disabled={leaving} title={user.email}>
                Sign out
              </button>
            ) : (
              <Link href="/login" className={pathname === '/login' ? 'active' : ''} aria-current={pathname === '/login' ? 'page' : undefined}>
                Provider sign in
              </Link>
            )}
          </li>
        </ul>
      </div>
    </nav>
  )
}

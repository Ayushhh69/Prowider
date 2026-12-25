// src/components/Shell.tsx
// The frame every page shares: the top bar for whoever is signed in, the main
// region, and the footer with the legal pages.
import Link from 'next/link'
import Nav from './Nav'
import { currentUser, type SessionUser } from '@/lib/auth'

export default async function Shell({ children, user, narrow }: { children: React.ReactNode; user?: SessionUser | null; narrow?: boolean }) {
  const who = user === undefined ? await currentUser() : user
  return (
    <>
      <Nav user={who ? { email: who.email, role: who.role, providerName: who.providerName } : null} />
      <main className={`page${narrow ? ' page-narrow' : ''}`} id="main">
        {children}
      </main>
      <footer className="foot">
        <div className="foot-inner">
          <span>Prowider</span>
          <ul>
            <li><Link href="/terms">Terms</Link></li>
            <li><Link href="/privacy">Privacy</Link></li>
            {!who && <li><Link href="/apply">Become a provider</Link></li>}
          </ul>
        </div>
      </footer>
    </>
  )
}

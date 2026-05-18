'use client'
// src/components/Nav.tsx
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export default function Nav() {
  const pathname = usePathname()

  return (
    <nav className="nav">
      <div className="nav-inner">
        <Link href="/" className="nav-logo">
          PROWIDER <span>Lead Distribution</span>
        </Link>
        <ul className="nav-links">
          <li>
            <Link href="/request-service" className={pathname === '/request-service' ? 'active' : ''}>
              Submit Lead
            </Link>
          </li>
          <li>
            <Link href="/dashboard" className={pathname === '/dashboard' ? 'active' : ''}>
              Dashboard
            </Link>
          </li>
          <li>
            <Link href="/test-tools" className={pathname === '/test-tools' ? 'active' : ''}>
              Test Tools
            </Link>
          </li>
        </ul>
      </div>
    </nav>
  )
}

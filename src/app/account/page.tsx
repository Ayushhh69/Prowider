// src/app/account/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import AccountView from './View'

export const metadata: Metadata = { title: 'Account' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const user = await requirePageUser('provider', '/account')
  return (
    <Shell user={user}>
      <AccountView />
    </Shell>
  )
}

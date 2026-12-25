// src/app/admin/billing/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import BillingView from './View'

export const metadata: Metadata = { title: 'Billing' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const user = await requirePageUser('admin', '/admin/billing')
  return (
    <Shell user={user}>
      <BillingView />
    </Shell>
  )
}

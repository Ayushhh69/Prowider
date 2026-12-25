// src/app/admin/disputes/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import DisputesView from './View'

export const metadata: Metadata = { title: 'Disputes' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const user = await requirePageUser('admin', '/admin/disputes')
  return (
    <Shell user={user}>
      <DisputesView />
    </Shell>
  )
}

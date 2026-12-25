// src/app/admin/providers/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import ProvidersAdminView from './View'

export const metadata: Metadata = { title: 'Providers' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const user = await requirePageUser('admin', '/admin/providers')
  return (
    <Shell user={user}>
      <ProvidersAdminView />
    </Shell>
  )
}

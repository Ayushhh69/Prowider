// src/app/admin/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import OverviewView from './View'

export const metadata: Metadata = { title: 'Overview' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const user = await requirePageUser('admin', '/admin')
  return (
    <Shell user={user}>
      <OverviewView />
    </Shell>
  )
}

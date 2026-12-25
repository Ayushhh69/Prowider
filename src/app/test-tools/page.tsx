// src/app/test-tools/page.tsx
// Admin only. The tools themselves also need ENABLE_TEST_TOOLS=1 on the server.
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import TestToolsView from './View'

export const metadata: Metadata = { title: 'Test tools' }
export const dynamic = 'force-dynamic'

export default async function TestToolsPage() {
  const user = await requirePageUser('admin', '/test-tools')
  return (
    <Shell user={user}>
      <TestToolsView />
    </Shell>
  )
}

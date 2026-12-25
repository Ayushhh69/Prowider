// src/app/dashboard/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { requirePageUser } from '@/lib/auth'
import { prisma } from '@/lib/db'
import DashboardView from './View'

export const metadata: Metadata = { title: 'Leads' }
export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const user = await requirePageUser(undefined, '/dashboard')
  const services = await prisma.service.findMany({ orderBy: { id: 'asc' } })
  return (
    <Shell user={user}>
      <DashboardView role={user.role} services={services} />
    </Shell>
  )
}

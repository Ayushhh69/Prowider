// src/app/apply/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { prisma } from '@/lib/db'
import ApplyView from './View'

export const metadata: Metadata = { title: 'Become a provider' }
export const dynamic = 'force-dynamic'

export default async function ApplyPage() {
  const services = await prisma.service.findMany({ orderBy: { id: 'asc' } })
  return (
    <Shell narrow>
      <ApplyView services={services} />
    </Shell>
  )
}

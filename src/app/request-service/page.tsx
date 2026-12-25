// src/app/request-service/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { prisma } from '@/lib/db'
import { otpMode } from '@/lib/config'
import RequestForm from './View'

export const metadata: Metadata = { title: 'Request a service' }
export const dynamic = 'force-dynamic'

export default async function RequestServicePage() {
  const services = await prisma.service.findMany({ orderBy: { id: 'asc' } })
  return (
    <Shell>
      <RequestForm services={services} otpMode={otpMode()} />
    </Shell>
  )
}

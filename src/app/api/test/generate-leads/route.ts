// src/app/api/test/generate-leads/route.ts
// Generates 10 leads simultaneously to stress-test concurrency handling.
// Each lead gets a unique phone number and rotates across services.
// Only exists when ENABLE_TEST_TOOLS=1 (otherwise it answers 404), and only for an admin.

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { createLeadWithAllocation } from '@/lib/allocate'
import { broadcast } from '@/lib/sse'
import { testToolsDisabledResponse, testToolsEnabled } from '@/lib/testTools'
import { currentUser } from '@/lib/auth'
import { log } from '@/lib/log'

export async function POST() {
  if (!testToolsEnabled()) return testToolsDisabledResponse()
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Sign in to continue' }, { status: 401 })
  if (user.role !== 'admin') return NextResponse.json({ error: 'Admins only' }, { status: 403 })

  try {
    const timestamp = Date.now()
    const services = [1, 2, 3]
    const cities = ['Mumbai', 'Delhi', 'Bangalore', 'Pune', 'Chennai', 'Hyderabad', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Surat']

    // Build 10 lead payloads with unique phone numbers
    const leadPayloads = Array.from({ length: 10 }, (_, i) => ({
      name: `Test Customer ${i + 1}`,
      phone: `TEST${timestamp}${String(i).padStart(3, '0')}`,
      city: cities[i],
      serviceId: services[i % services.length],
      description: `Auto-generated test lead #${i + 1} for concurrency testing`,
    }))

    // Fire all 10 lead creations concurrently — this is the concurrency test
    const results = await Promise.allSettled(
      leadPayloads.map(async (payload) => {
        // Lead and assignments in one transaction: a failure leaves nothing behind
        const { lead, assigned } = await createLeadWithAllocation(payload)

        const assignments = await prisma.leadAssignment.findMany({
          where: { leadId: lead.id },
          include: { provider: true },
        })

        const result = {
          lead: {
            id: lead.id,
            name: lead.name,
            service: lead.service.name,
          },
          assignedProviders: assignments.map((a) => ({
            id: a.provider.id,
            name: a.provider.name,
          })),
        }

        broadcast('lead_assigned', { leadId: lead.id, providerIds: assigned }, assigned)
        return result
      })
    )

    const succeeded = results.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<unknown>).value)
    const failed = results
      .filter((r) => r.status === 'rejected')
      .map((r) => (r as PromiseRejectedResult).reason?.message || 'Unknown error')

    return NextResponse.json({
      total: 10,
      succeeded: succeeded.length,
      failed: failed.length,
      failureReasons: failed,
      leads: succeeded,
    })
  } catch (err) {
    log.error('route_error', { route: 'test/generate-leads', err })
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

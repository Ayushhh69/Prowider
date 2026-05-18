// src/app/api/test/generate-leads/route.ts
// Generates 10 leads simultaneously to stress-test concurrency handling.
// Each lead gets a unique phone number and rotates across services.

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { allocateLead } from '@/lib/allocate'
import { broadcast } from '@/lib/sse'

export async function POST() {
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
        const lead = await prisma.lead.create({
          data: payload,
          include: { service: true },
        })
        const assignedProviderIds = await allocateLead(lead.id, lead.serviceId)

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

        broadcast('lead_assigned', result)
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
    console.error('POST /api/test/generate-leads error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

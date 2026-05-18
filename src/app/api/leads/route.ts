// src/app/api/leads/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { allocateLead } from '@/lib/allocate'
import { broadcast } from '@/lib/sse'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { name, phone, city, serviceId, description } = body

    // ── Basic validation ──────────────────────────────────────────────────
    if (!name || !phone || !city || !serviceId || !description) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 })
    }

    const parsedServiceId = parseInt(serviceId, 10)
    if (![1, 2, 3].includes(parsedServiceId)) {
      return NextResponse.json({ error: 'Invalid service' }, { status: 400 })
    }

    // ── Create lead (DB-level unique constraint catches duplicates) ────────
    let lead
    try {
      lead = await prisma.lead.create({
        data: {
          name: name.trim(),
          phone: phone.trim(),
          city: city.trim(),
          serviceId: parsedServiceId,
          description: description.trim(),
        },
        include: { service: true },
      })
    } catch (err: unknown) {
      // Prisma unique constraint violation code
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: string }).code === 'P2002'
      ) {
        return NextResponse.json(
          { error: 'This phone number has already submitted a lead for this service.' },
          { status: 409 }
        )
      }
      throw err
    }

    // ── Run allocation (transactional, concurrency-safe) ──────────────────
    const assignedProviderIds = await allocateLead(lead.id, parsedServiceId)

    // ── Fetch full assignment details for the response ────────────────────
    const assignments = await prisma.leadAssignment.findMany({
      where: { leadId: lead.id },
      include: { provider: true },
    })

    const result = {
      lead: {
        id: lead.id,
        name: lead.name,
        phone: lead.phone,
        city: lead.city,
        service: lead.service.name,
        description: lead.description,
        createdAt: lead.createdAt,
      },
      assignedProviders: assignments.map((a) => ({
        id: a.provider.id,
        name: a.provider.name,
      })),
    }

    // ── Broadcast to all open dashboard SSE streams ───────────────────────
    broadcast('lead_assigned', result)

    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    console.error('POST /api/leads error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET() {
  try {
    const leads = await prisma.lead.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        service: true,
        assignments: { include: { provider: true } },
      },
    })

    return NextResponse.json(leads)
  } catch (err) {
    console.error('GET /api/leads error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

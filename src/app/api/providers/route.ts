// src/app/api/providers/route.ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'

export async function GET() {
  try {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1)

    const providers = await prisma.provider.findMany({
      orderBy: { id: 'asc' },
      include: {
        leadAssignments: {
          include: {
            lead: {
              include: { service: true },
            },
          },
          orderBy: { assignedAt: 'desc' },
        },
      },
    })

    const result = providers.map((provider) => {
      // Count only this month's assignments for quota tracking
      const thisMonthAssignments = provider.leadAssignments.filter(
        (a) => a.lead.createdAt >= monthStart && a.lead.createdAt < monthEnd
      )

      return {
        id: provider.id,
        name: provider.name,
        monthlyQuota: provider.monthlyQuota,
        totalLeadsReceived: provider.leadAssignments.length,
        thisMonthCount: thisMonthAssignments.length,
        remainingQuota: Math.max(0, provider.monthlyQuota - thisMonthAssignments.length),
        leads: provider.leadAssignments.map((a) => ({
          id: a.lead.id,
          customerName: a.lead.name,
          phone: a.lead.phone,
          city: a.lead.city,
          service: a.lead.service.name,
          description: a.lead.description,
          assignedAt: a.assignedAt,
        })),
      }
    })

    return NextResponse.json(result)
  } catch (err) {
    console.error('GET /api/providers error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

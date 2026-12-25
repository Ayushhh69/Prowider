// src/app/api/providers/route.ts
// The dashboard's data: providers with their quota and their leads.
// An admin gets every provider. A provider account gets exactly one: its own.
import { prisma } from '@/lib/db'
import { lastQuotaReset } from '@/lib/allocate'
import { json, requireUser, route } from '@/lib/http'
import { leadReference } from '@/lib/leads'
import { quotaSnapshot } from '@/lib/quota'

export const dynamic = 'force-dynamic'

export const GET = route('providers', async () => {
  const user = await requireUser()
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const lastReset = await lastQuotaReset()

  const providers = await prisma.provider.findMany({
    where: user.role === 'admin' ? {} : { id: user.providerId ?? -1 },
    orderBy: { id: 'asc' },
    include: {
      plan: { select: { id: true, name: true } },
      leadAssignments: {
        include: { lead: { include: { service: true } }, dispute: true, review: true },
        orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
      },
    },
  })

  const result = await Promise.all(
    providers.map(async (provider) => {
      const { leadAssignments, plan, ...row } = provider
      return {
        id: row.id,
        name: row.name,
        status: row.status,
        paused: row.paused,
        plan: plan?.name ?? null,
        ...(await quotaSnapshot(provider, lastReset, now)),
        totalLeadsReceived: leadAssignments.length,
        thisMonthCount: leadAssignments.filter((a) => a.assignedAt >= monthStart).length,
        leads: leadAssignments.map((a) => ({
          id: a.lead.id,
          assignmentId: a.id,
          reference: leadReference(a.lead.id),
          status: a.status,
          statusUpdatedAt: a.statusUpdatedAt,
          serviceId: a.lead.serviceId,
          customerName: a.lead.name,
          // The provider needs the number to call the customer; only signed-in owners and admins reach this
          phone: a.lead.phone,
          phoneVerified: a.lead.phoneVerified,
          city: a.lead.city,
          pincode: a.lead.pincode,
          service: a.lead.service.name,
          description: a.lead.description,
          urgency: a.lead.urgency,
          budget: a.lead.budget,
          flags: a.lead.flags,
          assignedAt: a.assignedAt,
          creditSpent: a.creditSpent,
          note: a.note,
          followUpAt: a.followUpAt,
          dispute: a.dispute ? { status: a.dispute.status, reason: a.dispute.reason, adminNote: a.dispute.adminNote } : null,
          review: a.review && !a.review.hidden ? { rating: a.review.rating, comment: a.review.comment } : null,
        })),
      }
    })
  )

  return json(result)
})

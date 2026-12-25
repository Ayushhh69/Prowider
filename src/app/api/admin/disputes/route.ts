// GET /api/admin/disputes -> bad-lead reports, open ones first. Admin only.
import { prisma } from '@/lib/db'
import { json, requireAdmin, route } from '@/lib/http'
import { leadReference } from '@/lib/leads'

export const dynamic = 'force-dynamic'

export const GET = route('admin/disputes', async () => {
  await requireAdmin()
  const disputes = await prisma.dispute.findMany({
    orderBy: [{ status: 'asc' }, { id: 'desc' }],
    take: 300,
    include: { provider: { select: { id: true, name: true } }, assignment: { include: { lead: { include: { service: true } } } } },
  })
  const order = { open: 0, accepted: 1, rejected: 2 } as Record<string, number>
  return json(
    disputes
      .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || b.id - a.id)
      .map((d) => ({
        id: d.id,
        status: d.status,
        reason: d.reason,
        note: d.note,
        adminNote: d.adminNote,
        createdAt: d.createdAt,
        resolvedAt: d.resolvedAt,
        provider: d.provider,
        lead: {
          reference: leadReference(d.assignment.lead.id),
          name: d.assignment.lead.name,
          phone: d.assignment.lead.phone,
          phoneVerified: d.assignment.lead.phoneVerified,
          city: d.assignment.lead.city,
          service: d.assignment.lead.service.name,
          description: d.assignment.lead.description,
          flags: d.assignment.lead.flags,
          assignedAt: d.assignment.assignedAt,
          status: d.assignment.status,
        },
      }))
  )
})

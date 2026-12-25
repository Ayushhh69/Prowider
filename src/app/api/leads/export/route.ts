// src/app/api/leads/export/route.ts
// CSV download of lead assignments, one row per provider per lead.
// Signed-in users only. A provider gets its own leads whatever the query says;
// an admin gets everything and may filter by provider.
// Optional filters, matching the dashboard's: provider, status, service, q.
import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { requireUser, route } from '@/lib/http'
import { BUDGET_LABELS, isLeadStatus, leadReference, parseLeadReference, STATUS_LABELS, toCsv, URGENCY_LABELS, type LeadStatus } from '@/lib/leads'

export const dynamic = 'force-dynamic'

function positiveInt(value: string | null): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null
  const n = parseInt(value, 10)
  return n > 0 ? n : null
}

export const GET = route('leads/export', async (req: NextRequest) => {
  const user = await requireUser()
  const search = req.nextUrl.searchParams
  const providerId = user.role === 'admin' ? positiveInt(search.get('provider')) : user.providerId
  const serviceId = positiveInt(search.get('service'))
  const status = search.get('status')
  const q = (search.get('q') ?? '').trim().slice(0, 100)

  const where: Prisma.LeadAssignmentWhereInput = {}
  if (providerId) where.providerId = providerId
  if (isLeadStatus(status)) where.status = status

  const leadWhere: Prisma.LeadWhereInput = {}
  if (serviceId) leadWhere.serviceId = serviceId
  if (q) {
    const or: Prisma.LeadWhereInput[] = [
      { name: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      { description: { contains: q, mode: 'insensitive' } },
    ]
    const refId = parseLeadReference(q)
    if (refId !== null) or.push({ id: refId })
    leadWhere.OR = or
  }
  if (Object.keys(leadWhere).length) where.lead = leadWhere

  const assignments = await prisma.leadAssignment.findMany({
    where,
    orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
    include: { provider: true, lead: { include: { service: true } } },
  })

  const rows: (string | number)[][] = [
    ['Reference', 'Customer', 'Phone', 'Phone verified', 'City', 'Pincode', 'Service', 'Timing', 'Budget', 'Description', 'Provider', 'Status', 'Assigned at', 'Status changed at', 'My note'],
    ...assignments.map((a) => [
      leadReference(a.lead.id),
      a.lead.name,
      a.lead.phone,
      a.lead.phoneVerified ? 'yes' : 'no',
      a.lead.city,
      a.lead.pincode ?? '',
      a.lead.service.name,
      URGENCY_LABELS[a.lead.urgency] ?? '',
      BUDGET_LABELS[a.lead.budget] ?? '',
      a.lead.description,
      a.provider.name,
      isLeadStatus(a.status) ? STATUS_LABELS[a.status as LeadStatus] : a.status,
      a.assignedAt.toISOString(),
      a.statusUpdatedAt ? a.statusUpdatedAt.toISOString() : '',
      // A private note belongs to the provider that wrote it
      user.role === 'provider' ? a.note : '',
    ]),
  ]

  const stamp = new Date().toISOString().slice(0, 10)
  // The byte-order mark makes Excel read the file as UTF-8
  return new Response('\uFEFF' + toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="prowider-leads-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
})

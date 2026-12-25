// src/app/api/leads/lookup/route.ts
// A customer checks an enquiry with its reference and the phone number it was
// submitted with. POST, so the phone number stays out of URLs and access logs.
// The same 404 answers a wrong reference and a wrong phone number, and the
// endpoint is rate limited per address and per reference, so neither can be
// guessed by trying.
import { prisma } from '@/lib/db'
import { body, clientIp, HttpError, json, limit, route } from '@/lib/http'
import { isLeadStatus, leadReference, normalizePhone, parseLeadReference } from '@/lib/leads'
import { LIMITS } from '@/lib/rateLimit'

const NOT_FOUND = 'No enquiry matches that reference and phone number.'

export const POST = route('leads/lookup', async (req) => {
  const data = await body(req)
  const reference = typeof data.reference === 'string' ? data.reference : ''
  const phone = typeof data.phone === 'string' ? data.phone : ''
  if (!reference.trim() || !phone.trim()) throw new HttpError(400, 'Enter the reference and the phone number.')

  const leadId = parseLeadReference(reference)
  if (leadId === null) throw new HttpError(400, 'A reference looks like PW-000042.')

  await limit('lookup-ip', clientIp(req), LIMITS.lookupPerIp)
  await limit('lookup-ref', String(leadId), LIMITS.lookupPerReference)

  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    include: { service: true, assignments: { include: { provider: true, review: true }, orderBy: { providerId: 'asc' } } },
  })
  if (!lead || normalizePhone(lead.phone) !== normalizePhone(phone)) throw new HttpError(404, NOT_FOUND)

  return json({
    reference: leadReference(lead.id),
    service: lead.service.name,
    city: lead.city,
    createdAt: lead.createdAt,
    providers: lead.assignments.map((a) => ({
      id: a.provider.id,
      name: a.provider.name,
      status: isLeadStatus(a.status) ? a.status : 'new',
      statusUpdatedAt: a.statusUpdatedAt,
      // A review opens once the provider marks the job agreed, one per job
      canReview: a.status === 'won' && !a.review,
      reviewed: !!a.review,
    })),
  })
})

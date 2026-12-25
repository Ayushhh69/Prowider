// POST /api/reviews { reference, phone, providerId, rating, comment? }
// A customer reviews a provider. Tied to the enquiry: the reference and the
// phone number it was sent from must match, the provider must have been
// assigned to it and must have marked the job Won, and each job takes one
// review. A stranger has none of those, so a review cannot be faked.
import { prisma } from '@/lib/db'
import { body, clientIp, HttpError, json, limit, route, str } from '@/lib/http'
import { normalizePhone, parseLeadReference } from '@/lib/leads'
import { LIMITS } from '@/lib/rateLimit'

export const POST = route('reviews', async (req) => {
  const data = await body(req)
  const leadId = typeof data.reference === 'string' ? parseLeadReference(data.reference) : null
  const phone = typeof data.phone === 'string' ? normalizePhone(data.phone) : ''
  const providerId = Number(data.providerId)
  const rating = Number(data.rating)
  const comment = str(data.comment, 1000)
  if (leadId === null || !phone || !Number.isInteger(providerId)) throw new HttpError(400, 'Enter the reference and the phone number of your enquiry.')
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Choose a rating from 1 to 5.')

  await limit('review-ip', clientIp(req), LIMITS.reviewPerIp)
  await limit('lookup-ref', String(leadId), LIMITS.lookupPerReference)

  const lead = await prisma.lead.findUnique({ where: { id: leadId }, include: { assignments: { where: { providerId }, include: { review: true } } } })
  if (!lead || normalizePhone(lead.phone) !== phone) throw new HttpError(404, 'No enquiry matches that reference and phone number.')
  const assignment = lead.assignments[0]
  if (!assignment) throw new HttpError(404, 'That provider was not assigned to this enquiry.')
  if (assignment.status !== 'won') throw new HttpError(403, 'You can review a provider once they have marked the job as agreed.')
  if (assignment.review) throw new HttpError(409, 'You have already reviewed this provider for this job.')

  try {
    const review = await prisma.review.create({ data: { assignmentId: assignment.id, leadId, providerId, rating, comment } })
    return json({ id: review.id, rating: review.rating }, 201)
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') throw new HttpError(409, 'You have already reviewed this provider for this job.')
    throw err
  }
})

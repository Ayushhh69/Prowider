// src/lib/leadService.ts
// Taking in one enquiry: the cross-lead spam checks, the atomic create and
// allocate, the record kept when nobody can take it, and the live update.
// Delivery to providers is returned as a function, so the route can run it
// after the customer has its answer.

import { prisma } from './db'
import { AllocationError, createLeadWithAllocation, DuplicateLeadError, type CreatedLead, type NewLead } from './allocate'
import { textFingerprint } from './screening'
import { broadcast } from './sse'
import { notifyLeadAssigned } from './notify'
import { log } from './log'

export type SubmitResult =
  | { ok: true; lead: CreatedLead; providers: { id: number; name: string }[]; notify: () => Promise<void> }
  | { ok: false; status: number; error: string }

export async function submitLead(data: NewLead): Promise<SubmitResult> {
  const flags = [...(data.flags ?? [])]

  // The same wording from a different number in the last day: let it through, marked
  if (data.description.length >= 20) {
    const recent = await prisma.lead.findMany({
      where: { createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) }, phone: { not: data.phone } },
      select: { description: true },
      orderBy: { id: 'desc' },
      take: 200,
    })
    const print = textFingerprint(data.description)
    if (recent.some((r) => textFingerprint(r.description) === print)) flags.push('repeated_text')
  }
  if (!data.phoneVerified) flags.push('phone_unverified')

  try {
    const { lead, assigned } = await createLeadWithAllocation({ ...data, flags })
    const providers = await prisma.provider.findMany({ where: { id: { in: assigned } }, select: { id: true, name: true }, orderBy: { id: 'asc' } })
    broadcast('lead_assigned', { leadId: lead.id, providerIds: assigned }, assigned)
    return { ok: true, lead, providers, notify: () => notifyLeadAssigned(lead.id) }
  } catch (err) {
    if (err instanceof DuplicateLeadError || (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002')) {
      const days = err instanceof DuplicateLeadError ? err.days : 0
      return {
        ok: false,
        status: 409,
        error: days
          ? `This phone number already asked for this service in the last ${days} days. Check that enquiry with its reference.`
          : 'This phone number has already submitted a lead for this service.',
      }
    }
    if (err instanceof AllocationError) {
      // Nobody can take it right now. Keep the request for the operator.
      try {
        await prisma.unplacedLead.create({
          data: { name: data.name, phone: data.phone, city: data.city, pincode: data.pincode ?? null, serviceId: data.serviceId, description: data.description, reason: err.message.slice(0, 300) },
        })
        broadcast('lead_unplaced', { serviceId: data.serviceId }, [])
      } catch (recordErr) {
        log.error('unplaced_record_failed', { err: recordErr })
      }
      return {
        ok: false,
        status: 503,
        error: 'No provider can take this request right now. We have kept your details and our team will follow up. You do not need to send it again.',
      }
    }
    throw err
  }
}

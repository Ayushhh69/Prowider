// src/app/api/leads/route.ts
// POST: a customer sends an enquiry. Public, so it is rate limited, screened
//       for spam and (unless switched off) needs a verified phone number.
// GET:  every lead with its assignments. Admin only.
import { after } from 'next/server'
import { prisma } from '@/lib/db'
import { otpMode } from '@/lib/config'
import { body, clientIp, HttpError, json, limit, requireAdmin, route } from '@/lib/http'
import { BUDGET_LABELS, isValidPincode, leadReference, normalizePhone, optionKey, URGENCY_LABELS, validateLead } from '@/lib/leads'
import { submitLead } from '@/lib/leadService'
import { phoneIsVerified } from '@/lib/otp'
import { LIMITS } from '@/lib/rateLimit'
import { screenLead } from '@/lib/screening'

export const POST = route('leads', async (req) => {
  const data = await body(req)
  const { name, phone, city, description } = data

  // ── Field validation (same rules the form applies) ──────────────────────
  if ([name, phone, city, description].some((v) => typeof v !== 'string') || !data.serviceId) {
    throw new HttpError(400, 'All fields are required')
  }
  const serviceId = parseInt(String(data.serviceId), 10)
  const fieldErrors = validateLead({ name, phone, city, serviceId: String(serviceId), description })
  const pincode = typeof data.pincode === 'string' && data.pincode.trim() ? data.pincode.trim() : null
  if (pincode && !isValidPincode(pincode)) throw new HttpError(400, 'A pincode is 3 to 10 letters or digits.', { fields: { pincode: 'A pincode is 3 to 10 letters or digits.' } })
  const firstError = Object.values(fieldErrors)[0]
  if (firstError) throw new HttpError(400, firstError, { fields: fieldErrors })

  const normalPhone = normalizePhone(phone as string)

  // ── Rate limits ─────────────────────────────────────────────────────────
  await limit('lead-ip', clientIp(req), LIMITS.leadPerIp, 'Too many requests from this connection. Please try again in an hour.')

  // ── Spam screening ──────────────────────────────────────────────────────
  const screen = screenLead({ name: name as string, description: description as string, city: city as string, honeypot: data.website })
  if (screen.reject) throw new HttpError(422, screen.reject)

  // ── Phone verification ──────────────────────────────────────────────────
  const mode = otpMode()
  let phoneVerified = false
  if (mode === 'unavailable') {
    throw new HttpError(503, 'Phone verification is not available right now, so requests cannot be accepted. Please try again later.')
  }
  if (mode !== 'off') {
    if (!phoneIsVerified(normalPhone, data.phoneToken)) {
      throw new HttpError(403, 'Verify your phone number with the code we send you, then submit.', { needsVerification: true })
    }
    phoneVerified = true
  }

  await limit('lead-phone', normalPhone, LIMITS.leadPerPhoneDay, 'This phone number has sent several requests today. Please try again tomorrow.')

  // ── Create the lead and assign it, in one transaction ───────────────────
  const result = await submitLead({
    name: (name as string).trim(),
    phone: normalPhone,
    city: (city as string).trim(),
    pincode,
    serviceId,
    description: (description as string).trim(),
    phoneVerified,
    flags: screen.flags,
    urgency: optionKey(data.urgency, URGENCY_LABELS),
    budget: optionKey(data.budget, BUDGET_LABELS),
  })
  if (!result.ok) throw new HttpError(result.status, result.error)

  // Tell the providers after the customer has its answer; a delivery problem never fails the lead
  after(result.notify)

  const { lead } = result
  return json(
    {
      lead: {
        id: lead.id,
        reference: leadReference(lead.id),
        name: lead.name,
        phone: lead.phone,
        city: lead.city,
        service: lead.service.name,
        description: lead.description,
        createdAt: lead.createdAt,
      },
      assignedProviders: result.providers,
    },
    201
  )
})

export const GET = route('leads', async () => {
  await requireAdmin()
  const leads = await prisma.lead.findMany({
    orderBy: { createdAt: 'desc' },
    take: 1000,
    include: { service: true, assignments: { include: { provider: { select: { id: true, name: true } } } } },
  })
  return json(leads.map((lead) => ({ ...lead, reference: leadReference(lead.id) })))
})

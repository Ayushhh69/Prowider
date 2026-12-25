// /api/account: a provider's own profile, matching settings and billing position.
// GET   -> the provider row, its plan, what is on offer and its payments
// PATCH -> { about?, city?, contactEmail?, contactPhone?, areas?, paused? }
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { lastQuotaReset } from '@/lib/allocate'
import { isEmail, normalizeEmail } from '@/lib/auth'
import { billingConfigured } from '@/lib/billing'
import { body, HttpError, json, requireProvider, route, str } from '@/lib/http'
import { isValidPhone, normalizePhone } from '@/lib/leads'
import { cleanAreas } from '@/lib/providerInput'
import { quotaSnapshot } from '@/lib/quota'

export const dynamic = 'force-dynamic'

export const GET = route('account', async () => {
  const user = await requireProvider()
  const provider = await prisma.provider.findUniqueOrThrow({
    where: { id: user.providerId },
    include: { plan: true, services: { include: { service: true }, orderBy: { serviceId: 'asc' } }, payments: { orderBy: { id: 'desc' }, take: 20, include: { plan: { select: { name: true } } } } },
  })
  const plans = await prisma.plan.findMany({ where: { active: true }, orderBy: [{ kind: 'asc' }, { priceMinor: 'asc' }] })
  return json({
    email: user.email,
    provider: {
      id: provider.id,
      name: provider.name,
      status: provider.status,
      about: provider.about,
      city: provider.city,
      contactEmail: provider.contactEmail,
      contactPhone: provider.contactPhone,
      areas: provider.areas,
      paused: provider.paused,
      services: provider.services.map((s) => s.service.name),
      plan: provider.plan ? { id: provider.plan.id, name: provider.plan.name } : null,
    },
    quota: await quotaSnapshot(provider, await lastQuotaReset()),
    billingConfigured: billingConfigured(),
    plans: plans.map((p) => ({ id: p.id, name: p.name, kind: p.kind, leads: p.leads, priceMinor: p.priceMinor, currency: p.currency, isExample: p.isExample })),
    payments: provider.payments.map((p) => ({ id: p.id, kind: p.kind, plan: p.plan?.name ?? null, leads: p.leads, amountMinor: p.amountMinor, currency: p.currency, status: p.status, source: p.source, createdAt: p.createdAt, paidAt: p.paidAt })),
  })
})

export const PATCH = route('account', async (req) => {
  const user = await requireProvider()
  const data = await body(req)
  const update: Prisma.ProviderUpdateInput = {}

  if (data.about !== undefined) update.about = str(data.about, 600)
  if (data.city !== undefined) update.city = str(data.city, 80)
  if (data.contactEmail !== undefined) {
    const email = normalizeEmail(data.contactEmail)
    if (email && !isEmail(email)) throw new HttpError(400, 'That email address does not look right.')
    update.contactEmail = email || null
  }
  if (data.contactPhone !== undefined) {
    const phone = typeof data.contactPhone === 'string' ? data.contactPhone.trim() : ''
    if (phone && !isValidPhone(phone)) throw new HttpError(400, 'Use 7 to 15 digits for the phone. A leading + is allowed.')
    update.contactPhone = phone ? normalizePhone(phone) : null
  }
  if (data.areas !== undefined) update.areas = cleanAreas(data.areas)
  if (data.paused !== undefined) {
    if (typeof data.paused !== 'boolean') throw new HttpError(400, 'paused must be true or false.')
    update.paused = data.paused
  }
  if (Object.keys(update).length === 0) throw new HttpError(400, 'Nothing to change.')

  const provider = await prisma.provider.update({ where: { id: user.providerId }, data: update })
  return json({ about: provider.about, city: provider.city, contactEmail: provider.contactEmail, contactPhone: provider.contactPhone, areas: provider.areas, paused: provider.paused })
})

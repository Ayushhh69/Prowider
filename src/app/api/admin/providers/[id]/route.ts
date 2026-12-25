// PATCH /api/admin/providers/[id]. Admin only.
// { name?, city?, about?, areas?, paused?, status?, monthlyQuota?, planId?, addCredits?, contactEmail?, contactPhone?, services? }
// planId: a monthly plan's id puts the provider on it by hand (no payment); null takes it off.
// services: [{ serviceId, mandatory }] replaces the provider's services.
import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { isEmail, normalizeEmail } from '@/lib/auth'
import { assignPlanByHand, BillingError } from '@/lib/billing'
import { baseQuota } from '@/lib/config'
import { body, HttpError, idParam, json, requireAdmin, route, str } from '@/lib/http'
import { isValidPhone, normalizePhone } from '@/lib/leads'
import { cleanAreas } from '@/lib/providerInput'

export const PATCH = route('admin/providers/[id]', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin()
  const id = idParam((await params).id, 'provider id')
  const data = await body(req)
  if (!(await prisma.provider.findUnique({ where: { id } }))) throw new HttpError(404, 'Provider not found')

  const update: Prisma.ProviderUpdateInput = {}
  if (data.name !== undefined) {
    const name = str(data.name, 100)
    if (name.length < 2) throw new HttpError(400, 'Give the provider a name.')
    update.name = name
  }
  if (data.city !== undefined) update.city = str(data.city, 80)
  if (data.about !== undefined) update.about = str(data.about, 600)
  if (data.areas !== undefined) update.areas = cleanAreas(data.areas)
  if (data.paused !== undefined) update.paused = data.paused === true
  if (data.status !== undefined) {
    if (!['active', 'pending', 'rejected'].includes(data.status as string)) throw new HttpError(400, 'status must be active, pending or rejected.')
    update.status = data.status as string
  }
  if (data.contactEmail !== undefined) {
    const email = normalizeEmail(data.contactEmail)
    if (email && !isEmail(email)) throw new HttpError(400, 'That email address does not look right.')
    update.contactEmail = email || null
  }
  if (data.contactPhone !== undefined) {
    const phone = typeof data.contactPhone === 'string' ? data.contactPhone.trim() : ''
    if (phone && !isValidPhone(phone)) throw new HttpError(400, 'Use 7 to 15 digits for the phone.')
    update.contactPhone = phone ? normalizePhone(phone) : null
  }
  if (data.addCredits !== undefined) {
    const n = Number(data.addCredits)
    if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 1000) throw new HttpError(400, 'addCredits is a whole number between -1000 and 1000.')
    const current = await prisma.provider.findUniqueOrThrow({ where: { id }, select: { credits: true } })
    if (current.credits + n < 0) throw new HttpError(400, 'A provider cannot have fewer than 0 credits.')
    update.credits = { increment: n }
  }

  // The plan first: it sets the quota. An explicit monthlyQuota then overrides it.
  if (data.planId !== undefined) {
    const planId = data.planId === null ? null : Number(data.planId)
    if (planId !== null && (!Number.isInteger(planId) || planId <= 0)) throw new HttpError(400, 'planId is a plan id or null.')
    try {
      await assignPlanByHand(id, planId, baseQuota())
    } catch (err) {
      if (err instanceof BillingError) throw new HttpError(err.status, err.message)
      throw err
    }
  }
  if (data.monthlyQuota !== undefined) {
    const quota = Number(data.monthlyQuota)
    if (!Number.isInteger(quota) || quota < 0 || quota > 100000) throw new HttpError(400, 'monthlyQuota is a whole number from 0 up.')
    update.monthlyQuota = quota
  }

  if (data.services !== undefined) {
    if (!Array.isArray(data.services) || data.services.length > 20) throw new HttpError(400, 'services is a list.')
    const wanted = (data.services as { serviceId?: unknown; mandatory?: unknown }[]).map((s) => ({ serviceId: Number(s?.serviceId), mandatory: s?.mandatory === true }))
    if (wanted.some((s) => !Number.isInteger(s.serviceId))) throw new HttpError(400, 'Choose from the listed services.')
    const known = await prisma.service.count({ where: { id: { in: wanted.map((s) => s.serviceId) } } })
    if (known !== new Set(wanted.map((s) => s.serviceId)).size) throw new HttpError(400, 'Choose from the listed services.')
    await prisma.$transaction(async (tx) => {
      const existing = await tx.providerService.findMany({ where: { providerId: id } })
      await tx.providerService.deleteMany({ where: { providerId: id, serviceId: { notIn: wanted.map((s) => s.serviceId) } } })
      for (const s of wanted) {
        const row = existing.find((e) => e.serviceId === s.serviceId)
        if (row && row.mandatory === s.mandatory) continue // unchanged: keeps its place in the rotation
        const last = await tx.providerService.aggregate({ where: { serviceId: s.serviceId, mandatory: s.mandatory }, _max: { position: true } })
        const position = (last._max.position ?? -1) + 1
        if (row) await tx.providerService.update({ where: { id: row.id }, data: { mandatory: s.mandatory, position } })
        else await tx.providerService.create({ data: { providerId: id, serviceId: s.serviceId, mandatory: s.mandatory, position } })
      }
    })
  }

  const provider = Object.keys(update).length ? await prisma.provider.update({ where: { id }, data: update }) : await prisma.provider.findUniqueOrThrow({ where: { id } })
  return json({ id: provider.id, name: provider.name, status: provider.status, paused: provider.paused, monthlyQuota: provider.monthlyQuota, planId: provider.planId, credits: provider.credits, areas: provider.areas })
})

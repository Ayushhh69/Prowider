// /api/admin/providers. Admin only.
// GET  -> every provider with its plan, services, login and quota position
// POST -> { name, city?, serviceIds, email?, password? } creates a provider (and its login)
import { prisma } from '@/lib/db'
import { lastQuotaReset } from '@/lib/allocate'
import { isEmail, normalizeEmail } from '@/lib/auth'
import { billingConfigured } from '@/lib/billing'
import { baseQuota } from '@/lib/config'
import { body, HttpError, json, requireAdmin, route, str } from '@/lib/http'
import { cleanServiceIds } from '@/lib/providerInput'
import { quotaSnapshot } from '@/lib/quota'
import { hashPassword, passwordProblem } from '@/lib/token'

export const dynamic = 'force-dynamic'

export const GET = route('admin/providers', async () => {
  await requireAdmin()
  const [providers, plans, services, lastReset] = await Promise.all([
    prisma.provider.findMany({
      orderBy: { id: 'asc' },
      include: { plan: true, services: true, users: { select: { id: true, email: true, lastLoginAt: true } }, _count: { select: { leadAssignments: true } } },
    }),
    prisma.plan.findMany({ orderBy: [{ kind: 'asc' }, { priceMinor: 'asc' }] }),
    prisma.service.findMany({ orderBy: { id: 'asc' } }),
    lastQuotaReset(),
  ])
  return json({
    billingConfigured: billingConfigured(),
    baseQuota: baseQuota(),
    services,
    plans,
    providers: await Promise.all(
      providers.map(async (p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        paused: p.paused,
        city: p.city,
        about: p.about,
        areas: p.areas,
        contactEmail: p.contactEmail,
        contactPhone: p.contactPhone,
        planId: p.planId,
        plan: p.plan?.name ?? null,
        services: p.services.map((s) => ({ serviceId: s.serviceId, mandatory: s.mandatory })),
        logins: p.users,
        totalLeads: p._count.leadAssignments,
        ...(await quotaSnapshot(p, lastReset)),
      }))
    ),
  })
})

export const POST = route('admin/providers', async (req) => {
  await requireAdmin()
  const data = await body(req)
  const name = str(data.name, 100)
  if (name.length < 2) throw new HttpError(400, 'Give the provider a name.')
  const serviceIds = cleanServiceIds(data.serviceIds)
  const email = normalizeEmail(data.email)
  if (email) {
    if (!isEmail(email)) throw new HttpError(400, 'That email address does not look right.')
    const problem = passwordProblem(data.password)
    if (problem) throw new HttpError(400, problem)
    if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, 'That email already has an account.')
  }
  const known = await prisma.service.count({ where: { id: { in: serviceIds } } })
  if (known !== serviceIds.length) throw new HttpError(400, 'Choose from the listed services.')
  const passwordHash = email ? await hashPassword(data.password as string) : null

  const provider = await prisma.$transaction(async (tx) => {
    const created = await tx.provider.create({ data: { name, city: str(data.city, 80), monthlyQuota: baseQuota(), contactEmail: email || null } })
    for (const serviceId of serviceIds) {
      // New providers join the end of the service's round-robin pool
      const last = await tx.providerService.aggregate({ where: { serviceId, mandatory: false }, _max: { position: true } })
      await tx.providerService.create({ data: { providerId: created.id, serviceId, mandatory: false, position: (last._max.position ?? -1) + 1 } })
    }
    if (email && passwordHash) await tx.user.create({ data: { email, passwordHash, role: 'provider', providerId: created.id } })
    return created
  })
  return json({ id: provider.id, name: provider.name }, 201)
})

// /api/admin/plans. Admin only.
// GET  -> every plan and top-up pack, and the payments recorded so far
// POST -> { name, kind: 'monthly' | 'topup', leads, priceMinor, currency? } adds one
import { prisma } from '@/lib/db'
import { billingConfigured } from '@/lib/billing'
import { body, HttpError, json, requireAdmin, route } from '@/lib/http'
import { planFields } from '@/lib/planInput'

export const dynamic = 'force-dynamic'

export const GET = route('admin/plans', async () => {
  await requireAdmin()
  const [plans, payments] = await Promise.all([
    prisma.plan.findMany({ orderBy: [{ kind: 'asc' }, { priceMinor: 'asc' }], include: { _count: { select: { providers: true } } } }),
    prisma.payment.findMany({ orderBy: { id: 'desc' }, take: 100, include: { provider: { select: { name: true } }, plan: { select: { name: true } } } }),
  ])
  return json({
    billingConfigured: billingConfigured(),
    plans: plans.map(({ _count, ...p }) => ({ ...p, providers: _count.providers })),
    payments: payments.map((p) => ({ id: p.id, provider: p.provider.name, plan: p.plan?.name ?? null, kind: p.kind, leads: p.leads, amountMinor: p.amountMinor, currency: p.currency, status: p.status, source: p.source, note: p.note, createdAt: p.createdAt, paidAt: p.paidAt })),
  })
})

export const POST = route('admin/plans', async (req) => {
  await requireAdmin()
  const data = await body(req)
  if (data.kind !== 'monthly' && data.kind !== 'topup') throw new HttpError(400, "kind must be 'monthly' or 'topup'.")
  const fields = planFields(data, false)
  const plan = await prisma.plan.create({
    data: { code: `${data.kind}-${Date.now().toString(36)}`, name: fields.name!, kind: data.kind, leads: fields.leads!, priceMinor: fields.priceMinor!, currency: fields.currency ?? 'INR', active: fields.active ?? true },
  })
  return json(plan, 201)
})

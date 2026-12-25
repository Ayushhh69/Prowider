// POST /api/admin/payments { providerId, planId, amountMinor?, note? }. Admin only.
// Records a payment taken outside the app (cash, bank transfer) and applies
// it exactly as an online payment would be: a plan payment starts a paid
// cycle, a top-up adds credits. It counts towards revenue.
import { prisma } from '@/lib/db'
import { applyPayment } from '@/lib/billing'
import { body, HttpError, json, requireAdmin, route, str } from '@/lib/http'

export const POST = route('admin/payments', async (req) => {
  await requireAdmin()
  const data = await body(req)
  const providerId = Number(data.providerId)
  const planId = Number(data.planId)
  if (!Number.isInteger(providerId) || !Number.isInteger(planId)) throw new HttpError(400, 'Choose a provider and a plan.')
  const [provider, plan] = await Promise.all([prisma.provider.findUnique({ where: { id: providerId } }), prisma.plan.findUnique({ where: { id: planId } })])
  if (!provider || !plan) throw new HttpError(404, 'Provider or plan not found')
  const amountMinor = data.amountMinor === undefined || data.amountMinor === '' ? plan.priceMinor : Number(data.amountMinor)
  if (!Number.isInteger(amountMinor) || amountMinor < 0) throw new HttpError(400, 'The amount is a whole number of the smallest currency unit.')

  const payment = await prisma.payment.create({
    data: { providerId, planId, kind: plan.kind === 'topup' ? 'topup' : 'plan', leads: plan.leads, amountMinor, currency: plan.currency, source: 'manual', note: str(data.note, 300) },
  })
  await applyPayment(payment.id)
  return json({ id: payment.id, status: 'paid' }, 201)
})

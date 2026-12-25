// PATCH /api/admin/plans/[id] { name?, leads?, priceMinor?, currency?, active? }. Admin only.
// Editing a seeded example plan clears its "example" mark: the price is now the owner's.
// Providers already on the plan keep their current quota until their next cycle or payment.
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { body, HttpError, idParam, json, requireAdmin, route } from '@/lib/http'
import { planFields } from '@/lib/planInput'

export const PATCH = route('admin/plans/[id]', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin()
  const id = idParam((await params).id, 'plan id')
  const fields = planFields(await body(req), true)
  if (Object.keys(fields).length === 0) throw new HttpError(400, 'Nothing to change.')
  if (!(await prisma.plan.findUnique({ where: { id } }))) throw new HttpError(404, 'Plan not found')
  const priceTouched = fields.priceMinor !== undefined
  return json(await prisma.plan.update({ where: { id }, data: { ...fields, ...(priceTouched ? { isExample: false } : {}) } }))
})

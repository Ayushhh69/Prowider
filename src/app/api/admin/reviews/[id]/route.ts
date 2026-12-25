// PATCH /api/admin/reviews/[id] { hidden } -> takes a review off (or back onto) the public profile. Admin only.
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { body, HttpError, idParam, json, requireAdmin, route } from '@/lib/http'

export const PATCH = route('admin/reviews/[id]', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin()
  const id = idParam((await params).id)
  const { hidden } = await body(req)
  if (typeof hidden !== 'boolean') throw new HttpError(400, 'hidden must be true or false.')
  const done = await prisma.review.updateMany({ where: { id }, data: { hidden } })
  if (done.count === 0) throw new HttpError(404, 'Review not found')
  return json({ id, hidden })
})

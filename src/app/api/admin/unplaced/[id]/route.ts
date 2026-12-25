// PATCH /api/admin/unplaced/[id] -> marks an unplaced request as dealt with. Admin only.
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { HttpError, idParam, json, requireAdmin, route } from '@/lib/http'

export const PATCH = route('admin/unplaced/[id]', async (_req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin()
  const id = idParam((await params).id)
  const done = await prisma.unplacedLead.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: new Date() } })
  if (done.count === 0) throw new HttpError(404, 'Not found, or already resolved')
  return json({ id, resolved: true })
})

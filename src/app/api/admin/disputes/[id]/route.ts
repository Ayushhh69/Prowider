// PATCH /api/admin/disputes/[id] { decision: 'accept' | 'reject', adminNote? }. Admin only.
// Accepting returns one lead credit to the provider. The decision and the
// credit are one transaction, and an already-decided dispute cannot be decided
// again, so a double click cannot credit twice.
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { body, HttpError, idParam, json, requireAdmin, route, str } from '@/lib/http'
import { broadcast } from '@/lib/sse'

export const PATCH = route('admin/disputes/[id]', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdmin()
  const id = idParam((await params).id, 'dispute id')
  const data = await body(req)
  if (data.decision !== 'accept' && data.decision !== 'reject') throw new HttpError(400, "decision must be 'accept' or 'reject'.")
  const status = data.decision === 'accept' ? 'accepted' : 'rejected'

  const dispute = await prisma.$transaction(async (tx) => {
    const moved = await tx.dispute.updateMany({
      where: { id, status: 'open' },
      data: { status, adminNote: str(data.adminNote, 1000), resolvedById: admin.id, resolvedAt: new Date() },
    })
    if (moved.count === 0) {
      const existing = await tx.dispute.findUnique({ where: { id } })
      throw new HttpError(existing ? 409 : 404, existing ? 'This report has already been decided.' : 'Report not found')
    }
    const row = await tx.dispute.findUniqueOrThrow({ where: { id } })
    if (status === 'accepted') await tx.provider.update({ where: { id: row.providerId }, data: { credits: { increment: 1 } } })
    return row
  })

  broadcast('dispute', { id: dispute.id, status: dispute.status }, [dispute.providerId])
  return json({ id: dispute.id, status: dispute.status, credited: status === 'accepted' ? 1 : 0 })
})

// src/app/api/assignments/[id]/route.ts
// A provider works one of its assigned leads.
// PATCH { status?, note?, followUpAt? }
// Only the provider the lead was assigned to, or an admin. Anyone else gets
// the same 404 as for an id that does not exist.
import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { body, HttpError, idParam, json, requireUser, route } from '@/lib/http'
import { isLeadStatus, LEAD_STATUSES } from '@/lib/leads'
import { broadcast } from '@/lib/sse'

export const PATCH = route('assignments/[id]', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  const assignmentId = idParam((await params).id, 'assignment id')
  const data = await body(req)

  const existing = await prisma.leadAssignment.findUnique({ where: { id: assignmentId } })
  if (!existing || (user.role !== 'admin' && existing.providerId !== user.providerId)) {
    throw new HttpError(404, 'Assignment not found')
  }

  const update: Prisma.LeadAssignmentUpdateInput = {}
  if (data.status !== undefined) {
    if (!isLeadStatus(data.status)) throw new HttpError(400, `status must be one of: ${LEAD_STATUSES.join(', ')}`)
    const now = new Date()
    update.status = data.status
    update.statusUpdatedAt = now
    // The first move off "new" is the provider's response time
    if (data.status !== 'new' && !existing.firstResponseAt) update.firstResponseAt = now
  }
  if (data.note !== undefined) {
    if (typeof data.note !== 'string' || data.note.length > 2000) throw new HttpError(400, 'Keep the note under 2000 characters.')
    update.note = data.note.trim()
  }
  if (data.followUpAt !== undefined) {
    if (data.followUpAt === null || data.followUpAt === '') update.followUpAt = null
    else {
      const when = new Date(String(data.followUpAt))
      if (Number.isNaN(when.getTime())) throw new HttpError(400, 'followUpAt must be a date.')
      update.followUpAt = when
    }
  }
  if (Object.keys(update).length === 0) throw new HttpError(400, 'Nothing to change.')

  const assignment = await prisma.leadAssignment.update({ where: { id: assignmentId }, data: update })
  const result = {
    id: assignment.id,
    leadId: assignment.leadId,
    providerId: assignment.providerId,
    status: assignment.status,
    statusUpdatedAt: assignment.statusUpdatedAt,
    note: assignment.note,
    followUpAt: assignment.followUpAt,
  }

  // Other open dashboards of this provider, and admins, pick the change up over SSE
  if (data.status !== undefined) broadcast('lead_status', { id: assignment.id, leadId: assignment.leadId, status: assignment.status }, [assignment.providerId])
  return json(result)
})

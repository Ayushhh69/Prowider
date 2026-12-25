// POST /api/assignments/[id]/dispute { reason, note? }
// A provider reports a bad lead. One dispute per assignment, raised by the
// provider it was assigned to, within the dispute window. An admin decides.
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { body, HttpError, idParam, json, requireProvider, route, str } from '@/lib/http'
import { DISPUTE_REASONS, DISPUTE_WINDOW_DAYS } from '@/lib/leads'
import { broadcast } from '@/lib/sse'

export const POST = route('assignments/[id]/dispute', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireProvider()
  const assignmentId = idParam((await params).id, 'assignment id')
  const data = await body(req)
  const reason = typeof data.reason === 'string' && Object.hasOwn(DISPUTE_REASONS, data.reason) ? data.reason : null
  if (!reason) throw new HttpError(400, 'Choose a reason.')
  const note = str(data.note, 1000)
  if (reason === 'other' && note.length < 10) throw new HttpError(400, 'Say what was wrong in a sentence.')

  const assignment = await prisma.leadAssignment.findUnique({ where: { id: assignmentId }, include: { dispute: true } })
  if (!assignment || assignment.providerId !== user.providerId) throw new HttpError(404, 'Assignment not found')
  if (assignment.dispute) throw new HttpError(409, 'This lead has already been reported.')
  if (assignment.status === 'won') throw new HttpError(409, 'A lead marked Won cannot be reported as bad.')
  if (Date.now() - assignment.assignedAt.getTime() > DISPUTE_WINDOW_DAYS * 24 * 3600 * 1000) {
    throw new HttpError(409, `A lead can be reported within ${DISPUTE_WINDOW_DAYS} days of receiving it.`)
  }

  try {
    const dispute = await prisma.dispute.create({ data: { assignmentId, providerId: user.providerId, reason, note } })
    broadcast('dispute', { id: dispute.id }, [])
    return json({ id: dispute.id, status: dispute.status, reason: dispute.reason }, 201)
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') throw new HttpError(409, 'This lead has already been reported.')
    throw err
  }
})

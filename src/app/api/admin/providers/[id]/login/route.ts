// POST /api/admin/providers/[id]/login { email, password }. Admin only.
// Creates the provider's login, or replaces its email and password (which
// signs the old sessions out). The admin hands the password over; the
// provider changes it under Account.
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { isEmail, normalizeEmail } from '@/lib/auth'
import { body, HttpError, idParam, json, requireAdmin, route } from '@/lib/http'
import { hashPassword, passwordProblem } from '@/lib/token'

export const POST = route('admin/providers/[id]/login', async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdmin()
  const providerId = idParam((await params).id, 'provider id')
  const data = await body(req)
  const email = normalizeEmail(data.email)
  if (!isEmail(email)) throw new HttpError(400, 'That email address does not look right.')
  const problem = passwordProblem(data.password)
  if (problem) throw new HttpError(400, problem)
  if (!(await prisma.provider.findUnique({ where: { id: providerId } }))) throw new HttpError(404, 'Provider not found')

  const taken = await prisma.user.findUnique({ where: { email } })
  if (taken && taken.providerId !== providerId) throw new HttpError(409, 'That email belongs to another account.')

  const passwordHash = await hashPassword(data.password as string)
  const existing = taken ?? (await prisma.user.findFirst({ where: { providerId, role: 'provider' }, orderBy: { id: 'asc' } }))
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { email, passwordHash, sessionVersion: { increment: 1 } } })
    : await prisma.user.create({ data: { email, passwordHash, role: 'provider', providerId } })
  return json({ id: user.id, email: user.email }, existing ? 200 : 201)
})

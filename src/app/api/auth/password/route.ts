// POST /api/auth/password { current, next } -> changes the signed-in user's password
// and signs every other device out (the session version goes up).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { sessionCookie } from '@/lib/auth'
import { body, HttpError, limit, requireUser, route } from '@/lib/http'
import { LIMITS } from '@/lib/rateLimit'
import { hashPassword, passwordProblem, verifyPassword } from '@/lib/token'

export const POST = route('auth/password', async (req) => {
  const user = await requireUser()
  const data = await body(req)
  await limit('password', String(user.id), LIMITS.loginPerEmail)
  const problem = passwordProblem(data.next)
  if (problem) throw new HttpError(400, problem)

  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } })
  if (typeof data.current !== 'string' || !(await verifyPassword(data.current, row.passwordHash))) {
    throw new HttpError(400, 'The current password is not right.')
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(data.next as string), sessionVersion: { increment: 1 } },
  })
  const res = NextResponse.json({ ok: true })
  res.cookies.set(sessionCookie(updated.id, updated.sessionVersion))
  return res
})

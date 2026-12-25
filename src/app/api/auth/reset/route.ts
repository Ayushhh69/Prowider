// POST /api/auth/reset { token, password } -> sets a new password from an emailed link
import { prisma } from '@/lib/db'
import { body, clientIp, HttpError, json, limit, route } from '@/lib/http'
import { readResetToken, resetTokenMatches } from '@/lib/passwordReset'
import { LIMITS } from '@/lib/rateLimit'
import { hashPassword, passwordProblem } from '@/lib/token'

const EXPIRED = 'This reset link has expired or was already used. Ask for a new one.'

export const POST = route('auth/reset', async (req) => {
  const data = await body(req)
  await limit('reset-ip', clientIp(req), LIMITS.resetPerIp)
  const payload = readResetToken(data.token)
  if (!payload) throw new HttpError(400, EXPIRED)
  const problem = passwordProblem(data.password)
  if (problem) throw new HttpError(400, problem)

  const user = await prisma.user.findUnique({ where: { id: payload.uid } })
  if (!user || !resetTokenMatches(payload, user.passwordHash)) throw new HttpError(400, EXPIRED)

  // Conditional on the old hash: two uses of one link cannot both succeed
  const changed = await prisma.user.updateMany({
    where: { id: user.id, passwordHash: user.passwordHash },
    data: { passwordHash: await hashPassword(data.password as string), sessionVersion: { increment: 1 } },
  })
  if (changed.count === 0) throw new HttpError(400, EXPIRED)
  return json({ ok: true })
})

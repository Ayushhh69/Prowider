// POST /api/auth/forgot { email } -> emails a reset link when the account exists.
// The answer is the same either way, so the form cannot be used to find accounts.
import { after } from 'next/server'
import { prisma } from '@/lib/db'
import { isEmail, normalizeEmail } from '@/lib/auth'
import { appUrl, sessionSecret } from '@/lib/config'
import { body, clientIp, HttpError, json, limit, route } from '@/lib/http'
import { channels, deliver } from '@/lib/notify'
import { resetToken } from '@/lib/passwordReset'
import { LIMITS } from '@/lib/rateLimit'

export const POST = route('auth/forgot', async (req) => {
  const email = normalizeEmail((await body(req)).email)
  if (!isEmail(email)) throw new HttpError(400, 'Enter the email address you sign in with.')
  if (!sessionSecret() || !channels.email.configured()) {
    throw new HttpError(503, 'Email is not set up on this server, so a reset link cannot be sent. Ask the operator to set a new password for you.')
  }
  await limit('reset-ip', clientIp(req), LIMITS.resetPerIp)
  await limit('reset-email', email, LIMITS.resetPerEmail)

  const user = await prisma.user.findUnique({ where: { email } })
  if (user) {
    const link = `${appUrl()}/reset-password?token=${encodeURIComponent(resetToken(user))}`
    after(() =>
      deliver(
        'email',
        { to: user.email, subject: 'Reset your Prowider password', text: `Open this link within one hour to choose a new password:\n\n${link}\n\nIf you did not ask for it, ignore this email. Your password has not changed.` },
        { kind: 'password_reset', providerId: user.providerId }
      )
    )
  }
  return json({ ok: true, message: 'If that address has an account, a reset link is on its way.' })
})

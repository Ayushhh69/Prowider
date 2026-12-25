// POST /api/auth/login { email, password } -> sets the session cookie
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { normalizeEmail, sessionCookie } from '@/lib/auth'
import { sessionSecret } from '@/lib/config'
import { body, clientIp, HttpError, limit, route } from '@/lib/http'
import { LIMITS } from '@/lib/rateLimit'
import { hashPassword, verifyPassword } from '@/lib/token'

// Checked when the email is unknown, so both cases take the same time
let decoy: Promise<string> | null = null

export const POST = route('auth/login', async (req) => {
  if (!sessionSecret()) throw new HttpError(503, 'Sign-in is not configured on this server (SESSION_SECRET is missing).')
  const data = await body(req)
  const email = normalizeEmail(data.email)
  const password = typeof data.password === 'string' ? data.password : ''
  if (!email || !password) throw new HttpError(400, 'Enter your email and password.')

  await limit('login-ip', clientIp(req), LIMITS.loginPerIp, 'Too many sign-in attempts. Wait a few minutes and try again.')
  await limit('login-email', email, LIMITS.loginPerEmail, 'Too many sign-in attempts. Wait a few minutes and try again.')

  const user = await prisma.user.findUnique({ where: { email } })
  const ok = await verifyPassword(password, user?.passwordHash ?? (await (decoy ??= hashPassword('decoy-password-not-used'))))
  if (!user || !ok) throw new HttpError(401, 'That email and password do not match.')

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
  const res = NextResponse.json({ role: user.role, home: user.role === 'admin' ? '/admin' : '/dashboard' }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.set(sessionCookie(user.id, user.sessionVersion))
  return res
})

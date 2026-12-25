// src/lib/auth.ts
// Sessions and roles.
//
// A session is a signed, http-only cookie holding the user id and the user's
// session version. Every request looks the user up again, so a deleted user,
// a changed role or a changed password takes effect at once.
//
// Roles: 'admin' sees and changes everything. 'provider' is tied to one
// provider row and sees and changes only that provider's leads. Customers have
// no account.

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from './db'
import { isProduction, sessionSecret } from './config'
import { signToken, verifyToken } from './token'

export const SESSION_COOKIE = 'pw_session'
const SESSION_TTL = 60 * 60 * 24 * 7 // 7 days

export type SessionUser = { id: number; email: string; role: 'admin' | 'provider'; providerId: number | null; providerName: string | null }

export function sessionCookie(userId: number, sessionVersion: number) {
  return {
    name: SESSION_COOKIE,
    value: signToken('session', { uid: userId, sv: sessionVersion }, SESSION_TTL, sessionSecret()),
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProduction(),
    path: '/',
    maxAge: SESSION_TTL,
  }
}

export const clearedSessionCookie = { name: SESSION_COOKIE, value: '', httpOnly: true, sameSite: 'lax' as const, secure: isProduction(), path: '/', maxAge: 0 }

/** The signed-in user, or null. Never trusts anything in the cookie beyond the id and version it signs. */
export async function currentUser(): Promise<SessionUser | null> {
  const secret = sessionSecret()
  if (!secret) return null
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const payload = verifyToken<{ uid: number; sv: number }>('session', token, secret)
  if (!payload || !Number.isInteger(payload.uid)) return null

  const user = await prisma.user.findUnique({ where: { id: payload.uid }, include: { provider: { select: { name: true } } } })
  if (!user || user.sessionVersion !== payload.sv) return null
  if (user.role !== 'admin' && user.role !== 'provider') return null
  // A provider account must point at a provider
  if (user.role === 'provider' && user.providerId === null) return null
  return { id: user.id, email: user.email, role: user.role, providerId: user.role === 'provider' ? user.providerId : null, providerName: user.provider?.name ?? null }
}

/** For pages: sends a visitor to /login, and a signed-in user of the wrong role to their own home. */
export async function requirePageUser(role?: 'admin' | 'provider', next?: string): Promise<SessionUser> {
  const user = await currentUser()
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login')
  if (role && user.role !== role) redirect(user.role === 'admin' ? '/admin' : '/dashboard')
  return user
}

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function isEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

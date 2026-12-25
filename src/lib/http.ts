// src/lib/http.ts
// What every API route shares: one wrapper that catches and logs errors,
// refuses cross-site writes, and helpers for the role checks and rate limits.

import { NextRequest, NextResponse } from 'next/server'
import { currentUser, type SessionUser } from './auth'
import { trustProxy } from './config'
import { log } from './log'
import { hit, type Limit } from './rateLimit'

/** Thrown anywhere inside a route to answer with a status and a message. */
export class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}, public headers: Record<string, string> = {}) {
    super(message)
    this.name = 'HttpError'
  }
}

export function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response> | Response

/**
 * A write from a browser must come from this site. The session cookie is
 * SameSite=Lax already; this also refuses a cross-site POST outright.
 * Requests without an Origin header (curl, servers, webhooks) carry no
 * ambient browser cookie risk and pass.
 */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return true
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export function route<C = unknown>(name: string, handler: Handler<C>, options: { crossSite?: boolean } = {}): Handler<C> {
  return async (req, ctx) => {
    try {
      if (!options.crossSite && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !sameOrigin(req)) {
        return json({ error: 'Cross-site request refused' }, 403)
      }
      return await handler(req, ctx)
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message, ...err.extra }, err.status, err.headers)
      log.error('route_error', { route: name, method: req.method, err })
      return json({ error: 'Internal server error' }, 500)
    }
  }
}

/** 401 without a session. */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser()
  if (!user) throw new HttpError(401, 'Sign in to continue')
  return user
}

/** 401 without a session, 403 for a signed-in user who is not an admin. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser()
  if (user.role !== 'admin') throw new HttpError(403, 'Admins only')
  return user
}

/** 401 without a session, 403 for a user that is not a provider account. */
export async function requireProvider(): Promise<SessionUser & { providerId: number }> {
  const user = await requireUser()
  if (user.role !== 'provider' || user.providerId === null) throw new HttpError(403, 'Provider accounts only')
  return user as SessionUser & { providerId: number }
}

/** The caller's address, or null when it cannot be known honestly (see config.trustProxy). */
export function clientIp(req: NextRequest): string | null {
  if (!trustProxy()) return null
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded ? forwarded.slice(0, 64) : null
}

/** Counts this request and throws 429 with Retry-After once the limit is passed. A null key part skips the check. */
export async function limit(scope: string, subject: string | null, rule: Limit, message = 'Too many requests. Please wait and try again.') {
  if (subject === null) return
  const key = `${scope}:${subject}`
  const result = await hit(key, rule)
  if (!result.ok) throw new HttpError(429, message, { retryAfter: result.retryAfter }, { 'Retry-After': String(result.retryAfter) })
}

export async function body(req: NextRequest): Promise<Record<string, unknown>> {
  const data = await req.json().catch(() => null)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Send a JSON object')
  return data as Record<string, unknown>
}

export function idParam(value: string, what = 'id'): number {
  if (!/^\d{1,9}$/.test(value) || parseInt(value, 10) <= 0) throw new HttpError(400, `Invalid ${what}`)
  return parseInt(value, 10)
}

export function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

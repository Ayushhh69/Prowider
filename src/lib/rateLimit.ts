// src/lib/rateLimit.ts
// Request counting in the database, so the limit holds across server
// instances and restarts. One atomic upsert per check.

import { prisma } from './db'
import { retryAfterSeconds, windowStartFor } from './screening'

export type Limit = { limit: number; windowSeconds: number }
export type LimitResult = { ok: boolean; retryAfter: number }

/** Counts one request against `key`. `ok` is false once the window's limit is passed. */
export async function hit(key: string, { limit, windowSeconds }: Limit, now = new Date()): Promise<LimitResult> {
  const windowStart = windowStartFor(now, windowSeconds)
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count`
  // Old windows are dead weight: clear them now and then
  if (Math.random() < 0.02) {
    prisma.rateLimit.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 2 * 24 * 3600 * 1000) } } }).catch(() => {})
  }
  return { ok: rows[0].count <= limit, retryAfter: retryAfterSeconds(now, windowSeconds) }
}

// The limits on the public endpoints. Per address unless the key says otherwise.
export const LIMITS = {
  leadPerIp: { limit: 10, windowSeconds: 3600 },
  leadPerPhoneDay: { limit: 5, windowSeconds: 86400 },
  lookupPerIp: { limit: 20, windowSeconds: 600 },
  lookupPerReference: { limit: 8, windowSeconds: 600 },
  otpRequestPerIp: { limit: 10, windowSeconds: 3600 },
  otpRequestPerPhone: { limit: 3, windowSeconds: 900 },
  otpVerifyPerIp: { limit: 30, windowSeconds: 600 },
  loginPerIp: { limit: 20, windowSeconds: 600 },
  loginPerEmail: { limit: 8, windowSeconds: 600 },
  reviewPerIp: { limit: 10, windowSeconds: 3600 },
  resetPerIp: { limit: 6, windowSeconds: 3600 },
  resetPerEmail: { limit: 3, windowSeconds: 3600 },
  applyPerIp: { limit: 5, windowSeconds: 3600 },
} satisfies Record<string, Limit>

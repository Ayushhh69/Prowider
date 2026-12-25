// src/lib/quotaReset.ts
// The quota reset itself, shared by the webhook route and the admin tools,
// plus the shared-secret check for machine callers.

import { timingSafeEqual } from 'crypto'
import { prisma } from './db'
import { broadcast } from './sse'
import { baseQuota } from './config'

export const WEBHOOK_SECRET_HEADER = 'x-webhook-secret'

/** True when WEBHOOK_SECRET is set and `header` equals it. An unset secret matches nothing. */
export function webhookSecretMatches(header: string | null): boolean {
  const secret = process.env.WEBHOOK_SECRET
  if (!secret || !header) return false
  const expected = Buffer.from(secret)
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export type QuotaResetResult = { duplicate: boolean; processedAt: Date | null }

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'P2002'
}

/**
 * Resets every provider's quota, once per idempotency key.
 *
 * The stored key's `processed_at` IS the reset: allocation and the dashboard
 * count a provider's leads from the later of the month start and that moment.
 * In the same transaction every provider's limit goes back to what it is
 * entitled to: its plan's allowance, or the base quota without a plan.
 * A repeated key changes nothing and reports `duplicate: true`.
 */
export async function resetQuota(idempotencyKey: string): Promise<QuotaResetResult> {
  // ── Check if this key was already processed ─────────────────────────────
  const existing = await prisma.webhookEvent.findUnique({ where: { idempotencyKey } })
  if (existing && existing.kind !== 'quota_reset') throw new Error('That idempotency key belongs to another kind of event')
  if (existing) return { duplicate: true, processedAt: existing.processedAt }

  let event
  try {
    event = await prisma.$transaction(async (tx) => {
      // Record the key first: prevents reprocessing, and its timestamp opens a new quota window
      const created = await tx.webhookEvent.create({ data: { idempotencyKey, kind: 'quota_reset' } })
      // Restore every provider's limit: the plan's allowance, or the base quota
      await tx.provider.updateMany({ where: { planId: null }, data: { monthlyQuota: baseQuota() } })
      await tx.$executeRaw`UPDATE providers SET monthly_quota = plans.leads FROM plans WHERE providers.plan_id = plans.id`
      return created
    })
  } catch (err: unknown) {
    // Two calls with one key raced past the check above; the unique key let
    // only one through. This one is the duplicate.
    if (isUniqueViolation(err)) {
      const first = await prisma.webhookEvent.findUnique({ where: { idempotencyKey } })
      return { duplicate: true, processedAt: first?.processedAt ?? null }
    }
    throw err
  }

  // ── Broadcast quota reset to dashboards ─────────────────────────────────
  broadcast('quota_reset', { message: 'Provider quotas have been reset' })

  return { duplicate: false, processedAt: event.processedAt }
}

/** The JSON body both routes answer with. */
export function quotaResetBody(result: QuotaResetResult) {
  return result.duplicate
    ? {
        success: true,
        duplicate: true,
        message: 'Webhook already processed — no changes made',
        processedAt: result.processedAt,
      }
    : {
        success: true,
        duplicate: false,
        message: 'Quota reset successful for all providers',
      }
}

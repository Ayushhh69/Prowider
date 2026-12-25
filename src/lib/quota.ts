// src/lib/quota.ts
// A provider's quota position right now, for the dashboards. The same window
// and limit that allocation uses (lib/allocate.ts), so the screen never
// disagrees with who actually receives leads.

import type { Provider } from '@prisma/client'
import { prisma } from './db'
import { countQuotaUse } from './allocate'
import { cycleEnd, effectiveQuota, planLapsed, providerWindowStart } from './billing/cycle'
import { baseQuota } from './config'

export async function quotaSnapshot(provider: Provider, lastResetAt: Date | null, now = new Date()) {
  const since = providerWindowStart(now, provider.cycleAnchor, lastResetAt)
  const limit = effectiveQuota(provider, baseQuota(), now)
  const used = await countQuotaUse(prisma, provider.id, since)
  return {
    monthlyQuota: limit,
    quotaUsed: used,
    quotaSince: since,
    cycleEndsAt: cycleEnd(provider.cycleAnchor, now),
    remainingQuota: Math.max(0, limit - used),
    credits: provider.credits,
    planLapsed: planLapsed(provider, now),
    paidThrough: provider.paidThrough,
  }
}

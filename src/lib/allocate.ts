// src/lib/allocate.ts
//
// Runs the allocation rules (see allocation.ts) against the database.
//
// The lead row, the round-robin cursor and the three assignments are written
// in ONE transaction, so a failure of any kind leaves nothing behind: no lead
// without providers, and the same phone and service can be submitted again.
//
// Concurrency: the transaction first takes SELECT ... FOR UPDATE on every
// allocation_state row, in id order. Allocations therefore run one at a time:
// a second request waits for the first to commit, then reads the cursor and
// the quota counts the first one left. All rows are locked, not only the
// service's own, because services share providers (provider 1 serves services
// 1 and 3), and two services counting the same provider at once could push it
// past its limit.
//
// The isolation level is Read Committed on purpose. Under Serializable,
// PostgreSQL does not let the waiting transaction continue: it aborts it with
// a serialization failure (40001) as soon as the first one commits, because
// the locked row changed after its snapshot. Read Committed re-reads the row
// after the wait, which is the behaviour the lock is there to give.

import { Prisma } from '@prisma/client'
import { prisma } from './db'
import { AllocationError, createAndAllocate, servesArea, type AllocationStore } from './allocation'
import { effectiveQuota, providerWindowStart } from './billing/cycle'
import { baseQuota, duplicateWindowDays, minProvidersPerLead } from './config'

export { AllocationError }

/** The same phone asked for the same service inside the waiting period. Nothing is written. */
export class DuplicateLeadError extends Error {
  code = 'DUPLICATE_LEAD'
  constructor(public days: number) {
    super('Duplicate lead')
    this.name = 'DuplicateLeadError'
  }
}

export type NewLead = {
  name: string
  phone: string
  city: string
  pincode?: string | null
  serviceId: number
  description: string
  phoneVerified?: boolean
  flags?: string[]
  urgency?: string
  budget?: string
}

const leadInclude = { service: true } satisfies Prisma.LeadInclude
export type CreatedLead = Prisma.LeadGetPayload<{ include: typeof leadInclude }>

const MAX_ATTEMPTS = 5

/** A write conflict or deadlock: the transaction rolled back and is safe to repeat. A safety net; the lock order above should prevent both. */
function isRetryable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) return false
  const { code, meta } = err as { code: string; meta?: { code?: string } }
  if (code === 'P2034') return true
  // Raw queries report the PostgreSQL code: 40001 serialization failure, 40P01 deadlock
  return code === 'P2010' && (meta?.code === '40001' || meta?.code === '40P01')
}

type Tx = Prisma.TransactionClient

/** When the last global quota reset happened (the webhook), or null. */
export async function lastQuotaReset(db: Tx | typeof prisma = prisma): Promise<Date | null> {
  const last = await db.webhookEvent.findFirst({ where: { kind: 'quota_reset' }, orderBy: { processedAt: 'desc' } })
  return last ? last.processedAt : null
}

/** Leads that count against a provider's quota since `since`: those not paid for with a credit. */
export function countQuotaUse(db: Tx | typeof prisma, providerId: number, since: Date): Promise<number> {
  return db.leadAssignment.count({ where: { providerId, assignedAt: { gte: since }, creditSpent: false } })
}

function storeFor(tx: Tx): AllocationStore<NewLead, CreatedLead> {
  // The candidate providers, read once after the lock is held
  let loaded: Promise<Map<number, Prisma.ProviderGetPayload<object>>> | null = null
  const providers = (ids: number[]) =>
    (loaded ??= tx.provider.findMany({ where: { id: { in: ids } } }).then((rows) => new Map(rows.map((p) => [p.id, p]))))

  return {
    async lockState(serviceId) {
      const rows = await tx.$queryRawUnsafe<{ id: number; service_id: number; last_index: number }[]>(
        `SELECT id, service_id, last_index FROM allocation_state ORDER BY id FOR UPDATE`
      )
      const row = rows.find((r) => r.service_id === serviceId)
      return row ? { id: row.id, lastIndex: row.last_index } : null
    },

    async rules(serviceId) {
      const rows = await tx.providerService.findMany({ where: { serviceId }, orderBy: [{ position: 'asc' }, { providerId: 'asc' }] })
      if (rows.length === 0) return null // nothing configured: the built-in rules apply
      return {
        mandatory: rows.filter((r) => r.mandatory).map((r) => r.providerId),
        pool: rows.filter((r) => !r.mandatory).map((r) => r.providerId),
      }
    },

    async checkDuplicate(data, now) {
      const days = duplicateWindowDays()
      if (days <= 0) return
      const since = new Date(now.getTime() - days * 24 * 3600 * 1000)
      const earlier = await tx.lead.findFirst({ where: { phone: data.phone, serviceId: data.serviceId, createdAt: { gte: since } }, select: { id: true } })
      if (earlier) throw new DuplicateLeadError(days)
    },

    lastQuotaResetAt: () => lastQuotaReset(tx),

    async quotaLimits(providerIds) {
      const now = new Date()
      const base = baseQuota()
      return Object.fromEntries([...(await providers(providerIds)).values()].map((p) => [p.id, effectiveQuota(p, base, now)]))
    },

    // Kept for the store contract; `usage` below is what runs.
    async assignedSince(providerIds, since) {
      const counts = await tx.leadAssignment.groupBy({
        by: ['providerId'],
        where: { providerId: { in: providerIds }, assignedAt: { gte: since }, creditSpent: false },
        _count: { _all: true },
      })
      return Object.fromEntries(counts.map((c) => [c.providerId, c._count._all]))
    },

    async usage(providerIds, now, lastResetAt) {
      const used: Record<number, number> = {}
      for (const p of (await providers(providerIds)).values()) {
        used[p.id] = await countQuotaUse(tx, p.id, providerWindowStart(now, p.cycleAnchor, lastResetAt))
      }
      return used
    },

    async availability(providerIds, data) {
      const rows = [...(await providers(providerIds)).values()]
      return {
        unavailable: rows.filter((p) => p.paused || p.status !== 'active' || !servesArea(p.areas, data.city, data.pincode)).map((p) => p.id),
        credits: Object.fromEntries(rows.map((p) => [p.id, p.credits])),
        minAssignments: minProvidersPerLead(),
      }
    },

    createLead(data) {
      return tx.lead.create({ data, include: leadInclude })
    },

    async saveIndex(stateId, index) {
      await tx.$executeRawUnsafe(`UPDATE allocation_state SET last_index = $1 WHERE id = $2`, index, stateId)
    },

    async assign(leadId, providerIds, creditSpent = []) {
      // Stamped with the database clock at the moment of writing, not the
      // transaction's start: this transaction may have waited on the lock
      // while a quota reset happened, and the lead must count in the window
      // it was decided in.
      const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
      await tx.leadAssignment.createMany({
        data: providerIds.map((providerId) => ({ leadId, providerId, assignedAt: now, creditSpent: creditSpent.includes(providerId) })),
      })
      for (const providerId of creditSpent) {
        await tx.provider.updateMany({ where: { id: providerId, credits: { gt: 0 } }, data: { credits: { decrement: 1 } } })
      }
    },
  }
}

/**
 * Creates the lead and assigns it to its providers, atomically.
 *
 * Throws:
 *  - DuplicateLeadError when the phone asked for this service inside the waiting period
 *  - AllocationError when too few providers can take the lead
 * In both cases no row is left behind.
 */
export async function createLeadWithAllocation(data: NewLead): Promise<{ lead: CreatedLead; assigned: number[] }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction((tx) => createAndAllocate(storeFor(tx), data.serviceId, data), {
        // See the note at the top of this file
        isolationLevel: 'ReadCommitted',
        // Time to wait for the lock behind other allocations, then to run
        maxWait: 10000,
        timeout: 15000,
      })
    } catch (err) {
      if (!isRetryable(err) || attempt >= MAX_ATTEMPTS) throw err
      // Brief, jittered pause before running the whole transaction again
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 40))
    }
  }
}

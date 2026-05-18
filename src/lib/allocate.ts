// src/lib/allocate.ts
//
// ALLOCATION ALGORITHM
// ─────────────────────────────────────────────────────────────────
// Each lead must be assigned to exactly 3 providers.
//
// Mandatory rules (per service):
//   Service 1 → Provider 1 is mandatory
//   Service 2 → Provider 5 is mandatory
//   Service 3 → Provider 1 AND Provider 4 are mandatory
//
// Fair pool (remaining slots after mandatory):
//   Service 1 pool → [2, 3, 4]
//   Service 2 pool → [6, 7, 8]
//   Service 3 pool → [2, 3, 5, 6, 7, 8]
//
// Fair distribution:
//   - Round-robin over the pool using a persisted index in `allocation_state`
//   - Index advances only for providers actually assigned (not skipped due to quota)
//   - If a mandatory provider is at quota, we pull an extra from the pool
//   - Entire operation is wrapped in a serialized DB transaction (SELECT FOR UPDATE)
//     so concurrent requests cannot corrupt the round-robin state
// ─────────────────────────────────────────────────────────────────

import { prisma } from './db'

const TOTAL_ASSIGNMENTS = 3

// Mandatory provider IDs per service
const MANDATORY: Record<number, number[]> = {
  1: [1],
  2: [5],
  3: [1, 4],
}

// Fair pool provider IDs per service
const POOL: Record<number, number[]> = {
  1: [2, 3, 4],
  2: [6, 7, 8],
  3: [2, 3, 5, 6, 7, 8],
}

/**
 * Returns how many leads this provider has received in the current calendar month.
 * Must be called within the same transaction using the passed tx client.
 */
async function getMonthlyCount(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  providerId: number
): Promise<number> {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1)
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1)

  return tx.leadAssignment.count({
    where: {
      providerId,
      lead: {
        createdAt: { gte: start, lt: end },
      },
    },
  })
}

/**
 * Main allocation function.
 * Must be called AFTER the lead row has been inserted.
 * Returns the list of assigned provider IDs.
 *
 * Uses a serialized transaction with SELECT FOR UPDATE on the
 * allocation_state row to prevent race conditions under concurrency.
 */
export async function allocateLead(leadId: number, serviceId: number): Promise<number[]> {
  return prisma.$transaction(
    async (tx) => {
      // ── 1. Lock the allocation state row for this service ──────────────
      // This is the concurrency guard. Only one transaction at a time can
      // proceed past this point for a given service.
      const stateRows = await tx.$queryRawUnsafe<{ id: number; last_index: number }[]>(
        `SELECT id, last_index FROM allocation_state WHERE service_id = $1 FOR UPDATE`,
        serviceId
      )
      if (!stateRows.length) throw new Error(`No allocation state for service ${serviceId}`)

      const stateId = stateRows[0].id
      let lastIndex = stateRows[0].last_index

      const mandatory = MANDATORY[serviceId] ?? []
      const pool = POOL[serviceId] ?? []
      const assigned: number[] = []

      // ── 2. Assign mandatory providers (if under quota) ─────────────────
      for (const pid of mandatory) {
        const count = await getMonthlyCount(tx, pid)
        if (count < 10) {
          assigned.push(pid)
        }
        // If mandatory provider is at quota, we'll fill with an extra pool slot below
      }

      // ── 3. Fill remaining slots from pool via round-robin ───────────────
      const slotsNeeded = TOTAL_ASSIGNMENTS - assigned.length
      let attempts = 0
      let idx = lastIndex

      while (assigned.length < TOTAL_ASSIGNMENTS && attempts < pool.length * 2) {
        const pid = pool[idx % pool.length]
        idx++
        attempts++

        // Skip if already assigned (e.g. mandatory overlaps pool)
        if (assigned.includes(pid)) continue

        const count = await getMonthlyCount(tx, pid)
        if (count >= 10) continue // at quota, skip

        assigned.push(pid)
      }

      if (assigned.length < TOTAL_ASSIGNMENTS) {
        throw new Error(
          `Could not assign ${TOTAL_ASSIGNMENTS} providers for service ${serviceId} — not enough quota available`
        )
      }

      // Advance index by how many pool slots we consumed
      const newIndex = (lastIndex + slotsNeeded) % pool.length

      // ── 4. Persist updated round-robin index ────────────────────────────
      await tx.$executeRawUnsafe(
        `UPDATE allocation_state SET last_index = $1 WHERE id = $2`,
        newIndex,
        stateId
      )

      // ── 5. Insert lead assignments ──────────────────────────────────────
      await tx.leadAssignment.createMany({
        data: assigned.map((providerId) => ({ leadId, providerId })),
        skipDuplicates: true,
      })

      return assigned
    },
    {
      // Serializable isolation ensures no phantom reads under high concurrency
      isolationLevel: 'Serializable',
    }
  )
}

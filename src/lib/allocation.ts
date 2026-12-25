// src/lib/allocation.ts
//
// ALLOCATION RULES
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
// Quota:
//   A provider's `monthlyQuota` is its limit. What counts against it is the
//   number of leads assigned since the quota window opened: the start of the
//   calendar month, or the last quota-reset webhook if that came later.
//   A reset therefore frees every provider at once, and a provider stops
//   receiving leads the moment its count reaches its limit.
//
// Fair distribution:
//   Round-robin over the pool from a persisted cursor. The cursor moves past
//   every pool position it consumed, skipped ones included, and comes to rest
//   just after the last provider picked, so the next lead starts with the
//   provider whose turn it really is.
//
// Matching:
//   The rules above are the defaults. In the running app they come from the
//   provider_services table (same shape: mandatory first, then a pool in
//   order), so an operator can add a provider without a deploy. A provider
//   that is paused, or whose service area does not cover the customer's city
//   or pincode, is passed in as `unavailable` and is skipped exactly like a
//   provider at its limit: its slot goes to the pool and the rotation stays
//   fair for everyone else.
//
// Credits:
//   A provider whose cycle quota is used up still receives leads while it has
//   pay-per-lead credits; each such lead spends one (see creditSpenders).
//
// This file holds the decision and the order of the writes, with no database
// import, so it can be tested without one. `allocate.ts` runs it inside one
// Prisma transaction.
// ─────────────────────────────────────────────────────────────────

export const TOTAL_ASSIGNMENTS = 3

// Mandatory provider IDs per service
export const MANDATORY: Record<number, number[]> = {
  1: [1],
  2: [5],
  3: [1, 4],
}

// Fair pool provider IDs per service
export const POOL: Record<number, number[]> = {
  1: [2, 3, 4],
  2: [6, 7, 8],
  3: [2, 3, 5, 6, 7, 8],
}

/** Thrown when a lead cannot be given its three providers. Nothing is written. */
export class AllocationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AllocationError'
  }
}

/** Every provider a service can reach: mandatory first, then the pool. */
export function candidateProviders(serviceId: number): number[] {
  return [...new Set([...(MANDATORY[serviceId] ?? []), ...(POOL[serviceId] ?? [])])]
}

/**
 * When the current quota window opened: the start of this calendar month,
 * or the last quota reset if that happened later.
 */
export function quotaWindowStart(now: Date, lastResetAt: Date | null): Date {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  return lastResetAt && lastResetAt > monthStart ? lastResetAt : monthStart
}

/** Who a service can reach: mandatory providers first, then the round-robin pool in order. */
export type ServiceRules = { mandatory: number[]; pool: number[] }

export type AllocationInput = {
  serviceId: number
  /** The persisted round-robin cursor for this service */
  lastIndex: number
  /** Leads each provider has received in the current quota window */
  used: Record<number, number>
  /** Each provider's quota limit */
  limits: Record<number, number>
  /** This service's rules, when they come from the database. Default: MANDATORY and POOL above. */
  rules?: ServiceRules
  /** Providers that cannot take this lead: paused, or the customer is outside their service area */
  unavailable?: number[]
  /** Pay-per-lead credits per provider, usable once the quota is spent */
  credits?: Record<number, number>
  /** Fewest providers a lead may be placed with. Default: all three. */
  minAssignments?: number
}

export type AllocationPlan = {
  assigned: number[]
  /** The cursor to persist: the pool position after the last provider picked */
  newIndex: number
}

function quotaLeft(input: AllocationInput, providerId: number): boolean {
  const limit = input.limits[providerId]
  if (limit === undefined) return false // provider does not exist
  return (input.used[providerId] ?? 0) < limit
}

function hasQuota(input: AllocationInput, providerId: number): boolean {
  if (input.limits[providerId] === undefined) return false // provider does not exist
  if (input.unavailable?.includes(providerId)) return false // paused or out of area
  return quotaLeft(input, providerId) || (input.credits?.[providerId] ?? 0) > 0
}

/** Of the providers picked, the ones whose quota is spent: each pays for this lead with one credit. */
export function creditSpenders(input: AllocationInput, assigned: number[]): number[] {
  return assigned.filter((pid) => !quotaLeft(input, pid))
}

// ── Service area ─────────────────────────────────────────────────────────

export function normalizeArea(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Does a provider with these service areas cover this customer?
 * No areas listed means everywhere. Otherwise the customer's city or pincode
 * must be on the list (case and spacing ignored).
 */
export function servesArea(areas: string[], city: string, pincode?: string | null): boolean {
  const list = areas.map(normalizeArea).filter(Boolean)
  if (list.length === 0) return true
  if (list.includes(normalizeArea(city))) return true
  return !!pincode && list.includes(normalizeArea(pincode))
}

/**
 * Decides who gets a lead. Pure: no clock, no database.
 * Throws AllocationError when fewer than three providers have quota left.
 */
export function planAllocation(input: AllocationInput): AllocationPlan {
  const mandatory = input.rules ? input.rules.mandatory : MANDATORY[input.serviceId]
  const pool = input.rules ? input.rules.pool : POOL[input.serviceId]
  if (!mandatory || !pool) throw new AllocationError(`Unknown service ${input.serviceId}`)
  const minimum = Math.min(TOTAL_ASSIGNMENTS, Math.max(1, input.minAssignments ?? TOTAL_ASSIGNMENTS))

  const assigned: number[] = []

  // ── 1. Mandatory providers, when they have quota left ─────────────────
  // One at its limit is left out and the pool fills its slot below.
  for (const pid of mandatory) {
    if (assigned.length < TOTAL_ASSIGNMENTS && hasQuota(input, pid)) assigned.push(pid)
  }

  // ── 2. Fill the remaining slots from the pool, round-robin ────────────
  // One full turn of the pool is enough: a second turn would only meet the
  // same providers again.
  const start = pool.length ? ((input.lastIndex % pool.length) + pool.length) % pool.length : 0
  let cursor = start
  let newIndex = start

  for (let step = 0; step < pool.length && assigned.length < TOTAL_ASSIGNMENTS; step++) {
    const pid = pool[cursor % pool.length]
    cursor++

    if (assigned.includes(pid)) continue // already in as a mandatory provider
    if (!hasQuota(input, pid)) continue // at its limit, skip

    assigned.push(pid)
    // Rest the cursor just past this pick, so skipped positions are consumed too
    newIndex = cursor % pool.length
  }

  if (assigned.length < minimum) {
    throw new AllocationError(
      `Could not assign ${minimum} providers for service ${input.serviceId}: not enough quota available`
    )
  }

  return { assigned, newIndex }
}

// ── The transaction's steps ──────────────────────────────────────────────

/** What allocation needs from the database, all on one transaction. */
export interface AllocationStore<LeadData, Lead extends { id: number }> {
  /** Takes the allocation lock (SELECT ... FOR UPDATE) and returns this service's cursor row */
  lockState(serviceId: number): Promise<{ id: number; lastIndex: number } | null>
  lastQuotaResetAt(): Promise<Date | null>
  quotaLimits(providerIds: number[]): Promise<Record<number, number>>
  assignedSince(providerIds: number[], since: Date): Promise<Record<number, number>>
  createLead(data: LeadData): Promise<Lead>
  saveIndex(stateId: number, index: number): Promise<void>
  /** `creditSpent` lists the providers that pay for this lead with a credit */
  assign(leadId: number, providerIds: number[], creditSpent?: number[]): Promise<void>

  // Optional, all run after the lock is held. A store without them gets the
  // built-in rules, one shared quota window and no matching limits.
  /** This service's providers, when they are kept in the database */
  rules?(serviceId: number): Promise<ServiceRules | null>
  /** Throws when this lead repeats a recent one. Runs before anything is written. */
  checkDuplicate?(data: LeadData, now: Date): Promise<void>
  /** Leads used per provider, each counted over that provider's own billing cycle */
  usage?(providerIds: number[], now: Date, lastResetAt: Date | null): Promise<Record<number, number>>
  /** Who cannot take this lead, and who has credits */
  availability?(providerIds: number[], data: LeadData, now: Date): Promise<{ unavailable: number[]; credits: Record<number, number>; minAssignments?: number }>
}

/**
 * Creates a lead and its three assignments as one unit of work.
 *
 * The decision is made before anything is written, so a lead that cannot be
 * placed leaves no row behind even before the transaction rolls back. A
 * failure after that point (a duplicate phone and service, a lost connection)
 * is undone by the surrounding transaction.
 */
export async function createAndAllocate<LeadData, Lead extends { id: number }>(
  store: AllocationStore<LeadData, Lead>,
  serviceId: number,
  data: LeadData,
  now: Date = new Date()
): Promise<{ lead: Lead; assigned: number[] }> {
  // ── 1. Take the allocation lock ───────────────────────────────────────
  // The concurrency guard: one transaction at a time gets past this point.
  const state = await store.lockState(serviceId)
  if (!state) throw new AllocationError(`No allocation state for service ${serviceId}`)

  // ── 2. Read quota use in the current window ───────────────────────────
  // Race-free here: every other lead creation is waiting on the lock above
  if (store.checkDuplicate) await store.checkDuplicate(data, now)

  const rules = (store.rules && (await store.rules(serviceId))) || undefined
  const providerIds = rules ? [...new Set([...rules.mandatory, ...rules.pool])] : candidateProviders(serviceId)
  const lastResetAt = await store.lastQuotaResetAt()
  const limits = await store.quotaLimits(providerIds)
  const used = store.usage
    ? await store.usage(providerIds, now, lastResetAt)
    : await store.assignedSince(providerIds, quotaWindowStart(now, lastResetAt))
  const matching = store.availability ? await store.availability(providerIds, data, now) : undefined

  // ── 3. Decide. Throws before any write when quota has run out ─────────
  const input: AllocationInput = { serviceId, lastIndex: state.lastIndex, used, limits, rules, ...matching }
  const plan = planAllocation(input)

  // ── 4. Write: the lead, the cursor, the assignments ───────────────────
  const lead = await store.createLead(data)
  await store.saveIndex(state.id, plan.newIndex)
  await store.assign(lead.id, plan.assigned, creditSpenders(input, plan.assigned))

  return { lead, assigned: plan.assigned }
}

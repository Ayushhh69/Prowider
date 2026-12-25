// src/lib/billing/cycle.ts
// The billing cycle, as pure date arithmetic: no clock, no database.
//
// A provider with a `cycleAnchor` has its own monthly cycle that starts on the
// anchor's day of month and rolls over by itself. A provider without one runs
// on the calendar month, as before billing existed. A global quota reset (the
// webhook) still opens a fresh window for everyone when it is the later date.

/** `date` moved by whole months, keeping the day where the month has it (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getTime())
  const day = target.getDate()
  target.setDate(1)
  target.setMonth(target.getMonth() + months)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, lastDay))
  return target
}

/** The start of the cycle `now` falls in: the latest monthly anniversary of `anchor` that is not after `now`. */
export function cycleStart(anchor: Date, now: Date): Date {
  if (anchor > now) return anchor
  let months = (now.getFullYear() - anchor.getFullYear()) * 12 + (now.getMonth() - anchor.getMonth())
  let start = addMonths(anchor, months)
  if (start > now) start = addMonths(anchor, --months)
  return start
}

/** When the cycle `now` falls in ends, which is when the next one starts. */
export function cycleEnd(anchor: Date | null, now: Date): Date {
  if (!anchor || anchor > now) return new Date(now.getFullYear(), now.getMonth() + 1, 1)
  let months = (now.getFullYear() - anchor.getFullYear()) * 12 + (now.getMonth() - anchor.getMonth())
  if (addMonths(anchor, months) > now) months--
  return addMonths(anchor, months + 1)
}

/**
 * From when a provider's leads count against its quota: the start of its
 * billing cycle (or of the calendar month when it has none), or the last
 * global quota reset if that came later.
 */
export function providerWindowStart(now: Date, cycleAnchor: Date | null, lastResetAt: Date | null): Date {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const start = cycleAnchor && cycleAnchor <= now ? cycleStart(cycleAnchor, now) : monthStart
  return lastResetAt && lastResetAt > start ? lastResetAt : start
}

export type QuotaHolder = { monthlyQuota: number; planId: number | null; paidThrough: Date | null }

/** True when a paid plan has run past its paid-through date. */
export function planLapsed(provider: QuotaHolder, now: Date): boolean {
  return provider.planId !== null && provider.paidThrough !== null && provider.paidThrough <= now
}

/**
 * The quota that applies right now. A lapsed paid plan falls back to the base
 * quota until it is renewed; nothing is deleted, so renewing restores it.
 */
export function effectiveQuota(provider: QuotaHolder, baseQuota: number, now: Date): number {
  return planLapsed(provider, now) ? Math.min(provider.monthlyQuota, baseQuota) : provider.monthlyQuota
}

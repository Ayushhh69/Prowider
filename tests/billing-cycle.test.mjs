// The billing cycle: pure date arithmetic. Run with: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, cycleEnd, cycleStart, effectiveQuota, planLapsed, providerWindowStart } from '../src/lib/billing/cycle.ts'

const d = (y, m, day, h = 0, min = 0) => new Date(y, m - 1, day, h, min)

test('addMonths keeps the day, clamped to the month length', () => {
  assert.deepEqual(addMonths(d(2026, 1, 15, 9, 30), 1), d(2026, 2, 15, 9, 30))
  assert.deepEqual(addMonths(d(2026, 1, 31), 1), d(2026, 2, 28))
  assert.deepEqual(addMonths(d(2024, 1, 31), 1), d(2024, 2, 29)) // leap year
  assert.deepEqual(addMonths(d(2026, 12, 10), 2), d(2027, 2, 10))
})

test('the cycle starts on the latest monthly anniversary of the anchor', () => {
  const anchor = d(2026, 10, 20, 14, 0)
  assert.deepEqual(cycleStart(anchor, d(2026, 10, 25)), anchor)
  assert.deepEqual(cycleStart(anchor, d(2026, 11, 20, 13, 59)), anchor) // one minute before renewal
  assert.deepEqual(cycleStart(anchor, d(2026, 11, 20, 14, 0)), d(2026, 11, 20, 14, 0))
  assert.deepEqual(cycleStart(anchor, d(2027, 1, 3)), d(2026, 12, 20, 14, 0))
})

test('an anchor on the 31st rolls over on the last day of shorter months', () => {
  const anchor = d(2026, 1, 31)
  assert.deepEqual(cycleStart(anchor, d(2026, 2, 27)), anchor)
  assert.deepEqual(cycleStart(anchor, d(2026, 2, 28)), d(2026, 2, 28))
  assert.deepEqual(cycleStart(anchor, d(2026, 3, 30)), d(2026, 2, 28))
  assert.deepEqual(cycleStart(anchor, d(2026, 3, 31)), d(2026, 3, 31))
})

test('the cycle ends when the next one starts', () => {
  assert.deepEqual(cycleEnd(d(2026, 10, 20), d(2026, 12, 25)), d(2027, 1, 20))
  assert.deepEqual(cycleEnd(null, d(2026, 12, 25)), d(2027, 1, 1)) // calendar month without an anchor
})

test('the quota window: billing cycle, calendar month, or a later global reset', () => {
  const now = d(2026, 12, 25, 12)
  // No anchor: the calendar month, as before billing existed
  assert.deepEqual(providerWindowStart(now, null, null), d(2026, 12, 1))
  // With an anchor: the provider's own cycle, even across the month boundary
  assert.deepEqual(providerWindowStart(now, d(2026, 10, 20), null), d(2026, 12, 20))
  assert.deepEqual(providerWindowStart(d(2026, 12, 10), d(2026, 10, 20), null), d(2026, 11, 20))
  // A reset after the cycle start wins; an older one does not
  assert.deepEqual(providerWindowStart(now, d(2026, 10, 20), d(2026, 12, 22)), d(2026, 12, 22))
  assert.deepEqual(providerWindowStart(now, d(2026, 10, 20), d(2026, 12, 5)), d(2026, 12, 20))
  // An anchor in the future is ignored
  assert.deepEqual(providerWindowStart(now, d(2027, 1, 5), null), d(2026, 12, 1))
})

test('the cycle replaces the manual reset: usage before the rollover stops counting by itself', () => {
  const anchor = d(2026, 11, 10)
  const assignedAt = [d(2026, 11, 12), d(2026, 12, 1), d(2026, 12, 9), d(2026, 12, 10, 8), d(2026, 12, 15)]
  const usedOn = (now) => assignedAt.filter((t) => t >= providerWindowStart(now, anchor, null) && t <= now).length
  assert.equal(usedOn(d(2026, 12, 9, 23)), 3) // still the first cycle
  assert.equal(usedOn(d(2026, 12, 16)), 2) // second cycle: only its own two
})

test('a paid plan past its paid-through date falls back to the base quota', () => {
  const now = d(2026, 12, 25)
  const paid = { monthlyQuota: 100, planId: 3, paidThrough: d(2027, 1, 10) }
  assert.equal(planLapsed(paid, now), false)
  assert.equal(effectiveQuota(paid, 10, now), 100)

  const lapsed = { ...paid, paidThrough: d(2026, 12, 24) }
  assert.equal(planLapsed(lapsed, now), true)
  assert.equal(effectiveQuota(lapsed, 10, now), 10)

  // A plan assigned by hand has no end date; no plan at all keeps its own quota
  assert.equal(effectiveQuota({ monthlyQuota: 30, planId: 2, paidThrough: null }, 10, now), 30)
  assert.equal(effectiveQuota({ monthlyQuota: 12, planId: null, paidThrough: null }, 10, now), 12)
  // A lapsed plan never raises a quota the admin set below the base
  assert.equal(effectiveQuota({ monthlyQuota: 4, planId: 1, paidThrough: d(2026, 1, 1) }, 10, now), 4)
})

// Run with: npm test   (Node 22.18+ or 23.6+, which run TypeScript files directly)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  AllocationError,
  createAndAllocate,
  planAllocation,
  quotaWindowStart,
} from '../src/lib/allocation.ts'

const LIMITS = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((id) => [id, 10]))

/** An in-memory stand-in for the transaction, recording every write. */
function memoryStore({ lastIndex = 0, used = {}, limits = LIMITS, resetAt = null, failOn = null } = {}) {
  const writes = []
  const state = { lastIndex, used: { ...used } }
  const store = {
    writes,
    state,
    sinceSeen: null,
    async lockState(serviceId) { return [1, 2, 3].includes(serviceId) ? { id: serviceId, lastIndex: state.lastIndex } : null },
    async lastQuotaResetAt() { return resetAt },
    async quotaLimits() { return limits },
    async assignedSince(_ids, since) { store.sinceSeen = since; return state.used },
    async createLead(data) {
      if (failOn === 'createLead') throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
      writes.push(['lead', data]); return { id: writes.length, ...data }
    },
    async saveIndex(_id, index) { writes.push(['index', index]); state.lastIndex = index },
    async assign(leadId, ids) { writes.push(['assign', leadId, ids]); for (const id of ids) state.used[id] = (state.used[id] ?? 0) + 1 },
  }
  return store
}

test('a service gets its mandatory provider and two from the pool', () => {
  assert.deepEqual(planAllocation({ serviceId: 1, lastIndex: 0, used: {}, limits: LIMITS }), { assigned: [1, 2, 3], newIndex: 2 })
  assert.deepEqual(planAllocation({ serviceId: 2, lastIndex: 0, used: {}, limits: LIMITS }).assigned, [5, 6, 7])
  assert.deepEqual(planAllocation({ serviceId: 3, lastIndex: 0, used: {}, limits: LIMITS }), { assigned: [1, 4, 2], newIndex: 1 })
})

test('a full pool provider is skipped', () => {
  const plan = planAllocation({ serviceId: 1, lastIndex: 0, used: { 2: 10 }, limits: LIMITS })
  assert.deepEqual(plan.assigned, [1, 3, 4])
})

test('a full mandatory provider is left out and the pool fills its slot', () => {
  const plan = planAllocation({ serviceId: 1, lastIndex: 0, used: { 1: 10 }, limits: LIMITS })
  assert.deepEqual(plan.assigned, [2, 3, 4])
})

test('the limit is the provider\'s own monthlyQuota, not a fixed 10', () => {
  const limits = { ...LIMITS, 2: 3 }
  assert.deepEqual(planAllocation({ serviceId: 1, lastIndex: 0, used: { 2: 3 }, limits }).assigned, [1, 3, 4])
  assert.deepEqual(planAllocation({ serviceId: 1, lastIndex: 0, used: { 2: 2 }, limits }).assigned, [1, 2, 3])
  const raised = { ...LIMITS, 2: 12 }
  assert.deepEqual(planAllocation({ serviceId: 1, lastIndex: 0, used: { 2: 11 }, limits: raised }).assigned, [1, 2, 3])
})

test('a provider stops receiving leads exactly at its limit', async () => {
  const store = memoryStore()
  const received = []
  for (let i = 0; i < 12; i++) {
    try { received.push((await createAndAllocate(store, 2, { n: i })).assigned) } catch (err) { assert.ok(err instanceof AllocationError); break }
  }
  // Provider 5 is mandatory for service 2: ten leads, then it is full
  assert.equal(store.state.used[5], 10)
  assert.ok(Object.values(store.state.used).every((n) => n <= 10))
})

test('too little quota throws and plans nothing', () => {
  assert.throws(() => planAllocation({ serviceId: 2, lastIndex: 0, used: { 6: 10, 7: 10 }, limits: LIMITS }), AllocationError)
  assert.throws(() => planAllocation({ serviceId: 9, lastIndex: 0, used: {}, limits: LIMITS }), AllocationError)
})

test('the quota window opens at the month start, or at a later reset', () => {
  const now = new Date(2026, 11, 20, 12, 0)
  assert.deepEqual(quotaWindowStart(now, null), new Date(2026, 11, 1))
  assert.deepEqual(quotaWindowStart(now, new Date(2026, 10, 28)), new Date(2026, 11, 1)) // reset last month
  const reset = new Date(2026, 11, 15, 9, 30)
  assert.deepEqual(quotaWindowStart(now, reset), reset)
})

test('a reset makes a full provider eligible again', async () => {
  const now = new Date(2026, 11, 20, 12, 0)
  // Before the reset: provider 5 (mandatory for service 2) has 10 leads this month
  const before = memoryStore({ used: { 5: 10, 6: 10, 7: 10, 8: 10 } })
  await assert.rejects(createAndAllocate(before, 2, {}, now), AllocationError)

  // The webhook records a reset; counting now starts there, so nothing counts yet
  const reset = new Date(2026, 11, 20, 11, 0)
  const after = memoryStore({ used: {}, resetAt: reset })
  const result = await createAndAllocate(after, 2, {}, now)
  assert.deepEqual(after.sinceSeen, reset) // usage was counted from the reset, not the month start
  assert.deepEqual(result.assigned, [5, 6, 7])
})

test('rotation stays fair across leads with one pool provider at quota', async () => {
  // Service 3 takes one provider from the pool [2, 3, 5, 6, 7, 8]; provider 3 is full.
  // Mandatory 1 and 4 are given room so only the pool is under test.
  const limits = { ...LIMITS, 1: 100, 4: 100 }
  const store = memoryStore({ used: { 3: 10 }, limits })
  const picks = []
  for (let i = 0; i < 10; i++) picks.push((await createAndAllocate(store, 3, {})).assigned[2])
  assert.deepEqual(picks, [2, 5, 6, 7, 8, 2, 5, 6, 7, 8])
  const counts = picks.reduce((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {})
  assert.deepEqual(counts, { 2: 2, 5: 2, 6: 2, 7: 2, 8: 2 })
})

test('rotation is even across a full pool with nobody at quota', async () => {
  const store = memoryStore({ limits: { ...LIMITS, 1: 100 } })
  for (let i = 0; i < 9; i++) await createAndAllocate(store, 1, {})
  assert.deepEqual([store.state.used[2], store.state.used[3], store.state.used[4]], [6, 6, 6])
})

test('the cursor rests after the last provider picked', () => {
  // Pool [2, 3, 4] from index 0 with provider 3 full: picks 2 and 4, cursor wraps to 0
  assert.equal(planAllocation({ serviceId: 1, lastIndex: 0, used: { 3: 10 }, limits: LIMITS }).newIndex, 0)
  // Pool of six, one slot, provider 3 (index 1) full: pick is 5 at index 2, cursor rests at 3
  assert.equal(planAllocation({ serviceId: 3, lastIndex: 1, used: { 3: 10 }, limits: LIMITS }).newIndex, 3)
})

test('a lead that cannot be placed writes nothing', async () => {
  const store = memoryStore({ used: { 6: 10, 7: 10 } })
  await assert.rejects(createAndAllocate(store, 2, { phone: '1' }), AllocationError)
  assert.deepEqual(store.writes, [])
  assert.equal(store.state.lastIndex, 0)
})

test('a duplicate lead fails before the cursor or any assignment is written', async () => {
  const store = memoryStore({ failOn: 'createLead' })
  await assert.rejects(createAndAllocate(store, 1, {}), { code: 'P2002' })
  assert.deepEqual(store.writes, [])
})

test('an unknown service writes nothing', async () => {
  const store = memoryStore()
  await assert.rejects(createAndAllocate(store, 7, {}), AllocationError)
  assert.deepEqual(store.writes, [])
})

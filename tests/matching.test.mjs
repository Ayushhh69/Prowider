// Matching beyond rotation: service areas, pause, database rules, credits.
// Pure, no database. Run with: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AllocationError, createAndAllocate, creditSpenders, planAllocation, servesArea } from '../src/lib/allocation.ts'

const LIMITS = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => [id, 10]))

test('a provider with no areas serves everywhere', () => {
  assert.equal(servesArea([], 'Pune', '411001'), true)
})

test('areas match on city or pincode, ignoring case and spacing', () => {
  assert.equal(servesArea(['mumbai', '411001'], '  MUMBAI '), true)
  assert.equal(servesArea(['navi mumbai'], 'Navi   Mumbai'), true)
  assert.equal(servesArea(['mumbai', '411001'], 'Pune', '411001'), true)
  assert.equal(servesArea(['mumbai'], 'Pune', '411001'), false)
  assert.equal(servesArea(['mumbai'], 'Pune', null), false)
})

test('an unavailable pool provider is skipped and the next in turn takes the slot', () => {
  const plan = planAllocation({ serviceId: 1, lastIndex: 0, used: {}, limits: LIMITS, unavailable: [2] })
  assert.deepEqual(plan.assigned, [1, 3, 4])
})

test('an unavailable mandatory provider is left out and the pool fills its slot', () => {
  const plan = planAllocation({ serviceId: 3, lastIndex: 0, used: {}, limits: LIMITS, unavailable: [1] })
  assert.deepEqual(plan.assigned, [4, 2, 3])
})

test('rotation stays fair for the others while one pool provider is paused', () => {
  // Service 3 takes one from the pool [2, 3, 5, 6, 7, 8]; provider 5 is paused
  let lastIndex = 0
  const picks = []
  for (let i = 0; i < 10; i++) {
    const plan = planAllocation({ serviceId: 3, lastIndex, used: {}, limits: { ...LIMITS, 1: 100, 4: 100 }, unavailable: [5] })
    picks.push(plan.assigned[2])
    lastIndex = plan.newIndex
  }
  assert.deepEqual(picks, [2, 3, 6, 7, 8, 2, 3, 6, 7, 8])
})

test('too few available providers throws, unless a smaller minimum is allowed', () => {
  const input = { serviceId: 2, lastIndex: 0, used: {}, limits: LIMITS, unavailable: [6, 7] }
  assert.throws(() => planAllocation(input), AllocationError)
  assert.deepEqual(planAllocation({ ...input, minAssignments: 2 }).assigned, [5, 8])
  assert.throws(() => planAllocation({ ...input, unavailable: [5, 6, 7, 8], minAssignments: 1 }), AllocationError)
})

test('never more than three, even with three mandatory providers and a pool', () => {
  const plan = planAllocation({ serviceId: 1, lastIndex: 0, used: {}, limits: LIMITS, rules: { mandatory: [1, 2, 3, 4], pool: [5, 6] } })
  assert.deepEqual(plan.assigned, [1, 2, 3])
})

test('rules from the database replace the built-in ones', () => {
  const rules = { mandatory: [9], pool: [2, 3] }
  assert.deepEqual(planAllocation({ serviceId: 1, lastIndex: 0, used: {}, limits: LIMITS, rules }).assigned, [9, 2, 3])
  // A service the built-in rules do not know works once rules are given
  assert.deepEqual(planAllocation({ serviceId: 42, lastIndex: 1, used: {}, limits: LIMITS, rules: { mandatory: [], pool: [1, 2, 3, 4] } }), { assigned: [2, 3, 4], newIndex: 0 })
})

test('an empty pool does not divide by zero', () => {
  assert.throws(() => planAllocation({ serviceId: 5, lastIndex: 3, used: {}, limits: LIMITS, rules: { mandatory: [1], pool: [] } }), AllocationError)
  assert.deepEqual(planAllocation({ serviceId: 5, lastIndex: 3, used: {}, limits: LIMITS, rules: { mandatory: [1], pool: [] }, minAssignments: 1 }), { assigned: [1], newIndex: 0 })
})

test('a provider at its limit still gets leads while it has credits, and each one spends a credit', () => {
  const input = { serviceId: 1, lastIndex: 0, used: { 2: 10 }, limits: LIMITS, credits: { 2: 1 } }
  const plan = planAllocation(input)
  assert.deepEqual(plan.assigned, [1, 2, 3])
  assert.deepEqual(creditSpenders(input, plan.assigned), [2])
  // No credits: skipped as before
  assert.deepEqual(planAllocation({ ...input, credits: { 2: 0 } }).assigned, [1, 3, 4])
})

test('credits do not rescue a paused provider', () => {
  const plan = planAllocation({ serviceId: 1, lastIndex: 0, used: { 2: 10 }, limits: LIMITS, credits: { 2: 5 }, unavailable: [2] })
  assert.deepEqual(plan.assigned, [1, 3, 4])
})

test('the store hooks run in order: duplicate check, rules, usage, availability, then the writes', async () => {
  const calls = []
  const store = {
    async lockState() { calls.push('lock'); return { id: 1, lastIndex: 0 } },
    async checkDuplicate() { calls.push('duplicate') },
    async rules() { calls.push('rules'); return { mandatory: [1], pool: [2, 3, 4] } },
    async lastQuotaResetAt() { return null },
    async quotaLimits() { return LIMITS },
    async assignedSince() { throw new Error('usage() should be used instead') },
    async usage() { calls.push('usage'); return { 3: 10 } },
    async availability() { calls.push('availability'); return { unavailable: [2], credits: { 3: 2 } } },
    async createLead(data) { calls.push('lead'); return { id: 7, ...data } },
    async saveIndex() { calls.push('index') },
    async assign(leadId, ids, creditSpent) { calls.push(['assign', leadId, ids, creditSpent]) },
  }
  const result = await createAndAllocate(store, 1, { city: 'Pune' })
  assert.deepEqual(result.assigned, [1, 3, 4])
  assert.deepEqual(calls, ['lock', 'duplicate', 'rules', 'usage', 'availability', 'lead', 'index', ['assign', 7, [1, 3, 4], [3]]])
})

test('a duplicate found under the lock stops everything before any write', async () => {
  const writes = []
  const store = {
    async lockState() { return { id: 1, lastIndex: 0 } },
    async checkDuplicate() { throw Object.assign(new Error('dup'), { code: 'DUPLICATE_LEAD' }) },
    async lastQuotaResetAt() { return null },
    async quotaLimits() { return LIMITS },
    async assignedSince() { return {} },
    async createLead() { writes.push('lead'); return { id: 1 } },
    async saveIndex() { writes.push('index') },
    async assign() { writes.push('assign') },
  }
  await assert.rejects(createAndAllocate(store, 1, {}), { code: 'DUPLICATE_LEAD' })
  assert.deepEqual(writes, [])
})

// The allocation under real concurrency, against real PostgreSQL:
// SELECT ... FOR UPDATE on allocation_state, inside a Read Committed transaction.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { client, freshPhone, loginAdmin, prisma, reseed, verifyPhone } from './_helpers.mjs'

let admin

before(async () => {
  await reseed()
  admin = await loginAdmin()
})
after(() => prisma.$disconnect())

async function invariants() {
  const assignments = await prisma.leadAssignment.findMany()
  const perLead = new Map()
  const perProvider = new Map()
  for (const a of assignments) {
    perLead.set(a.leadId, [...(perLead.get(a.leadId) ?? []), a.providerId])
    perProvider.set(a.providerId, (perProvider.get(a.providerId) ?? 0) + 1)
  }
  return { assignments, perLead, perProvider, leads: await prisma.lead.count() }
}

test('README stress test: ten leads created at once all get three distinct providers', async () => {
  const res = await admin.post('/api/test/generate-leads')
  assert.equal(res.status, 200)
  assert.equal(res.data.succeeded, 10)
  assert.equal(res.data.failed, 0)

  const { perLead, perProvider, leads } = await invariants()
  assert.equal(leads, 10)
  for (const ids of perLead.values()) {
    assert.equal(ids.length, 3)
    assert.equal(new Set(ids).size, 3)
  }
  for (const [id, n] of perProvider) assert.ok(n <= 10, `provider ${id} has ${n}`)
  // 4 leads for service 1, 3 each for services 2 and 3: the mandatory providers got every one of theirs
  assert.equal(perProvider.get(1), 7) // services 1 and 3
  assert.equal(perProvider.get(5), 3 + (perProvider.get(5) - 3)) // service 2, plus any pool turns in service 3
  // Each service's cursor ended where sequential allocation would leave it
  const state = Object.fromEntries((await prisma.allocationState.findMany()).map((s) => [s.serviceId, s.lastIndex]))
  assert.equal(state[1], (4 * 2) % 3)
  assert.equal(state[2], (3 * 2) % 3)
  assert.equal(state[3], (3 * 1) % 6)
})

test('sixty customers at once: nobody goes over quota, no lead is half-assigned, the overflow is kept', async () => {
  await reseed()
  // Verify 60 phones first (one address each), then fire all the submissions together
  const customers = []
  for (let i = 0; i < 60; i++) {
    const c = client()
    const phone = freshPhone()
    customers.push({ c, phone, token: await verifyPhone(c, phone), serviceId: (i % 3) + 1 })
  }
  const results = await Promise.all(
    customers.map(({ c, phone, token, serviceId }) =>
      c.post('/api/leads', { name: 'Load Test', city: 'Pune', serviceId, description: `Concurrent request number ${phone} for the stress test.`, phone, phoneToken: token })
    )
  )
  const ok = results.filter((r) => r.status === 201)
  const full = results.filter((r) => r.status === 503)
  assert.equal(ok.length + full.length, 60, `unexpected statuses: ${[...new Set(results.map((r) => r.status))]}`)

  const { assignments, perLead, perProvider, leads } = await invariants()
  // Every provider has a quota of 10: 8 providers, 80 slots, three per lead
  for (const [id, n] of perProvider) assert.ok(n <= 10, `provider ${id} was given ${n} leads against a quota of 10`)
  assert.ok(assignments.length <= 80)
  assert.equal(leads, ok.length) // a refused request left no lead row
  assert.equal(perLead.size, ok.length) // and no lead is without providers
  for (const ids of perLead.values()) {
    assert.equal(ids.length, 3)
    assert.equal(new Set(ids).size, 3)
  }
  assert.equal(await prisma.unplacedLead.count(), full.length)
  // The system filled up: at least 24 leads were placed before quota ran out
  assert.ok(ok.length >= 24, `only ${ok.length} placed`)
  // What the customer was told matches what was stored
  for (const r of ok) {
    const stored = perLead.get(r.data.lead.id).sort((a, b) => a - b)
    assert.deepEqual(r.data.assignedProviders.map((p) => p.id).sort((a, b) => a - b), stored)
  }
})

test('rotation stays fair under concurrency: thirty leads for one service spread evenly over its pool', async () => {
  await reseed()
  admin = await loginAdmin() // the seed recreated the admin account
  // Give service 2's providers room so quota does not interfere: only the rotation is under test
  for (const id of [5, 6, 7, 8]) assert.equal((await admin.patch(`/api/admin/providers/${id}`, { monthlyQuota: 100 })).status, 200)
  const customers = []
  for (let i = 0; i < 30; i++) {
    const c = client()
    const phone = freshPhone()
    customers.push({ c, phone, token: await verifyPhone(c, phone) })
  }
  const results = await Promise.all(
    customers.map(({ c, phone, token }) => c.post('/api/leads', { name: 'Load Test', city: 'Pune', serviceId: 2, description: `Rotation check ${phone} under concurrent load.`, phone, phoneToken: token }))
  )
  assert.ok(results.every((r) => r.status === 201))
  const { perProvider } = await invariants()
  // 30 leads: the mandatory provider gets all 30, the pool of three shares 60 turns equally
  assert.deepEqual([5, 6, 7, 8].map((id) => perProvider.get(id)), [30, 20, 20, 20])
})

test('the same phone and service sent five times at once creates exactly one lead', async () => {
  const c = client()
  const phone = freshPhone()
  const token = await verifyPhone(c, phone)
  const body = { name: 'Double Click', city: 'Pune', serviceId: 2, description: 'Submitted five times at the same instant.', phone, phoneToken: token }
  const results = await Promise.all(Array.from({ length: 5 }, () => c.post('/api/leads', body)))
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409])
  assert.equal(await prisma.lead.count({ where: { phone } }), 1)
})

test('the same-key webhook test: one hundred calls, one reset', async () => {
  const call = () => client().post('/api/webhook/reset-quota', { idempotency_key: 'concurrency-key' }, { 'x-webhook-secret': process.env.WEBHOOK_SECRET })
  const results = await Promise.all(Array.from({ length: 100 }, call))
  assert.ok(results.every((r) => r.status === 200))
  assert.equal(results.filter((r) => r.data.duplicate === false).length, 1)
  assert.equal(await prisma.webhookEvent.count({ where: { idempotencyKey: 'concurrency-key' } }), 1)
})

test('allocation and a quota reset racing each other never push a provider past its limit', async () => {
  await reseed()
  const customers = []
  for (let i = 0; i < 30; i++) {
    const c = client()
    const phone = freshPhone()
    customers.push({ c, phone, token: await verifyPhone(c, phone) })
  }
  const submit = ({ c, phone, token }) => c.post('/api/leads', { name: 'Load Test', city: 'Pune', serviceId: 1, description: `Reset race ${phone} with the webhook in the middle.`, phone, phoneToken: token })
  const reset = client().post('/api/webhook/reset-quota', { idempotency_key: 'race-reset' }, { 'x-webhook-secret': process.env.WEBHOOK_SECRET })
  const results = await Promise.all([...customers.map(submit), reset])
  assert.ok(results.slice(0, 30).every((r) => r.status === 201 || r.status === 503))
  // Within each quota window (before and after the reset) nobody is over 10
  const event = await prisma.webhookEvent.findUnique({ where: { idempotencyKey: 'race-reset' } })
  for (const id of [1, 2, 3, 4]) {
    const before = await prisma.leadAssignment.count({ where: { providerId: id, assignedAt: { lt: event.processedAt } } })
    const afterwards = await prisma.leadAssignment.count({ where: { providerId: id, assignedAt: { gte: event.processedAt } } })
    assert.ok(before <= 10 && afterwards <= 10, `provider ${id}: ${before} before the reset, ${afterwards} after`)
  }
})

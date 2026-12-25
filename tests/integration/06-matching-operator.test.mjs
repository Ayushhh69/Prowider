// Matching beyond rotation (areas, pause, new providers), unplaceable leads, and the operator's figures.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { client, loginAdmin, prisma, providerLogin, reseed, submitLead } from './_helpers.mjs'

let admin

before(async () => {
  await reseed()
  admin = await loginAdmin()
})
after(() => prisma.$disconnect())

const assignedIds = (res) => res.data.assignedProviders.map((p) => p.id).sort((a, b) => a - b)

test('rotation through the real database is even: nine leads give each pool provider six', async () => {
  for (let i = 0; i < 9; i++) assert.equal((await submitLead({ serviceId: 1 })).status, 201)
  const counts = await prisma.leadAssignment.groupBy({ by: ['providerId'], _count: { _all: true }, orderBy: { providerId: 'asc' } })
  assert.deepEqual(counts.map((c) => [c.providerId, c._count._all]), [[1, 9], [2, 6], [3, 6], [4, 6]])
})

test('a provider only receives leads from the cities or pincodes it covers', async () => {
  const p6 = await providerLogin(admin, 6)
  const saved = await p6.patch('/api/account', { areas: ['Mumbai', ' 411001 '] })
  assert.deepEqual(saved.data.areas, ['mumbai', '411001'])

  // Service 2: mandatory 5, pool 6, 7, 8. A Delhi customer is outside provider 6's areas.
  const delhi = await submitLead({ serviceId: 2, city: 'Delhi' })
  assert.ok(!assignedIds(delhi).includes(6))
  assert.equal(delhi.data.assignedProviders.length, 3)
  // Mumbai by city name (any case), and Pune by its pincode
  const mumbai = await submitLead({ serviceId: 2, city: 'MUMBAI' })
  const byPincode = await submitLead({ serviceId: 2, city: 'Pune', pincode: '411001' })
  const otherPincode = await submitLead({ serviceId: 2, city: 'Pune', pincode: '411045' })
  // Provider 6 takes its turn whenever the customer is in its area
  const got6 = [mumbai, byPincode].filter((r) => assignedIds(r).includes(6)).length
  assert.ok(got6 >= 1)
  assert.ok(!assignedIds(otherPincode).includes(6))
  await p6.patch('/api/account', { areas: [] })
})

test('a paused provider receives nothing until it resumes; a paused mandatory provider gives its slot to the pool', async () => {
  const p5 = await providerLogin(admin, 5) // mandatory for service 2
  assert.equal((await p5.patch('/api/account', { paused: true })).data.paused, true)
  const while_ = await submitLead({ serviceId: 2 })
  assert.deepEqual(assignedIds(while_), [6, 7, 8])
  await p5.patch('/api/account', { paused: false })
  const afterwards = await submitLead({ serviceId: 2 })
  assert.ok(assignedIds(afterwards).includes(5))
})

test('a request nobody can take is kept for the operator, not lost and not half-assigned', async () => {
  // Pause two of service 2's three pool providers: only 5 and one other remain
  await admin.patch('/api/admin/providers/6', { paused: true })
  await admin.patch('/api/admin/providers/7', { paused: true })
  const leadsBefore = await prisma.lead.count()
  const res = await submitLead({ serviceId: 2, name: 'Unplaced Person', city: 'Nagpur' })
  assert.equal(res.status, 503)
  assert.match(res.data.error, /kept your details/)
  assert.equal(await prisma.lead.count(), leadsBefore)
  const kept = await prisma.unplacedLead.findFirst({ where: { name: 'Unplaced Person' } })
  assert.equal(kept.city, 'Nagpur')

  const overview = (await admin.get('/api/admin/overview')).data
  assert.equal(overview.totals.unplacedOpen, 1)
  assert.equal(overview.unplaced[0].name, 'Unplaced Person')
  assert.equal((await admin.patch(`/api/admin/unplaced/${kept.id}`)).status, 200)
  assert.equal((await admin.get('/api/admin/overview')).data.totals.unplacedOpen, 0)
  assert.equal((await admin.patch(`/api/admin/unplaced/${kept.id}`)).status, 404)
  // The rotation cursor did not move for the failed attempt, and the customer can try again later
  await admin.patch('/api/admin/providers/6', { paused: false })
  await admin.patch('/api/admin/providers/7', { paused: false })
})

test('an admin adds a provider to a service and it joins the rotation', async () => {
  const made = await admin.post('/api/admin/providers', { name: 'Newcomer Plumbing', city: 'Pune', serviceIds: [2], email: 'newcomer@example.test', password: 'newcomer-password' })
  assert.equal(made.status, 201)
  const id = made.data.id
  assert.ok(id > 8) // the id sequence was moved past the seeded rows
  const seen = new Set()
  for (let i = 0; i < 4; i++) for (const pid of assignedIds(await submitLead({ serviceId: 2 }))) seen.add(pid)
  assert.ok(seen.has(id), 'the new provider took a turn within one lap of the pool')
  // And it can sign in and see exactly its own leads
  const c = client()
  assert.equal((await c.post('/api/auth/login', { email: 'newcomer@example.test', password: 'newcomer-password' })).status, 200)
  const mine = (await c.get('/api/providers')).data
  assert.equal(mine.length, 1)
  assert.equal(mine[0].id, id)
  assert.ok(mine[0].leads.length >= 1)
})

test('an admin can make a provider mandatory for a service, or take it out', async () => {
  await admin.patch('/api/admin/providers/8', { services: [{ serviceId: 2, mandatory: true }] })
  const rows = await prisma.providerService.findMany({ where: { providerId: 8 } })
  assert.deepEqual(rows.map((r) => [r.serviceId, r.mandatory]), [[2, true]]) // out of service 3, mandatory for 2
  const res = await submitLead({ serviceId: 2 })
  assert.ok(assignedIds(res).includes(5) && assignedIds(res).includes(8))
  assert.equal(res.data.assignedProviders.length, 3)
  assert.equal((await admin.patch('/api/admin/providers/8', { services: [{ serviceId: 99, mandatory: false }] })).status, 400)
})

test('a provider at its limit is passed over; the dashboard figure and the allocation agree', async () => {
  await admin.patch('/api/admin/providers/3', { monthlyQuota: 6 }) // provider 3 holds exactly 6 from the first test
  const res = await submitLead({ serviceId: 1 })
  assert.ok(!assignedIds(res).includes(3))
  const row = (await admin.get('/api/providers')).data.find((p) => p.id === 3)
  assert.deepEqual([row.quotaUsed, row.monthlyQuota, row.remainingQuota], [6, 6, 0])
})

test('operator figures are computed from the database: conversion, response time, by provider and by service', async () => {
  const p2 = await providerLogin(admin, 2)
  const mine = await prisma.leadAssignment.findMany({ where: { providerId: 2 }, orderBy: { id: 'asc' } })
  // Provider 2 answers three leads and wins one; one answer is back-dated to give a known response time
  await p2.patch(`/api/assignments/${mine[0].id}`, { status: 'contacted' })
  await p2.patch(`/api/assignments/${mine[1].id}`, { status: 'won' })
  await p2.patch(`/api/assignments/${mine[2].id}`, { status: 'lost' })
  for (const [i, minutes] of [[0, 10], [1, 30], [2, 50]]) {
    const row = await prisma.leadAssignment.findUnique({ where: { id: mine[i].id } })
    await prisma.leadAssignment.update({ where: { id: row.id }, data: { firstResponseAt: new Date(row.assignedAt.getTime() + minutes * 60000) } })
  }

  const overview = (await admin.get('/api/admin/overview?days=30')).data
  const two = overview.byProvider.find((p) => p.id === 2)
  assert.equal(two.assigned, mine.length)
  assert.equal(two.responded, 3)
  assert.equal(two.won, 1)
  assert.equal(two.lost, 1)
  assert.equal(two.winRate, 1 / mine.length)
  assert.equal(two.medianResponseMinutes, 30)

  // The first status change is what counts: a later change does not move the response time
  await p2.patch(`/api/assignments/${mine[0].id}`, { status: 'won' })
  const again = (await admin.get('/api/admin/overview')).data.byProvider.find((p) => p.id === 2)
  assert.equal(again.medianResponseMinutes, 30)
  assert.equal(again.won, 2)

  // Totals and the per-service split add up to what is in the tables
  const [leads, assignments] = [await prisma.lead.count(), await prisma.leadAssignment.count()]
  assert.equal(overview.totals.leads, leads)
  assert.equal(overview.totals.assigned, assignments)
  assert.equal(overview.byService.reduce((s, x) => s + x.assigned, 0), assignments)
  assert.equal(overview.byProvider.reduce((s, x) => s + x.assigned, 0), assignments)
  assert.equal(overview.leadsPerDay.reduce((s, d) => s + d.count, 0), leads)
  assert.equal(overview.leadsPerDay.length, 30)
  const service1 = await prisma.leadAssignment.count({ where: { lead: { serviceId: 1 } } })
  assert.equal(overview.byService.find((s) => s.id === 1).assigned, service1)
})

// Bad-lead disputes (credit on acceptance) and customer reviews (only after Won, only by the customer).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { client, loginAdmin, prisma, providerLogin, reseed, submitLead } from './_helpers.mjs'

let admin, p2, p3, lead, a2, a3

before(async () => {
  await reseed()
  admin = await loginAdmin()
  p2 = await providerLogin(admin, 2)
  p3 = await providerLogin(admin, 3)
  const res = await submitLead({ serviceId: 1, name: 'Rahul Sharma' })
  lead = res.data.lead
  const rows = await prisma.leadAssignment.findMany({ where: { leadId: lead.id } })
  a2 = rows.find((r) => r.providerId === 2)
  a3 = rows.find((r) => r.providerId === 3)
})
after(() => prisma.$disconnect())

test('a provider reports its own lead once; a reason is required', async () => {
  assert.equal((await p2.post(`/api/assignments/${a2.id}/dispute`, { reason: 'made-up' })).status, 400)
  assert.equal((await p2.post(`/api/assignments/${a2.id}/dispute`, { reason: 'other', note: 'bad' })).status, 400)
  const res = await p2.post(`/api/assignments/${a2.id}/dispute`, { reason: 'wrong_number', note: 'Rings out, then a stranger answered.' })
  assert.equal(res.status, 201)
  assert.equal((await p2.post(`/api/assignments/${a2.id}/dispute`, { reason: 'spam' })).status, 409)
  // It shows on the provider's own lead
  const mine = (await p2.get('/api/providers')).data[0].leads[0]
  assert.equal(mine.dispute.status, 'open')
})

test('accepting a report credits the provider exactly once, even on a double click', async () => {
  const dispute = await prisma.dispute.findFirst({ where: { assignmentId: a2.id } })
  const before = (await prisma.provider.findUnique({ where: { id: 2 } })).credits
  const [first, second] = await Promise.all([
    admin.patch(`/api/admin/disputes/${dispute.id}`, { decision: 'accept', adminNote: 'Checked the number.' }),
    admin.patch(`/api/admin/disputes/${dispute.id}`, { decision: 'accept' }),
  ])
  assert.deepEqual([first.status, second.status].sort(), [200, 409])
  assert.equal((await prisma.provider.findUnique({ where: { id: 2 } })).credits, before + 1)
  assert.equal((await admin.patch(`/api/admin/disputes/${dispute.id}`, { decision: 'reject' })).status, 409)
  const row = await prisma.dispute.findUnique({ where: { id: dispute.id } })
  assert.equal(row.status, 'accepted')
  assert.ok(row.resolvedById)
  assert.equal((await p2.get('/api/providers')).data[0].credits, before + 1)
})

test('the credit buys a lead once the cycle quota is used up', async () => {
  // Provider 2 has no quota left this cycle, and one credit
  await admin.patch('/api/admin/providers/2', { monthlyQuota: 1 }) // it already holds one lead
  const res = await submitLead({ serviceId: 1 })
  assert.equal(res.status, 201)
  assert.ok(res.data.assignedProviders.some((p) => p.id === 2))
  const row = await prisma.leadAssignment.findFirst({ where: { leadId: res.data.lead.id, providerId: 2 } })
  assert.equal(row.creditSpent, true)
  assert.equal((await prisma.provider.findUnique({ where: { id: 2 } })).credits, 0)
  // Out of quota and out of credits: the next lead passes it by
  const next = await submitLead({ serviceId: 1 })
  assert.ok(!next.data.assignedProviders.some((p) => p.id === 2))
})

test('a rejected report credits nothing', async () => {
  await p3.post(`/api/assignments/${a3.id}/dispute`, { reason: 'duplicate' })
  const dispute = await prisma.dispute.findFirst({ where: { assignmentId: a3.id } })
  const res = await admin.patch(`/api/admin/disputes/${dispute.id}`, { decision: 'reject', adminNote: 'Not a duplicate.' })
  assert.equal(res.status, 200)
  assert.equal(res.data.credited, 0)
  assert.equal((await prisma.provider.findUnique({ where: { id: 3 } })).credits, 0)
})

test('a lead marked Won, or older than the window, cannot be reported', async () => {
  const fresh = await submitLead({ serviceId: 2 })
  const rows = await prisma.leadAssignment.findMany({ where: { leadId: fresh.data.lead.id }, orderBy: { providerId: 'asc' } })
  const p5 = await providerLogin(admin, 5)
  const p6 = await providerLogin(admin, 6)
  await p5.patch(`/api/assignments/${rows[0].id}`, { status: 'won' })
  assert.equal((await p5.post(`/api/assignments/${rows[0].id}/dispute`, { reason: 'spam' })).status, 409)
  await prisma.leadAssignment.update({ where: { id: rows[1].id }, data: { assignedAt: new Date(Date.now() - 15 * 86400000) } })
  assert.equal((await p6.post(`/api/assignments/${rows[1].id}/dispute`, { reason: 'spam' })).status, 409)
})

test('a review needs the reference and the phone, an assigned provider, and a job marked Won', async () => {
  const review = (body) => client().post('/api/reviews', { reference: lead.reference, phone: lead.phone, providerId: 3, rating: 5, comment: 'Quick and tidy.', ...body })
  // Provider 3 has not marked the job Won yet
  assert.equal((await review({})).status, 403)
  await p3.patch(`/api/assignments/${a3.id}`, { status: 'won' })

  assert.equal((await review({ phone: '9000000001' })).status, 404) // a stranger without the phone
  assert.equal((await review({ reference: 'PW-999999' })).status, 404)
  assert.equal((await review({ providerId: 8 })).status, 404) // never assigned to this lead
  assert.equal((await review({ providerId: 2 })).status, 403) // assigned, but did not win it
  assert.equal((await review({ rating: 6 })).status, 400)
  assert.equal((await review({ rating: 4.5 })).status, 400)
  assert.equal(await prisma.review.count(), 0)

  const ok = await review({})
  assert.equal(ok.status, 201)
  assert.equal((await review({ rating: 1 })).status, 409) // one review per job
  assert.equal(await prisma.review.count(), 1)
})

test('the review appears on the public profile with a shortened name, and the lookup offers it once', async () => {
  const page = await client().get('/providers/3')
  assert.equal(page.status, 200)
  assert.match(page.text, /Quick and tidy\./)
  assert.match(page.text, /Rahul S\./)
  assert.ok(!page.text.includes('Rahul Sharma'))
  assert.ok(!page.text.includes(lead.phone))

  const lookup = await client().post('/api/leads/lookup', { reference: lead.reference, phone: lead.phone })
  const row = lookup.data.providers.find((p) => p.id === 3)
  assert.deepEqual([row.canReview, row.reviewed], [false, true])
})

test('an admin can hide a review; a hidden one leaves the profile', async () => {
  const review = await prisma.review.findFirst()
  assert.equal((await p3.patch(`/api/admin/reviews/${review.id}`, { hidden: true })).status, 403)
  assert.equal((await admin.patch(`/api/admin/reviews/${review.id}`, { hidden: true })).status, 200)
  const page = await client().get('/providers/3')
  assert.ok(!page.text.includes('Quick and tidy.'))
})

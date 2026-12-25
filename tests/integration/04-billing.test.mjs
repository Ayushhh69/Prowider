// Billing tied to quota: plans, top-ups, hosted checkout, signed webhooks, idempotency.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { client, fakes, loginAdmin, prisma, providerLogin, razorpaySignature, reseed, submitLead } from './_helpers.mjs'

let admin, p2, plans

before(async () => {
  await reseed()
  admin = await loginAdmin()
  p2 = await providerLogin(admin, 2)
  plans = Object.fromEntries((await prisma.plan.findMany()).map((p) => [p.code, p]))
})
after(() => prisma.$disconnect())

function paidEvent(linkId, amount, overrides = {}) {
  return JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: linkId, status: 'paid', amount, amount_paid: amount, currency: 'INR', ...overrides } } } })
}
const webhook = (raw, headers = {}) => client().req('POST', '/api/webhook/razorpay', raw, { 'Content-Type': 'application/json', ...headers })

test('seeded plans are labelled as examples until the owner sets a price', async () => {
  const { data } = await admin.get('/api/admin/plans')
  assert.equal(data.plans.length, 4)
  assert.ok(data.plans.every((p) => p.isExample))
  const edited = await admin.patch(`/api/admin/plans/${plans.starter.id}`, { priceMinor: 120000 })
  assert.equal(edited.data.isExample, false)
  assert.equal(edited.data.priceMinor, 120000)
  plans.starter = edited.data
})

test('checkout creates a pending payment and returns the hosted page; nothing is granted yet', async () => {
  const res = await p2.post('/api/billing/checkout', { planId: plans.growth.id })
  assert.equal(res.status, 200)
  assert.match(res.data.url, /^http:\/\/127\.0\.0\.1:5326\/pay\/plink_/)
  const payment = await prisma.payment.findUnique({ where: { id: res.data.paymentId } })
  assert.equal(payment.status, 'pending')
  assert.equal(payment.amountMinor, plans.growth.priceMinor)
  const link = (await fakes('GET', '/_links')).at(-1)
  assert.equal(link.amount, plans.growth.priceMinor)
  assert.equal(link.currency, 'INR')
  assert.equal(link.auth, `Basic ${Buffer.from('rzp_test_localfake:local-fake-secret').toString('base64')}`)
  const provider = await prisma.provider.findUnique({ where: { id: 2 } })
  assert.equal(provider.planId, null)
  assert.equal(provider.monthlyQuota, 10)
})

test('a webhook with a bad or missing signature is refused and changes nothing', async () => {
  const payment = await prisma.payment.findFirst({ where: { providerId: 2, status: 'pending' } })
  const raw = paidEvent(payment.externalId, payment.amountMinor)
  assert.equal((await webhook(raw)).status, 401)
  assert.equal((await webhook(raw, { 'x-razorpay-signature': 'deadbeef' })).status, 401)
  // A signature made for different bytes
  assert.equal((await webhook(raw, { 'x-razorpay-signature': razorpaySignature(raw + ' ') })).status, 401)
  assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'pending')
})

test('a signed "paid" event starts the plan: quota, a new cycle and a paid-through date', async () => {
  const payment = await prisma.payment.findFirst({ where: { providerId: 2, status: 'pending' } })
  const raw = paidEvent(payment.externalId, payment.amountMinor)
  const res = await webhook(raw, { 'x-razorpay-signature': razorpaySignature(raw), 'x-razorpay-event-id': 'evt_test_1' })
  assert.equal(res.status, 200)
  assert.equal(res.data.status, 'applied')

  const provider = await prisma.provider.findUnique({ where: { id: 2 } })
  assert.equal(provider.planId, plans.growth.id)
  assert.equal(provider.monthlyQuota, 30)
  assert.ok(Date.now() - provider.cycleAnchor.getTime() < 10_000)
  const days = (provider.paidThrough - provider.cycleAnchor) / 86400000
  assert.ok(days >= 28 && days <= 31)
  assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'paid')
})

test('the same event delivered again, with or without its event id, is applied once', async () => {
  const payment = await prisma.payment.findFirst({ where: { providerId: 2, status: 'paid' } })
  const before = await prisma.provider.findUnique({ where: { id: 2 } })
  const raw = paidEvent(payment.externalId, payment.amountMinor)
  const sig = { 'x-razorpay-signature': razorpaySignature(raw) }
  const sameId = await webhook(raw, { ...sig, 'x-razorpay-event-id': 'evt_test_1' })
  const newId = await webhook(raw, { ...sig, 'x-razorpay-event-id': 'evt_test_2' })
  const noId = await webhook(raw, sig)
  assert.deepEqual([sameId.status, newId.status, noId.status], [200, 200, 200])
  assert.deepEqual([sameId.data.status, newId.data.status, noId.data.status], ['duplicate', 'duplicate', 'duplicate'])
  const afterwards = await prisma.provider.findUnique({ where: { id: 2 } })
  assert.equal(afterwards.cycleAnchor.getTime(), before.cycleAnchor.getTime())
  assert.equal(afterwards.paidThrough.getTime(), before.paidThrough.getTime())
})

test('a top-up adds credits once, even when five copies of the event arrive together', async () => {
  const checkout = await p2.post('/api/billing/checkout', { planId: plans['topup-5'].id })
  const payment = await prisma.payment.findUnique({ where: { id: checkout.data.paymentId } })
  const raw = paidEvent(payment.externalId, payment.amountMinor)
  const results = await Promise.all(Array.from({ length: 5 }, () => webhook(raw, { 'x-razorpay-signature': razorpaySignature(raw) })))
  assert.ok(results.every((r) => r.status === 200))
  assert.equal(results.filter((r) => r.data.status === 'applied').length, 1)
  assert.equal((await prisma.provider.findUnique({ where: { id: 2 } })).credits, 5)
})

test('a "paid" event for less than the price, or for an unknown link, grants nothing', async () => {
  const p3 = await providerLogin(admin, 3)
  const checkout = await p3.post('/api/billing/checkout', { planId: plans.pro.id })
  const payment = await prisma.payment.findUnique({ where: { id: checkout.data.paymentId } })
  const short = paidEvent(payment.externalId, 100)
  const res = await webhook(short, { 'x-razorpay-signature': razorpaySignature(short) })
  assert.equal(res.data.status, 'ignored')
  const unknown = paidEvent('plink_does_not_exist', 999999)
  assert.equal((await webhook(unknown, { 'x-razorpay-signature': razorpaySignature(unknown) })).data.status, 'ignored')
  const provider = await prisma.provider.findUnique({ where: { id: 3 } })
  assert.equal(provider.planId, null)
  assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'pending')
})

test('when the payment provider is down, checkout says so and the payment is marked failed', async () => {
  await fakes('POST', '/_control', { failRazorpay: true })
  try {
    const res = await p2.post('/api/billing/checkout', { planId: plans.pro.id })
    assert.equal(res.status, 502)
    assert.match(res.data.error, /Nothing was charged/)
    assert.equal((await prisma.payment.findFirst({ where: { providerId: 2 }, orderBy: { id: 'desc' } })).status, 'failed')
  } finally {
    await fakes('POST', '/_control', { failRazorpay: false })
  }
})

test('an admin assigns a plan by hand: quota changes, a cycle starts, no payment is invented', async () => {
  const paymentsBefore = await prisma.payment.count()
  const res = await admin.patch('/api/admin/providers/4', { planId: plans.pro.id })
  assert.equal(res.status, 200)
  const provider = await prisma.provider.findUnique({ where: { id: 4 } })
  assert.equal(provider.monthlyQuota, 100)
  assert.equal(provider.paidThrough, null)
  assert.ok(provider.cycleAnchor)
  assert.equal(await prisma.payment.count(), paymentsBefore)
  // A top-up pack is not a plan a provider can be "on"
  assert.equal((await admin.patch('/api/admin/providers/4', { planId: plans['topup-5'].id })).status, 404)
  // Taking the plan away returns the base quota
  await admin.patch('/api/admin/providers/4', { planId: null })
  assert.equal((await prisma.provider.findUnique({ where: { id: 4 } })).monthlyQuota, 10)
})

test('a payment recorded by hand is applied like an online one and counts as revenue', async () => {
  const res = await admin.post('/api/admin/payments', { providerId: 6, planId: plans.starter.id, note: 'bank transfer' })
  assert.equal(res.status, 201)
  const provider = await prisma.provider.findUnique({ where: { id: 6 } })
  assert.equal(provider.planId, plans.starter.id)
  assert.ok(provider.paidThrough)

  const overview = (await admin.get('/api/admin/overview')).data
  const paid = await prisma.payment.aggregate({ where: { status: 'paid' }, _sum: { amountMinor: true }, _count: true })
  assert.equal(overview.revenue.total, paid._sum.amountMinor)
  assert.equal(overview.revenue.payments, paid._count)
  // growth (249900) + top-up (59900) + starter at its edited price (120000); pending and failed ones are not revenue
  assert.equal(overview.revenue.total, 249900 + 59900 + 120000)
})

test('a lapsed paid plan falls back to the base quota until it is renewed', async () => {
  await prisma.provider.update({ where: { id: 2 }, data: { paidThrough: new Date(Date.now() - 1000) } })
  const lapsed = (await p2.get('/api/account')).data
  assert.equal(lapsed.quota.planLapsed, true)
  assert.equal(lapsed.quota.monthlyQuota, 10)
  // Renewing through checkout restores it
  const checkout = await p2.post('/api/billing/checkout', { planId: plans.growth.id })
  const payment = await prisma.payment.findUnique({ where: { id: checkout.data.paymentId } })
  const raw = paidEvent(payment.externalId, payment.amountMinor)
  await webhook(raw, { 'x-razorpay-signature': razorpaySignature(raw) })
  const renewed = (await p2.get('/api/account')).data
  assert.equal(renewed.quota.planLapsed, false)
  assert.equal(renewed.quota.monthlyQuota, 30)
})

test('the billing cycle replaces the manual reset: leads from before the cycle started do not count', async () => {
  // Provider 5 received 2 leads "last cycle", then its cycle rolled over
  const made = await Promise.all([submitLead({ serviceId: 2 }), submitLead({ serviceId: 2 })])
  assert.ok(made.every((r) => r.status === 201))
  const before = (await admin.get('/api/admin/providers')).data.providers.find((p) => p.id === 5)
  assert.equal(before.quotaUsed, 2)
  await prisma.provider.update({ where: { id: 5 }, data: { cycleAnchor: new Date() } })
  const afterwards = (await admin.get('/api/admin/providers')).data.providers.find((p) => p.id === 5)
  assert.equal(afterwards.quotaUsed, 0)
  assert.equal(afterwards.totalLeads, 2)
})

test('the quota-reset webhook is idempotent and restores each provider to its plan, not a fixed 10', async () => {
  await prisma.provider.update({ where: { id: 6 }, data: { monthlyQuota: 3 } }) // drifted from its Starter plan
  await prisma.provider.update({ where: { id: 8 }, data: { monthlyQuota: 3 } }) // no plan
  const call = () => client().post('/api/webhook/reset-quota', { idempotency_key: 'billing-reset-1' }, { 'x-webhook-secret': process.env.WEBHOOK_SECRET })
  const results = await Promise.all([call(), call(), call(), call(), call()])
  assert.ok(results.every((r) => r.status === 200))
  assert.equal(results.filter((r) => r.data.duplicate === false).length, 1)
  assert.equal(await prisma.webhookEvent.count({ where: { idempotencyKey: 'billing-reset-1' } }), 1)
  assert.equal((await prisma.provider.findUnique({ where: { id: 6 } })).monthlyQuota, 10) // Starter: 10
  assert.equal((await prisma.provider.findUnique({ where: { id: 2 } })).monthlyQuota, 30) // Growth: 30, not 10
  assert.equal((await prisma.provider.findUnique({ where: { id: 8 } })).monthlyQuota, 10) // base
})

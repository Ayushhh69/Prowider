// Lead delivery: email over SMTP, SMS over the HTTP adapter, every attempt recorded,
// and a delivery failure never fails the lead.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { eventually, fakes, loginAdmin, prisma, providerLogin, reseed, submitLead } from './_helpers.mjs'

let admin

before(async () => {
  await reseed()
  admin = await loginAdmin()
})
after(() => prisma.$disconnect())

test('each assigned provider is emailed the lead the moment it is assigned', async () => {
  const p2 = await providerLogin(admin, 2) // its login email is where leads go
  await admin.patch('/api/admin/providers/3', { contactEmail: 'leads-p3@example.test' })

  const res = await submitLead({ serviceId: 1, name: 'Meera Nair', description: 'Bathroom tiles need regrouting, about four square metres.' })
  assert.equal(res.status, 201)
  const leadId = res.data.lead.id

  const rows = await eventually(async () => {
    const found = await prisma.notification.findMany({ where: { leadId, channel: 'email' }, orderBy: { providerId: 'asc' } })
    return found.length === 3 ? found : null
  })
  // Provider 1 has no address at all: recorded as skipped, not as sent
  assert.deepEqual(rows.map((r) => [r.providerId, r.status]), [[1, 'skipped'], [2, 'sent'], [3, 'sent']])
  assert.match(rows[0].detail, /no email/i)

  const mail = (await fakes('GET', '/_mail')).filter((m) => m.data.includes(res.data.lead.reference))
  assert.deepEqual(mail.map((m) => m.to[0]).sort(), ['leads-p3@example.test', p2.email].sort())
  const body = mail[0].data
  assert.match(body, /Meera Nair/)
  assert.ok(body.includes(res.data.lead.phone))
  assert.match(body, /regrouting/)
})

test('SMS goes through the HTTP adapter, with the configured auth header, to providers that have a phone', async () => {
  await admin.patch('/api/admin/providers/5', { contactPhone: '9811100005' })
  const res = await submitLead({ serviceId: 2 }) // 5, 6, 7
  const leadId = res.data.lead.id
  const rows = await eventually(async () => {
    const found = await prisma.notification.findMany({ where: { leadId, channel: 'sms' }, orderBy: { providerId: 'asc' } })
    return found.length === 3 ? found : null
  })
  assert.deepEqual(rows.map((r) => [r.providerId, r.status]), [[5, 'sent'], [6, 'skipped'], [7, 'skipped']])
  const sms = (await fakes('GET', '/_sms')).filter((m) => m.to === '9811100005')
  assert.equal(sms.length, 1)
  assert.equal(sms[0].auth, 'Bearer local-fake-token')
  assert.ok(sms[0].text.includes(res.data.lead.reference))
  // WhatsApp is not configured in this environment: nothing is attempted and nothing is claimed
  assert.equal(await prisma.notification.count({ where: { leadId, channel: 'whatsapp' } }), 0)
  assert.equal((await fakes('GET', '/_whatsapp')).length, 0)
})

test('a refused email is recorded as failed, and the lead is still created and assigned', async () => {
  await admin.patch('/api/admin/providers/6', { contactEmail: 'leads-p6@example.test' })
  await fakes('POST', '/_control', { failSmtp: true, failSms: false })
  try {
    const res = await submitLead({ serviceId: 2 })
    assert.equal(res.status, 201)
    assert.equal(res.data.assignedProviders.length, 3)
    const row = await eventually(() => prisma.notification.findFirst({ where: { leadId: res.data.lead.id, channel: 'email', providerId: 6 } }))
    assert.equal(row.status, 'failed')
    assert.ok(row.detail.length > 0)
    assert.equal(await prisma.leadAssignment.count({ where: { leadId: res.data.lead.id } }), 3)
  } finally {
    await fakes('POST', '/_control', { failSmtp: false })
  }
})

test('a failing SMS gateway is recorded as failed and the lead is unaffected', async () => {
  await fakes('POST', '/_control', { failSms: true })
  let res
  try {
    // Verify the phone first while SMS works, then fail the gateway for the delivery
    await fakes('POST', '/_control', { failSms: false })
    const { client, freshPhone, verifyPhone } = await import('./_helpers.mjs')
    const c = client()
    const phone = freshPhone()
    const token = await verifyPhone(c, phone)
    await fakes('POST', '/_control', { failSms: true })
    res = await c.post('/api/leads', { name: 'Asha Rao', city: 'Pune', serviceId: 2, description: 'Garden wall needs repointing along the back.', phone, phoneToken: token })
    assert.equal(res.status, 201)
    const row = await eventually(() => prisma.notification.findFirst({ where: { leadId: res.data.lead.id, channel: 'sms', providerId: 5 } }))
    assert.equal(row.status, 'failed')
  } finally {
    await fakes('POST', '/_control', { failSms: false })
  }
})

test('the operator sees the failures, counted from the database', async () => {
  const overview = (await admin.get('/api/admin/overview')).data
  const inDb = await prisma.notification.groupBy({ by: ['status'], _count: { _all: true } })
  const count = (s) => inDb.find((r) => r.status === s)?._count._all ?? 0
  assert.equal(overview.notifications.failed, count('failed'))
  assert.equal(overview.notifications.sent, count('sent'))
  assert.equal(overview.notifications.skipped, count('skipped'))
  assert.ok(overview.notifications.failed >= 2)
  assert.ok(overview.notifications.recentProblems.some((n) => n.status === 'failed' && n.channel === 'email'))
  assert.deepEqual([overview.setup.email, overview.setup.sms, overview.setup.whatsapp], [true, true, false])
})

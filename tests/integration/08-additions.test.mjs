// The marketplace additions: provider applications, password reset by email,
// timing and budget on a request, private notes and follow-ups, the response badge.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { client, eventually, fakes, login, loginAdmin, prisma, providerLogin, reseed, submitLead } from './_helpers.mjs'

let admin

before(async () => {
  await reseed()
  admin = await loginAdmin()
})
after(() => prisma.$disconnect())

const APPLICATION = { name: 'Bright Electricals', email: 'bright@example.test', password: 'bright-password-1', phone: '9822200011', city: 'Pune', about: 'Family firm, wiring and repairs since 2009.', serviceIds: [2] }

test('an application creates a pending provider that can sign in but receives no leads', async () => {
  const bad = await client().post('/api/apply', { ...APPLICATION, email: 'nope', password: 'short' })
  assert.equal(bad.status, 400)
  assert.ok(bad.data.fields.email && bad.data.fields.password)

  const res = await client().post('/api/apply', APPLICATION)
  assert.equal(res.status, 201)
  assert.equal(res.data.status, 'pending')
  assert.equal((await client().post('/api/apply', APPLICATION)).status, 409) // the email is taken

  const applicant = await login(APPLICATION.email, APPLICATION.password)
  const mine = (await applicant.get('/api/providers')).data
  assert.equal(mine[0].status, 'pending')
  // Not on the public directory, and skipped by allocation
  assert.ok(!(await client().get('/providers')).text.includes('Bright Electricals'))
  assert.equal((await client().get(`/providers/${res.data.id}`)).status, 404)
  for (let i = 0; i < 4; i++) {
    const lead = await submitLead({ serviceId: 2 })
    assert.ok(!lead.data.assignedProviders.some((p) => p.id === res.data.id))
  }
})

test('an applicant cannot approve itself; an admin approves and leads start', async () => {
  const provider = await prisma.provider.findFirst({ where: { name: 'Bright Electricals' } })
  const applicant = await login(APPLICATION.email, APPLICATION.password)
  assert.equal((await applicant.patch(`/api/admin/providers/${provider.id}`, { status: 'active' })).status, 403)
  assert.equal((await applicant.patch('/api/account', { status: 'active', paused: false })).status, 200)
  assert.equal((await prisma.provider.findUnique({ where: { id: provider.id } })).status, 'pending') // the account route ignores status

  assert.equal((await admin.get('/api/admin/overview')).data.totals.pendingProviders, 1)
  assert.equal((await admin.patch(`/api/admin/providers/${provider.id}`, { status: 'active' })).status, 200)
  const seen = new Set()
  for (let i = 0; i < 4; i++) for (const p of (await submitLead({ serviceId: 2 })).data.assignedProviders) seen.add(p.id)
  assert.ok(seen.has(provider.id))
  assert.match((await client().get('/providers')).text, /Bright Electricals/)
})

test('password reset: a link is emailed, works once, and signs old sessions out', async () => {
  const before = await login(APPLICATION.email, APPLICATION.password)
  const asked = await client().post('/api/auth/forgot', { email: APPLICATION.email })
  assert.equal(asked.status, 200)
  // An unknown address gets the same answer and no email
  const unknown = await client().post('/api/auth/forgot', { email: 'nobody@example.test' })
  assert.deepEqual(unknown.data, asked.data)

  const mail = await eventually(async () => (await fakes('GET', '/_mail')).find((m) => m.to[0] === APPLICATION.email && /reset-password/.test(m.data)))
  assert.ok(!(await fakes('GET', '/_mail')).some((m) => m.to[0] === 'nobody@example.test'))
  // Quoted-printable soft breaks and =3D are part of the mail encoding, not the link
  const text = mail.data.replace(/=\r?\n/g, '').replace(/=3D/g, '=')
  const token = decodeURIComponent(/reset-password\?token=([^\s]+)/.exec(text)[1])

  assert.equal((await client().post('/api/auth/reset', { token, password: 'short' })).status, 400)
  assert.equal((await client().post('/api/auth/reset', { token: token.slice(0, -4) + 'AAAA', password: 'a-brand-new-password' })).status, 400)
  assert.equal((await client().post('/api/auth/reset', { token, password: 'a-brand-new-password' })).status, 200)
  assert.equal((await client().post('/api/auth/reset', { token, password: 'another-new-password' })).status, 400) // used

  assert.equal((await before.get('/api/auth/me')).status, 401)
  assert.equal((await client().post('/api/auth/login', { email: APPLICATION.email, password: APPLICATION.password })).status, 401)
  assert.equal((await client().post('/api/auth/login', { email: APPLICATION.email, password: 'a-brand-new-password' })).status, 200)
})

test('reset requests are limited per email', async () => {
  const statuses = []
  for (let i = 0; i < 4; i++) statuses.push((await client().post('/api/auth/forgot', { email: 'limit-me@example.test' })).status)
  assert.deepEqual(statuses, [200, 200, 200, 429])
})

test('timing and budget travel with the lead to the provider and the export; unknown values are dropped', async () => {
  const p2 = await providerLogin(admin, 2)
  const res = await submitLead({ serviceId: 1, urgency: 'urgent', budget: 'high', pincode: '411001' })
  assert.equal(res.status, 201)
  const lead = (await p2.get('/api/providers')).data[0].leads.find((l) => l.id === res.data.lead.id)
  assert.deepEqual([lead.urgency, lead.budget, lead.pincode, lead.phoneVerified], ['urgent', 'high', '411001', true])
  assert.match((await p2.get('/api/leads/export')).text, /Urgent: within 48 hours/)

  const odd = await submitLead({ serviceId: 1, urgency: '<script>', budget: 'enormous' })
  const stored = await prisma.lead.findUnique({ where: { id: odd.data.lead.id } })
  assert.deepEqual([stored.urgency, stored.budget], ['', ''])
})

test('a private note and follow-up date belong to the provider that wrote them', async () => {
  const res = await submitLead({ serviceId: 1 })
  const rows = await prisma.leadAssignment.findMany({ where: { leadId: res.data.lead.id } })
  // Provider 1 is mandatory for service 1; the other holder comes from the rotation
  const a2 = rows.find((r) => r.providerId === 1)
  const p2 = await providerLogin(admin, 1)
  const p3 = await providerLogin(admin, rows.find((r) => r.providerId !== 1).providerId)

  const saved = await p2.patch(`/api/assignments/${a2.id}`, { note: 'Call back after 6pm, wants a quote for two taps.', followUpAt: '2027-01-05' })
  assert.equal(saved.status, 200)
  assert.equal(saved.data.note, 'Call back after 6pm, wants a quote for two taps.')
  assert.equal((await p2.patch(`/api/assignments/${a2.id}`, { followUpAt: 'not a date' })).status, 400)
  assert.equal((await p3.patch(`/api/assignments/${a2.id}`, { note: 'peeking' })).status, 404)

  // The other provider holds the same lead and sees none of the note
  const theirs = await p3.get('/api/providers')
  assert.ok(!theirs.text.includes('wants a quote for two taps'))
  // Nor does the customer, nor the admin's export
  const lookup = await client().post('/api/leads/lookup', { reference: res.data.lead.reference, phone: res.data.lead.phone })
  assert.ok(!lookup.text.includes('two taps'))
  assert.ok(!(await admin.get('/api/leads/export')).text.includes('two taps'))
  assert.match((await p2.get('/api/leads/export')).text, /two taps/)
  // Saving a note is not a response: the status and the response time are untouched
  const row = await prisma.leadAssignment.findUnique({ where: { id: a2.id } })
  assert.deepEqual([row.status, row.firstResponseAt], ['new', null])
})

test('the "responds within an hour" badge needs three answered leads', async () => {
  const p4 = await providerLogin(admin, 4)
  const page = () => client().get('/providers/4').then((r) => r.text)
  const ids = []
  for (let i = 0; i < 3; i++) {
    const res = await submitLead({ serviceId: 3 }) // provider 4 is mandatory for service 3
    ids.push((await prisma.leadAssignment.findFirst({ where: { leadId: res.data.lead.id, providerId: 4 } })).id)
  }
  await p4.patch(`/api/assignments/${ids[0]}`, { status: 'contacted' })
  await p4.patch(`/api/assignments/${ids[1]}`, { status: 'contacted' })
  assert.ok(!(await page()).includes('Usually responds'))
  await p4.patch(`/api/assignments/${ids[2]}`, { status: 'contacted' })
  assert.match(await page(), /Usually responds within an hour/)
})

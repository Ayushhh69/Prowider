// Lead quality: phone verification, screening, duplicates, rate limits.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { client, fakes, freshPhone, lastSmsCode, prisma, reseed, submitLead, verifyPhone } from './_helpers.mjs'

before(reseed)
after(() => prisma.$disconnect())

const LEAD = { name: 'Asha Rao', city: 'Pune', serviceId: 1, description: 'The kitchen tap is leaking and needs replacing this week.' }

test('a lead without a verified phone is refused and nothing is saved', async () => {
  const phone = freshPhone()
  const res = await client().post('/api/leads', { ...LEAD, phone })
  assert.equal(res.status, 403)
  assert.equal(res.data.needsVerification, true)
  assert.equal(await prisma.lead.count({ where: { phone } }), 0)
})

test('the code goes out by SMS, is not in the response, and proves only its own phone', async () => {
  const c = client()
  const phone = freshPhone()
  const asked = await c.post('/api/otp/request', { phone })
  assert.equal(asked.status, 200)
  assert.equal(asked.data.mode, 'sms')
  assert.equal(asked.data.devCode, undefined)
  const code = await lastSmsCode(phone)
  assert.ok(!asked.text.includes(code))
  // Stored hashed, not in the clear
  const row = await prisma.otpCode.findFirst({ where: { phone } })
  assert.notEqual(row.codeHash, code)
  assert.ok(!row.codeHash.includes(code))

  const { data } = await c.post('/api/otp/verify', { phone, code })
  assert.ok(data.token)
  // The proof for this phone does not open another number
  const other = await c.post('/api/leads', { ...LEAD, phone: freshPhone(), phoneToken: data.token })
  assert.equal(other.status, 403)
  const mine = await c.post('/api/leads', { ...LEAD, phone, phoneToken: data.token })
  assert.equal(mine.status, 201)
  assert.equal((await prisma.lead.findFirst({ where: { phone } })).phoneVerified, true)
})

test('a code works once, and a wrong code is counted: five tries, then a new code is needed', async () => {
  const c = client()
  const phone = freshPhone()
  await c.post('/api/otp/request', { phone })
  const code = await lastSmsCode(phone)
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/otp/verify', { phone, code: wrong })).status, 400)
  // The right code no longer helps: the tries are used up
  assert.equal((await c.post('/api/otp/verify', { phone, code })).status, 429)

  const phone2 = freshPhone()
  await c.post('/api/otp/request', { phone: phone2 })
  const code2 = await lastSmsCode(phone2)
  assert.equal((await c.post('/api/otp/verify', { phone: phone2, code: code2 })).status, 200)
  assert.equal((await c.post('/api/otp/verify', { phone: phone2, code: code2 })).status, 400) // used
})

test('asking for a new code retires the old one', async () => {
  const c = client()
  const phone = freshPhone()
  await c.post('/api/otp/request', { phone })
  const first = await lastSmsCode(phone)
  await c.post('/api/otp/request', { phone })
  const second = await lastSmsCode(phone)
  if (first !== second) assert.equal((await c.post('/api/otp/verify', { phone, code: first })).status, 400)
  assert.equal((await c.post('/api/otp/verify', { phone, code: second })).status, 200)
})

test('OTP requests are limited per phone: the fourth in 15 minutes is refused with Retry-After', async () => {
  const phone = freshPhone()
  for (let i = 0; i < 3; i++) assert.equal((await client().post('/api/otp/request', { phone })).status, 200)
  const res = await client().post('/api/otp/request', { phone })
  assert.equal(res.status, 429)
  assert.ok(Number(res.headers.get('retry-after')) > 0)
  assert.equal((await fakes('GET', '/_sms')).filter((m) => m.to === phone).length, 3) // no fourth SMS
})

test('OTP requests are limited per address', async () => {
  const c = client()
  const statuses = []
  for (let i = 0; i < 11; i++) statuses.push((await c.post('/api/otp/request', { phone: freshPhone() })).status)
  assert.deepEqual(statuses, [...Array(10).fill(200), 429])
})

test('when the SMS gateway fails, the customer is told and no code is claimed as sent', async () => {
  await fakes('POST', '/_control', { failSms: true })
  try {
    const phone = freshPhone()
    const res = await client().post('/api/otp/request', { phone })
    assert.equal(res.status, 502)
    const attempt = await prisma.notification.findFirst({ where: { recipient: phone, kind: 'otp' } })
    assert.equal(attempt.status, 'failed')
    assert.match(attempt.detail, /500/)
  } finally {
    await fakes('POST', '/_control', { failSms: false })
  }
})

test('the request form endpoint is limited per address', async () => {
  const c = client()
  const statuses = []
  for (let i = 0; i < 11; i++) statuses.push((await c.post('/api/leads', { ...LEAD, phone: freshPhone() })).status)
  // Ten are counted (and refused for the missing phone proof); the eleventh is rate limited
  assert.deepEqual(statuses, [...Array(10).fill(403), 429])
})

test('the enquiry lookup is limited per reference, so a phone number cannot be guessed', async () => {
  const made = await submitLead()
  const ref = made.data.lead.reference
  const statuses = []
  for (let i = 0; i < 9; i++) statuses.push((await client().post('/api/leads/lookup', { reference: ref, phone: `90000000${String(i).padStart(2, '0')}` })).status)
  assert.deepEqual(statuses, [...Array(8).fill(404), 429])
  // Even the right phone waits now
  assert.equal((await client().post('/api/leads/lookup', { reference: ref, phone: made.data.lead.phone })).status, 429)
})

test('the lookup answers the same for a wrong reference and a wrong phone', async () => {
  const made = await submitLead()
  const a = await client().post('/api/leads/lookup', { reference: made.data.lead.reference, phone: '9000000000' })
  const b = await client().post('/api/leads/lookup', { reference: 'PW-999999', phone: made.data.lead.phone })
  assert.equal(a.status, 404)
  assert.deepEqual(a.data, b.data)
  const ok = await client().post('/api/leads/lookup', { reference: made.data.lead.reference, phone: made.data.lead.phone })
  assert.equal(ok.status, 200)
  assert.equal(ok.data.providers.length, 3)
})

test('the same phone and service inside the waiting period is a duplicate; another service is fine', async () => {
  const c = client()
  const phone = freshPhone()
  const token = await verifyPhone(c, phone)
  assert.equal((await c.post('/api/leads', { ...LEAD, phone, phoneToken: token })).status, 201)
  const again = await c.post('/api/leads', { ...LEAD, phone, phoneToken: token })
  assert.equal(again.status, 409)
  assert.equal((await c.post('/api/leads', { ...LEAD, serviceId: 2, phone, phoneToken: token })).status, 201)
  assert.equal(await prisma.lead.count({ where: { phone } }), 2)
  // Written with spaces and dashes it is still the same number
  const spaced = await c.post('/api/leads', { ...LEAD, phone: `${phone.slice(0, 5)} ${phone.slice(5)}`, phoneToken: token })
  assert.equal(spaced.status, 409)
})

test('after the waiting period the same customer can ask again', async () => {
  const c = client()
  const phone = freshPhone()
  const token = await verifyPhone(c, phone)
  assert.equal((await c.post('/api/leads', { ...LEAD, phone, phoneToken: token })).status, 201)
  // Age the first lead past the 30-day window
  await prisma.lead.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) } })
  assert.equal((await c.post('/api/leads', { ...LEAD, phone, phoneToken: token })).status, 201)
})

test('spam: a filled honeypot or a wall of links is rejected; a doubtful lead passes with flags', async () => {
  const bot = await submitLead({ website: 'http://spam.example' })
  assert.equal(bot.status, 422)
  const links = await submitLead({ description: 'cheap deals http://a.example and http://b.example and www.c.example' })
  assert.equal(links.status, 422)

  const flagged = await submitLead({ description: 'fix tap' })
  assert.equal(flagged.status, 201)
  assert.deepEqual((await prisma.lead.findUnique({ where: { id: flagged.data.lead.id } })).flags, ['very_short'])
})

test('the same wording from a second number is let through but marked', async () => {
  const text = 'Need three bedrooms painted before the end of the month, walls and ceilings.'
  const first = await submitLead({ description: text })
  const second = await submitLead({ description: text.toUpperCase().replace('.', '!') })
  assert.equal(first.status, 201)
  assert.equal(second.status, 201)
  const flags = (await prisma.lead.findUnique({ where: { id: second.data.lead.id } })).flags
  assert.ok(flags.includes('repeated_text'))
})

test('field validation still answers 400 with the field named', async () => {
  const res = await client().post('/api/leads', { ...LEAD, phone: '12' })
  assert.equal(res.status, 400)
  assert.ok(res.data.fields.phone)
  assert.equal((await client().post('/api/leads', { ...LEAD, phone: freshPhone(), pincode: '!' })).status, 400)
  assert.equal((await client().req('POST', '/api/leads', 'not json', { 'Content-Type': 'application/json' })).status, 400)
})

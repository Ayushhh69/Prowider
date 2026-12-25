// Accounts and roles: who can reach what, on every API route.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { ADMIN, client, login, loginAdmin, prisma, providerLogin, reseed, submitLead } from './_helpers.mjs'

let admin, p2, p3, lead

before(async () => {
  await reseed()
  admin = await loginAdmin()
  p2 = await providerLogin(admin, 2)
  p3 = await providerLogin(admin, 3)
  const res = await submitLead({ serviceId: 1 }) // goes to providers 1, 2, 3
  assert.equal(res.status, 201)
  lead = res.data.lead
})
after(() => prisma.$disconnect())

// Every route that needs a session, with a call that would succeed for the right role.
const ADMIN_ONLY = [
  ['GET', '/api/leads'],
  ['GET', '/api/admin/overview'],
  ['GET', '/api/admin/providers'],
  ['POST', '/api/admin/providers', { name: 'X Co', serviceIds: [1] }],
  ['PATCH', '/api/admin/providers/2', { paused: false }],
  ['POST', '/api/admin/providers/8/login', { email: 'p8@example.test', password: 'a-long-password' }],
  ['GET', '/api/admin/disputes'],
  ['PATCH', '/api/admin/disputes/1', { decision: 'reject' }],
  ['GET', '/api/admin/plans'],
  ['POST', '/api/admin/plans', { name: 'Tmp', kind: 'monthly', leads: 5, priceMinor: 100 }],
  ['PATCH', '/api/admin/plans/1', { name: 'Starter' }],
  ['POST', '/api/admin/payments', { providerId: 2, planId: 1 }],
  ['PATCH', '/api/admin/unplaced/1', {}],
  ['PATCH', '/api/admin/reviews/1', { hidden: true }],
  ['GET', '/api/test/status'],
  ['POST', '/api/test/generate-leads', {}],
  ['POST', '/api/test/reset-quota', { idempotency_key: 'role-test' }],
  ['POST', '/api/webhook/reset-quota', { idempotency_key: 'role-test-2' }],
]
const ANY_SESSION = [
  ['GET', '/api/auth/me'],
  ['GET', '/api/providers'],
  ['GET', '/api/events'],
  ['GET', '/api/leads/export'],
  ['POST', '/api/auth/password', { current: 'x', next: 'y' }],
  ['PATCH', '/api/assignments/1', { status: 'contacted' }],
]
const PROVIDER_ONLY = [
  ['GET', '/api/account'],
  ['PATCH', '/api/account', { paused: false }],
  ['POST', '/api/billing/checkout', { planId: 1 }],
  ['POST', '/api/assignments/1/dispute', { reason: 'spam' }],
]

test('without a session every protected route answers 401', async () => {
  const anon = client()
  for (const [method, path, body] of [...ADMIN_ONLY, ...ANY_SESSION, ...PROVIDER_ONLY]) {
    const res = await anon.req(method, path, body)
    assert.equal(res.status, 401, `${method} ${path} answered ${res.status}`)
  }
})

test('a provider gets 403 on every admin route', async () => {
  for (const [method, path, body] of ADMIN_ONLY) {
    const res = await p2.req(method, path, body)
    assert.equal(res.status, 403, `${method} ${path} answered ${res.status}`)
  }
})

test('an admin gets 403 on the provider-only routes', async () => {
  for (const [method, path, body] of PROVIDER_ONLY) {
    const res = await admin.req(method, path, body)
    assert.equal(res.status, 403, `${method} ${path} answered ${res.status}`)
  }
})

test('a forged, tampered or foreign cookie is not a session', async () => {
  const good = p2.cookies.get('pw_session')
  for (const value of ['garbage', good.slice(0, -3) + 'abc', good.split('.')[0] + '.', `${Buffer.from(JSON.stringify({ uid: 1, sv: 1, typ: 'session', exp: 9999999999 })).toString('base64url')}.AAAA`]) {
    const c = client()
    c.cookies.set('pw_session', value)
    assert.equal((await c.get('/api/providers')).status, 401)
  }
})

test('the session cookie is http-only, SameSite=Lax, and Secure in production', async () => {
  const c = client()
  const res = await c.post('/api/auth/login', ADMIN)
  const cookie = res.headers.getSetCookie().find((l) => l.startsWith('pw_session='))
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=lax/i)
  assert.match(cookie, /Secure/i) // the app under test runs with NODE_ENV=production
  assert.ok(!res.text.includes(ADMIN.password))
})

test('wrong password and unknown email get the same 401', async () => {
  const a = await client().post('/api/auth/login', { email: ADMIN.email, password: 'wrong-password-here' })
  const b = await client().post('/api/auth/login', { email: 'nobody@example.test', password: 'wrong-password-here' })
  assert.equal(a.status, 401)
  assert.equal(b.status, 401)
  assert.deepEqual(a.data, b.data)
})

test('a provider sees only its own provider and its own leads, with the full phone number', async () => {
  const res = await p2.get('/api/providers')
  assert.equal(res.status, 200)
  assert.equal(res.data.length, 1)
  assert.equal(res.data[0].id, 2)
  assert.equal(res.data[0].leads.length, 1)
  assert.equal(res.data[0].leads[0].phone, lead.phone)
  // Provider 8 was not assigned this lead and sees nothing
  const p8 = await providerLogin(admin, 8)
  const other = await p8.get('/api/providers')
  assert.deepEqual(other.data.map((p) => [p.id, p.leads.length]), [[8, 0]])
})

test('an admin sees every provider', async () => {
  const res = await admin.get('/api/providers')
  assert.equal(res.data.length, 8)
  assert.deepEqual(res.data.filter((p) => p.leads.length).map((p) => p.id), [1, 2, 3])
})

test('a provider cannot change another provider\'s lead, and learns nothing about it', async () => {
  const assignments = await prisma.leadAssignment.findMany({ where: { leadId: lead.id } })
  const mine = assignments.find((a) => a.providerId === 2)
  const theirs = assignments.find((a) => a.providerId === 3)

  const foreign = await p2.patch(`/api/assignments/${theirs.id}`, { status: 'won' })
  const missing = await p2.patch('/api/assignments/999999', { status: 'won' })
  assert.equal(foreign.status, 404)
  assert.deepEqual(foreign.data, missing.data) // same answer as an id that does not exist
  assert.equal((await prisma.leadAssignment.findUnique({ where: { id: theirs.id } })).status, 'new')

  const own = await p2.patch(`/api/assignments/${mine.id}`, { status: 'contacted' })
  assert.equal(own.status, 200)
  const row = await prisma.leadAssignment.findUnique({ where: { id: mine.id } })
  assert.equal(row.status, 'contacted')
  assert.ok(row.firstResponseAt)

  assert.equal((await p2.post(`/api/assignments/${theirs.id}/dispute`, { reason: 'spam' })).status, 404)
  // An admin can change any assignment
  assert.equal((await admin.patch(`/api/assignments/${theirs.id}`, { status: 'lost' })).status, 200)
})

test('the CSV export is scoped: a provider gets its own rows whatever it asks for', async () => {
  const res = await p2.get('/api/leads/export?provider=3')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /text\/csv/)
  const lines = res.text.trim().split('\r\n')
  assert.equal(lines.length, 2) // header and the one row
  assert.match(lines[1], /Provider 2/)
  assert.ok(!res.text.includes('Provider 3'))
  const all = await admin.get('/api/leads/export')
  assert.equal(all.text.trim().split('\r\n').length, 4)
  const filtered = await admin.get('/api/leads/export?provider=3')
  assert.equal(filtered.text.trim().split('\r\n').length, 2)
})

test('the event stream needs a session and a provider only hears about its own leads', async () => {
  async function open(c) {
    const controller = new AbortController()
    const res = await fetch(`http://localhost:5303/api/events`, { headers: { Cookie: `pw_session=${c.cookies.get('pw_session')}` }, signal: controller.signal })
    assert.equal(res.status, 200)
    const chunks = []
    const reader = res.body.getReader()
    ;(async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          chunks.push(Buffer.from(value).toString())
        }
      } catch {}
    })()
    return { chunks, close: () => controller.abort() }
  }
  const p5 = await providerLogin(admin, 5)
  const [sAdmin, s2, s5] = await Promise.all([open(admin), open(p2), open(p5)])
  await new Promise((r) => setTimeout(r, 300))
  const res = await submitLead({ serviceId: 2 }) // providers 5, 6, 7
  assert.equal(res.status, 201)
  await new Promise((r) => setTimeout(r, 500))
  const heard = (s) => s.chunks.join('').includes('event: lead_assigned')
  assert.equal(heard(sAdmin), true)
  assert.equal(heard(s5), true)
  assert.equal(heard(s2), false)
  // No customer data travels on the stream, and a provider is not told who else got the lead
  for (const s of [sAdmin, s5]) assert.ok(!s.chunks.join('').includes(res.data.lead.phone))
  assert.ok(!s5.chunks.join('').includes('providerIds'))
  for (const s of [sAdmin, s2, s5]) s.close()
})

test('changing the password signs other sessions out', async () => {
  const p4 = await providerLogin(admin, 4)
  const second = await login(p4.email, p4.password)
  const wrong = await p4.post('/api/auth/password', { current: 'not-it', next: 'another-long-password' })
  assert.equal(wrong.status, 400)
  const ok = await p4.post('/api/auth/password', { current: p4.password, next: 'another-long-password' })
  assert.equal(ok.status, 200)
  assert.equal((await p4.get('/api/auth/me')).status, 200) // this session carries on
  assert.equal((await second.get('/api/auth/me')).status, 401) // the other one is out
  assert.equal((await client().post('/api/auth/login', { email: p4.email, password: p4.password })).status, 401)
})

test('signing out clears the session', async () => {
  const c = await loginAdmin()
  assert.equal((await c.get('/api/auth/me')).status, 200)
  await c.post('/api/auth/logout')
  assert.equal((await c.get('/api/auth/me')).status, 401)
})

test('a cross-site POST is refused even with a valid cookie', async () => {
  const res = await admin.post('/api/admin/plans', { name: 'Evil', kind: 'monthly', leads: 1, priceMinor: 1 }, { Origin: 'https://evil.example' })
  assert.equal(res.status, 403)
  assert.equal(await prisma.plan.count({ where: { name: 'Evil' } }), 0)
})

test('pages: visitors are sent to sign in, and each role to its own home', async () => {
  for (const path of ['/dashboard', '/account', '/admin', '/admin/providers', '/admin/disputes', '/admin/billing', '/test-tools']) {
    const res = await client().get(path)
    assert.equal(res.status, 307, path)
    assert.match(res.headers.get('location'), /^\/login\?next=/)
  }
  for (const path of ['/admin', '/admin/providers', '/admin/disputes', '/admin/billing', '/test-tools']) {
    const res = await p2.get(path)
    assert.equal(res.status, 307, path)
    assert.equal(res.headers.get('location'), '/dashboard')
  }
  assert.equal((await admin.get('/account')).headers.get('location'), '/admin')
  for (const path of ['/', '/request-service', '/track', '/providers', '/providers/1', '/login', '/apply', '/terms', '/privacy', '/forgot-password']) {
    assert.equal((await client().get(path)).status, 200, path)
  }
})

test('the quota-reset webhook: shared secret for machines, session for admins, nobody else', async () => {
  const secret = process.env.WEBHOOK_SECRET
  const anon = client()
  assert.equal((await anon.post('/api/webhook/reset-quota', { idempotency_key: 'k-none' })).status, 401)
  assert.equal((await anon.post('/api/webhook/reset-quota', { idempotency_key: 'k-bad' }, { 'x-webhook-secret': 'wrong' })).status, 401)
  assert.equal((await admin.post('/api/webhook/reset-quota', { idempotency_key: 'k-bad2' }, { 'x-webhook-secret': 'wrong' })).status, 401)
  assert.equal(await prisma.webhookEvent.count({ where: { idempotencyKey: { startsWith: 'k-' } } }), 0)

  const machine = await anon.post('/api/webhook/reset-quota', { idempotency_key: 'k-machine' }, { 'x-webhook-secret': secret })
  assert.equal(machine.status, 200)
  assert.equal(machine.data.duplicate, false)
  const byAdmin = await admin.post('/api/webhook/reset-quota', { idempotency_key: 'k-admin' })
  assert.equal(byAdmin.status, 200)
})

test('the health endpoint is public and says nothing about configuration', async () => {
  const res = await client().get('/api/health')
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.data).sort(), ['database', 'latencyMs', 'status', 'time'])
})

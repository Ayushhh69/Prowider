// What the app does when nothing optional is configured: no SMTP, no SMS, no payment keys.
// Each case starts its own copy of the app on another port with those variables emptied.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execSync } from 'node:child_process'
import { ADMIN, client, freshPhone, prisma, reseed, BASE } from './_helpers.mjs'

const UNSET = { SMTP_HOST: '', SMTP_FROM: '', SMS_HTTP_URL: '', WHATSAPP_HTTP_URL: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' }
const LEAD = { name: 'Asha Rao', city: 'Pune', serviceId: 1, description: 'The kitchen tap is leaking and needs replacing this week.' }

async function withApp(mode, port, env, run) {
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', mode, '-p', String(port)], { env: { ...process.env, ...UNSET, ...env, APP_URL: `http://localhost:${port}` }, stdio: 'ignore' })
  const base = `http://localhost:${port}`
  try {
    const until = Date.now() + 90_000
    for (;;) {
      try {
        // Ask for the JSON, so some other program on the port is not mistaken for the app
        if ((await (await fetch(`${base}/api/health`)).json()).status === 'ok') break
      } catch {}
      if (Date.now() > until) throw new Error(`the app did not start on ${port}`)
      await new Promise((r) => setTimeout(r, 500))
    }
    const at = (c) => ({
      post: (path, body, headers) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': c.ip, ...(c.cookie ? { Cookie: c.cookie } : {}), ...headers }, body: JSON.stringify(body ?? {}) }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null), cookie: r.headers.getSetCookie()[0]?.split(';')[0] })),
      get: (path) => fetch(base + path, { headers: { 'X-Forwarded-For': c.ip, ...(c.cookie ? { Cookie: c.cookie } : {}) } }).then(async (r) => ({ status: r.status, text: await r.text() })),
    })
    await run(at)
  } finally {
    if (process.platform === 'win32') {
      try { execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' }) } catch {}
    } else child.kill('SIGTERM')
  }
}

before(reseed)
after(() => prisma.$disconnect())

test('production with nothing configured: the app says so everywhere and bypasses nothing', { timeout: 150_000 }, async () => {
  await withApp('start', 5304, {}, async (at) => {
    const anon = at({ ip: '10.9.0.1' })
    const phone = freshPhone()
    // No SMS gateway: no code can be sent, and a lead is NOT accepted without one
    const otp = await anon.post('/api/otp/request', { phone })
    assert.equal(otp.status, 503)
    assert.equal(otp.data.devCode, undefined)
    const lead = await anon.post('/api/leads', { ...LEAD, phone })
    assert.equal(lead.status, 503)
    assert.equal(await prisma.lead.count({ where: { phone } }), 0)
    assert.match((await anon.get('/request-service')).text, /Requests are paused/)

    // Billing: the webhook and checkout both say "not configured"
    assert.equal((await anon.post('/api/webhook/razorpay', {}, { 'x-razorpay-signature': 'x' })).status, 503)
    // No SMTP: a reset link is not pretended
    assert.equal((await anon.post('/api/auth/forgot', { email: ADMIN.email })).status, 503)

    const signIn = await anon.post('/api/auth/login', ADMIN)
    assert.equal(signIn.status, 200)
    const admin = at({ ip: '10.9.0.2', cookie: signIn.cookie })
    const overview = JSON.parse((await admin.get('/api/admin/overview')).text)
    assert.deepEqual(
      [overview.setup.email, overview.setup.sms, overview.setup.whatsapp, overview.setup.billing, overview.setup.phoneVerification],
      [false, false, false, false, 'unavailable']
    )
    const plans = JSON.parse((await admin.get('/api/admin/plans')).text)
    assert.equal(plans.billingConfigured, false)
    // ... and an admin can still assign a plan by hand
    const growth = plans.plans.find((p) => p.code === 'growth')
    const patched = await fetch('http://localhost:5304/api/admin/providers/2', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: signIn.cookie }, body: JSON.stringify({ planId: growth.id }) })
    assert.equal(patched.status, 200)
    assert.equal((await prisma.provider.findUnique({ where: { id: 2 } })).monthlyQuota, 30)
  })
})

test('PHONE_VERIFICATION=off is an explicit choice: leads are accepted and marked not verified; email is recorded as skipped', { timeout: 150_000 }, async () => {
  await withApp('start', 5304, { PHONE_VERIFICATION: 'off' }, async (at) => {
    const anon = at({ ip: '10.9.0.3' })
    const phone = freshPhone()
    const lead = await anon.post('/api/leads', { ...LEAD, phone })
    assert.equal(lead.status, 201)
    const stored = await prisma.lead.findFirst({ where: { phone } })
    assert.equal(stored.phoneVerified, false)
    assert.ok(stored.flags.includes('phone_unverified'))
    // Delivery: nothing was sent, and the record says exactly that
    let rows = []
    for (let i = 0; i < 40 && rows.length < 3; i++) {
      await new Promise((r) => setTimeout(r, 150))
      rows = await prisma.notification.findMany({ where: { leadId: stored.id } })
    }
    assert.equal(rows.length, 3)
    assert.ok(rows.every((r) => r.channel === 'email' && r.status === 'skipped'))

    const signIn = await anon.post('/api/auth/login', ADMIN)
    const admin = at({ ip: '10.9.0.4', cookie: signIn.cookie })
    // A provider's checkout says billing is not configured
    const made = await fetch('http://localhost:5304/api/admin/providers/3/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: signIn.cookie }, body: JSON.stringify({ email: 'p3-unconfigured@example.test', password: 'p3-unconfigured-pw' }) })
    assert.equal(made.status, 201)
    const pIn = await anon.post('/api/auth/login', { email: 'p3-unconfigured@example.test', password: 'p3-unconfigured-pw' })
    const provider = at({ ip: '10.9.0.5', cookie: pIn.cookie })
    const checkout = await provider.post('/api/billing/checkout', { planId: 1 })
    assert.equal(checkout.status, 503)
    assert.match(checkout.data.error, /not configured/)
    assert.equal(JSON.parse((await provider.get('/api/account')).text).billingConfigured, false)
    assert.equal(JSON.parse((await admin.get('/api/admin/overview')).text).setup.phoneVerification, 'off')
  })
})

test('development without an SMS gateway: the code is returned and labelled, and still has to be entered', { timeout: 240_000 }, async () => {
  await withApp('dev', 5309, { NODE_ENV: 'development' }, async (at) => {
    const anon = at({ ip: '10.9.0.6' })
    const phone = freshPhone()
    const otp = await anon.post('/api/otp/request', { phone })
    assert.equal(otp.status, 200)
    assert.equal(otp.data.mode, 'dev')
    assert.match(otp.data.devCode, /^\d{6}$/)
    // Not a bypass: without the code there is no lead
    assert.equal((await anon.post('/api/leads', { ...LEAD, phone })).status, 403)
    const verified = await anon.post('/api/otp/verify', { phone, code: otp.data.devCode })
    assert.equal(verified.status, 200)
    assert.equal((await anon.post('/api/leads', { ...LEAD, phone, phoneToken: verified.data.token })).status, 201)
  })
})

test('the main app under test is still up', async () => {
  assert.equal((await client().get('/api/health')).status, 200)
  assert.ok(BASE)
})

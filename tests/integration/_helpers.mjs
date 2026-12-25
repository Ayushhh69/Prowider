// tests/integration/_helpers.mjs
// Shared by the integration tests. They run against a real app and a real
// (throwaway) PostgreSQL:
//
//   1. start the fakes:      node tests/helpers/fakes.mjs
//   2. point .env at a local database and at the fakes (see README, "Testing")
//   3. migrate, build, start: npx prisma migrate deploy && npm run build && npx next start -p 5303
//   4. run:                  npm run test:integration
//
// Every test file re-seeds the database first, so run them only against a
// database you can throw away.
import { execSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'

if (existsSync('.env')) process.loadEnvFile('.env')

export const BASE = process.env.TEST_BASE_URL ?? 'http://localhost:5303'
export const FAKES = process.env.TEST_FAKES_URL ?? 'http://127.0.0.1:5326'
export const ADMIN = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }

const dbUrl = process.env.DATABASE_URL ?? ''
if (!/@(localhost|127\.0\.0\.1|postgres)[:/]/.test(dbUrl)) {
  throw new Error('Integration tests wipe the database: DATABASE_URL must point at localhost. Refusing to run.')
}

export const prisma = new PrismaClient()

/** Back to the seeded state: 3 services, 8 providers, example plans, the admin. Also empties the fakes. */
export async function reseed() {
  execSync('npm run db:seed', { stdio: 'pipe', env: { ...process.env, NODE_ENV: 'test' } })
  await fakes('POST', '/_control', { reset: true, failSms: false, failSmtp: false, failRazorpay: false })
}

export async function fakes(method, path, body) {
  const res = await fetch(FAKES + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  return res.json()
}

let ipCounter = 0
/** A fresh address per client keeps one test's requests out of another's rate limits. */
export function freshIp() {
  ipCounter++
  return `10.${process.pid % 250}.${Math.floor(ipCounter / 250) % 250}.${ipCounter % 250}`
}

/** A browser-like caller: keeps its cookies, sends one client address. */
export function client(ip = freshIp()) {
  const cookies = new Map()
  const self = {
    ip,
    cookies,
    async req(method, path, body, headers = {}) {
      const res = await fetch(BASE + path, {
        method,
        redirect: 'manual',
        headers: {
          'X-Forwarded-For': self.ip,
          ...(cookies.size ? { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
          ...(body !== undefined && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      })
      for (const line of res.headers.getSetCookie()) {
        const [pair] = line.split(';')
        const eq = pair.indexOf('=')
        const name = pair.slice(0, eq)
        const value = pair.slice(eq + 1)
        if (value === '' || /max-age=0/i.test(line)) cookies.delete(name)
        else cookies.set(name, value)
      }
      const text = await res.text()
      let data = null
      try {
        data = JSON.parse(text)
      } catch {}
      return { status: res.status, data, text, headers: res.headers }
    },
    get: (path, headers) => self.req('GET', path, undefined, headers),
    post: (path, body = {}, headers) => self.req('POST', path, body, headers),
    patch: (path, body = {}, headers) => self.req('PATCH', path, body, headers),
  }
  return self
}

export async function login(email, password) {
  const c = client()
  const res = await c.post('/api/auth/login', { email, password })
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${res.text}`)
  return c
}

export const loginAdmin = () => login(ADMIN.email, ADMIN.password)

let providerCounter = 0
/** Gives a seeded provider (1 to 8) a login through the admin API and signs in as it. */
export async function providerLogin(admin, providerId) {
  const email = `provider${providerId}-${++providerCounter}@example.test`
  const password = `test-password-${providerId}-${providerCounter}`
  const res = await admin.post(`/api/admin/providers/${providerId}/login`, { email, password })
  if (res.status !== 200 && res.status !== 201) throw new Error(`could not create login: ${res.status} ${res.text}`)
  const c = await login(email, password)
  c.email = email
  c.password = password
  c.providerId = providerId
  return c
}

let phoneCounter = 0
export function freshPhone() {
  phoneCounter++
  return `9${String(process.pid % 1000).padStart(3, '0')}${String(Date.now() % 100000).padStart(5, '0')}${String(phoneCounter % 10)}`.slice(0, 10) + String(phoneCounter).padStart(2, '0')
}

/** Asks for a code, reads it from the fake SMS gateway, verifies it. Returns the proof token. */
export async function verifyPhone(c, phone) {
  const asked = await c.post('/api/otp/request', { phone })
  if (asked.status !== 200) throw new Error(`otp request failed: ${asked.status} ${asked.text}`)
  const code = await lastSmsCode(phone)
  const verified = await c.post('/api/otp/verify', { phone, code })
  if (verified.status !== 200) throw new Error(`otp verify failed: ${verified.status} ${verified.text}`)
  return verified.data.token
}

export async function lastSmsCode(phone) {
  const sms = (await fakes('GET', '/_sms')).filter((m) => m.to === phone)
  const match = /\b(\d{6})\b/.exec(sms.at(-1)?.text ?? '')
  if (!match) throw new Error(`no code was sent to ${phone}`)
  return match[1]
}

/** A verified customer request. Returns the raw response; 201 on success. */
export async function submitLead(overrides = {}, c = client()) {
  const phone = overrides.phone ?? freshPhone()
  const phoneToken = overrides.phoneToken === undefined ? await verifyPhone(c, phone) : overrides.phoneToken
  return c.post('/api/leads', {
    name: 'Asha Rao',
    city: 'Pune',
    serviceId: 1,
    description: 'The kitchen tap is leaking and needs replacing this week.',
    ...overrides,
    phone,
    phoneToken,
  })
}

export function razorpaySignature(rawBody) {
  return createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex')
}

/** Waits for `check` to return something truthy; deliveries run after the response. */
export async function eventually(check, { timeout = 8000, every = 150 } = {}) {
  const until = Date.now() + timeout
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > until) throw new Error('eventually: timed out')
    await new Promise((r) => setTimeout(r, every))
  }
}

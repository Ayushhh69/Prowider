// Signed tokens, password hashing, webhook signatures, screening and rate windows.
// Pure, no database. Run with: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { hashPassword, passwordProblem, signToken, verifyHmacHex, verifyPassword, verifyToken } from '../src/lib/token.ts'
import { retryAfterSeconds, screenLead, textFingerprint, windowStartFor } from '../src/lib/screening.ts'

const SECRET = 'a'.repeat(40)

test('a signed token verifies, and only as its own type', () => {
  const token = signToken('session', { uid: 7, sv: 1 }, 60, SECRET)
  assert.equal(verifyToken('session', token, SECRET).uid, 7)
  assert.equal(verifyToken('phone', token, SECRET), null)
  assert.equal(verifyToken('session', token, 'b'.repeat(40)), null)
})

test('a tampered or expired token is refused', () => {
  const now = Date.now()
  const token = signToken('session', { uid: 7, sv: 1 }, 60, SECRET, now)
  const [body, sig] = token.split('.')
  const forged = Buffer.from(JSON.stringify({ uid: 1, sv: 1, typ: 'session', exp: Math.floor(now / 1000) + 600 })).toString('base64url')
  assert.equal(verifyToken('session', `${forged}.${sig}`, SECRET), null)
  assert.equal(verifyToken('session', `${body}.${sig.slice(0, -2)}xx`, SECRET), null)
  assert.equal(verifyToken('session', token, SECRET, now + 61_000), null)
  for (const junk of ['', 'abc', 'a.b.c', null, undefined, 42, {}]) assert.equal(verifyToken('session', junk, SECRET), null)
})

test('nothing verifies with an empty secret, and nothing is signed with one', () => {
  assert.throws(() => signToken('session', {}, 60, ''))
  assert.equal(verifyToken('session', signToken('session', {}, 60, SECRET), ''), null)
})

test('passwords: scrypt with a fresh salt, right one verifies, wrong one does not', async () => {
  const a = await hashPassword('correct horse battery')
  const b = await hashPassword('correct horse battery')
  assert.match(a, /^scrypt\$32768\$8\$1\$/)
  assert.notEqual(a, b) // different salts
  assert.equal(await verifyPassword('correct horse battery', a), true)
  assert.equal(await verifyPassword('correct horse batterY', a), false)
  assert.equal(await verifyPassword('x', 'not-a-hash'), false)
  assert.equal(await verifyPassword('x', 'scrypt$999999999$8$1$AAAA$AAAA'), false) // absurd cost refused, not run
})

test('password rules', () => {
  assert.ok(passwordProblem('short'))
  assert.ok(passwordProblem('aaaaaaaaaaaa'))
  assert.ok(passwordProblem(undefined))
  assert.equal(passwordProblem('a-good-password'), null)
})

test('webhook signature: hex HMAC-SHA256 of the raw body', () => {
  const body = '{"event":"payment_link.paid"}'
  const good = createHmac('sha256', 'whsec').update(body).digest('hex')
  assert.equal(verifyHmacHex(body, good, 'whsec'), true)
  assert.equal(verifyHmacHex(body, good.toUpperCase(), 'whsec'), true)
  assert.equal(verifyHmacHex(body + ' ', good, 'whsec'), false) // any change to the bytes
  assert.equal(verifyHmacHex(body, good, 'other'), false)
  assert.equal(verifyHmacHex(body, '', 'whsec'), false)
  assert.equal(verifyHmacHex(body, null, 'whsec'), false)
  assert.equal(verifyHmacHex(body, good, ''), false) // unset secret matches nothing
})

test('screening: a filled honeypot, link spam and links in the name are rejected', () => {
  const ok = { name: 'Asha Rao', city: 'Pune', description: 'Kitchen tap is leaking and needs replacing this week.' }
  assert.deepEqual(screenLead(ok), { reject: null, flags: [] })
  assert.ok(screenLead({ ...ok, honeypot: 'http://x.example' }).reject)
  assert.ok(screenLead({ ...ok, description: 'buy http://a.example now www.b.example and http://c.example' }).reject)
  assert.ok(screenLead({ ...ok, name: 'visit www.spam.example' }).reject)
  // An empty or missing honeypot is fine, twice in a row (no state between calls)
  assert.equal(screenLead({ ...ok, honeypot: '' }).reject, null)
  assert.equal(screenLead(ok).reject, null)
})

test('screening: doubtful text passes with flags', () => {
  const base = { name: 'Asha Rao', city: 'Pune' }
  assert.deepEqual(screenLead({ ...base, description: 'see my site www.example.com for the plan of the room' }).flags, ['contains_link'])
  assert.deepEqual(screenLead({ ...base, description: 'fix tap' }).flags, ['very_short'])
  assert.ok(screenLead({ ...base, description: 'helloooooooooooo there please' }).flags.includes('repeated_characters'))
  assert.ok(screenLead({ ...base, description: 'I NEED A PLUMBER RIGHT NOW PLEASE CALL' }).flags.includes('all_capitals'))
})

test('the text fingerprint ignores case, spacing and punctuation', () => {
  assert.equal(textFingerprint('  Fix my   TAP, please!! '), textFingerprint('fix my tap please'))
  assert.notEqual(textFingerprint('fix my tap'), textFingerprint('fix my sink'))
})

test('rate-limit windows are fixed and report the time left', () => {
  const now = new Date('2026-12-25T10:07:30.000Z')
  assert.equal(windowStartFor(now, 600).toISOString(), '2026-12-25T10:00:00.000Z')
  assert.equal(windowStartFor(new Date('2026-12-25T10:09:59.999Z'), 600).toISOString(), '2026-12-25T10:00:00.000Z')
  assert.equal(windowStartFor(new Date('2026-12-25T10:10:00.000Z'), 600).toISOString(), '2026-12-25T10:10:00.000Z')
  assert.equal(retryAfterSeconds(now, 600), 150)
})

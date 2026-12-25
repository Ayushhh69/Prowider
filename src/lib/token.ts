// src/lib/token.ts
// Signed tokens and password hashing, on node:crypto only (no dependency).
// Used for the session cookie, the "phone verified" proof and password resets.

import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

function mac(body: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(body).digest()
}

export function safeEqual(a: string | Buffer, b: string | Buffer): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * `payload.signature`, both base64url. `typ` keeps one kind of token from
 * being accepted as another; `exp` is seconds since the epoch.
 */
export function signToken(typ: string, data: Record<string, unknown>, ttlSeconds: number, secret: string, now = Date.now()): string {
  if (!secret) throw new Error('signToken: empty secret')
  const body = b64url(JSON.stringify({ ...data, typ, exp: Math.floor(now / 1000) + ttlSeconds }))
  return `${body}.${b64url(mac(body, secret))}`
}

/** The payload, or null when the token is malformed, forged, of another type or expired. */
export function verifyToken<T extends Record<string, unknown>>(typ: string, token: unknown, secret: string, now = Date.now()): T | null {
  if (!secret || typeof token !== 'string' || token.length > 2048) return null
  const dot = token.indexOf('.')
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null
  const body = token.slice(0, dot)
  let given: Buffer
  try {
    given = Buffer.from(token.slice(dot + 1), 'base64url')
  } catch {
    return null
  }
  if (!safeEqual(given, mac(body, secret))) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!payload || typeof payload !== 'object' || payload.typ !== typ) return null
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return null
    return payload as T
  } catch {
    return null
  }
}

/** Hex HMAC-SHA256 of a raw request body, compared in constant time. How Razorpay signs its webhooks. */
export function verifyHmacHex(rawBody: string, signature: string | null | undefined, secret: string): boolean {
  if (!secret || !signature) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
  return safeEqual(expected, signature.trim().toLowerCase())
}

export function hmacHex(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value).digest('hex')
}

// ── Passwords: scrypt, a memory-hard hash, with a random salt per password ──

const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 64 }

function scryptAsync(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keylen, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? reject(err) : resolve(key)))
  })
}

/** `scrypt$N$r$p$salt$hash`: the parameters travel with the hash, so they can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [N, r, p] = parts.slice(1, 4).map((n) => parseInt(n, 10))
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0) || N > 1 << 20) return false
  const salt = Buffer.from(parts[4], 'base64')
  const expected = Buffer.from(parts[5], 'base64')
  if (!salt.length || !expected.length) return false
  const key = await scryptAsync(password, salt, N, r, p, expected.length)
  return timingSafeEqual(key, expected)
}

export const PASSWORD_MIN = 10

/** The message to show, or null when the password is acceptable. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`
  if (password.length > 200) return 'Keep the password under 200 characters.'
  if (/^(.)\1+$/.test(password)) return 'Use more than one repeated character.'
  return null
}

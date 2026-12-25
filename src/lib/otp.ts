// src/lib/otp.ts
// Phone verification by one-time code.
//
// request: a 6-digit code is stored (hashed) for 10 minutes and sent through
// the SMS channel. verify: the right code within 5 tries returns a signed
// "this phone is verified" token that POST /api/leads checks.
//
// Without an SMS gateway: in development the code comes back in the response
// and the form labels it as development mode. In production it is refused;
// the owner must configure SMS or set PHONE_VERIFICATION=off on purpose.

import { randomInt } from 'node:crypto'
import { prisma } from './db'
import { otpMode, sessionSecret, type OtpMode } from './config'
import { deliver } from './notify'
import { hmacHex, safeEqual, signToken, verifyToken } from './token'

export const OTP_TTL_SECONDS = 600
export const OTP_MAX_ATTEMPTS = 5
const VERIFIED_TTL_SECONDS = 1800

function codeHash(phone: string, code: string): string {
  return hmacHex(`otp:${phone}:${code}`, sessionSecret())
}

export type OtpRequestResult =
  | { ok: true; mode: OtpMode; devCode?: string; expiresIn: number }
  | { ok: false; status: number; error: string }

export async function requestOtp(phone: string): Promise<OtpRequestResult> {
  const mode = otpMode()
  if (mode === 'off') return { ok: false, status: 400, error: 'Phone verification is switched off.' }
  if (mode === 'unavailable' || !sessionSecret()) {
    return { ok: false, status: 503, error: 'Phone verification is not available right now, so requests cannot be accepted. Please try again later.' }
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  // One live code per phone: a new request retires the older ones
  await prisma.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date() } })
  await prisma.otpCode.create({ data: { phone, codeHash: codeHash(phone, code), expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000) } })

  if (mode === 'dev') return { ok: true, mode, devCode: code, expiresIn: OTP_TTL_SECONDS }

  const status = await deliver('sms', { to: phone, subject: '', text: `${code} is your Prowider verification code. It expires in 10 minutes.` }, { kind: 'otp' })
  if (status !== 'sent') return { ok: false, status: 502, error: 'The code could not be sent to that number. Check it and try again.' }
  return { ok: true, mode, expiresIn: OTP_TTL_SECONDS }
}

export type OtpVerifyResult = { ok: true; token: string } | { ok: false; status: number; error: string }

export async function verifyOtp(phone: string, code: string): Promise<OtpVerifyResult> {
  const row = await prisma.otpCode.findFirst({ where: { phone, consumedAt: null }, orderBy: { id: 'desc' } })
  if (!row || row.expiresAt <= new Date()) return { ok: false, status: 400, error: 'That code has expired. Ask for a new one.' }
  if (row.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, status: 429, error: 'Too many wrong codes. Ask for a new one.' }

  // Count the try first, atomically, so parallel guesses cannot exceed the cap
  const counted = await prisma.otpCode.updateMany({ where: { id: row.id, attempts: { lt: OTP_MAX_ATTEMPTS }, consumedAt: null }, data: { attempts: { increment: 1 } } })
  if (counted.count === 0) return { ok: false, status: 429, error: 'Too many wrong codes. Ask for a new one.' }

  if (!/^\d{6}$/.test(code) || !safeEqual(codeHash(phone, code), row.codeHash)) {
    return { ok: false, status: 400, error: 'That code is not right.' }
  }
  await prisma.otpCode.update({ where: { id: row.id }, data: { consumedAt: new Date() } })
  return { ok: true, token: signToken('phone', { phone }, VERIFIED_TTL_SECONDS, sessionSecret()) }
}

/** True when `token` proves that `phone` was verified in the last half hour. */
export function phoneIsVerified(phone: string, token: unknown): boolean {
  const payload = verifyToken<{ phone: string }>('phone', token, sessionSecret())
  return !!payload && payload.phone === phone
}

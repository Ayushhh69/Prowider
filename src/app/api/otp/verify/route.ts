// POST /api/otp/verify { phone, code } -> a short-lived proof that the phone is verified
import { body, clientIp, HttpError, json, limit, route } from '@/lib/http'
import { isValidPhone, normalizePhone } from '@/lib/leads'
import { verifyOtp } from '@/lib/otp'
import { LIMITS } from '@/lib/rateLimit'

export const POST = route('otp/verify', async (req) => {
  const data = await body(req)
  if (typeof data.phone !== 'string' || !isValidPhone(data.phone)) throw new HttpError(400, 'Enter the phone number the code was sent to.')
  await limit('otp-verify-ip', clientIp(req), LIMITS.otpVerifyPerIp)

  const result = await verifyOtp(normalizePhone(data.phone), typeof data.code === 'string' ? data.code.trim() : '')
  if (!result.ok) throw new HttpError(result.status, result.error)
  return json({ verified: true, token: result.token })
})

// POST /api/otp/request { phone } -> sends a one-time code to the phone
import { body, clientIp, HttpError, json, limit, route } from '@/lib/http'
import { isValidPhone, normalizePhone } from '@/lib/leads'
import { requestOtp } from '@/lib/otp'
import { LIMITS } from '@/lib/rateLimit'

export const POST = route('otp/request', async (req) => {
  const raw = (await body(req)).phone
  if (typeof raw !== 'string' || !isValidPhone(raw)) throw new HttpError(400, 'Use 7 to 15 digits. A leading + is allowed.')
  const phone = normalizePhone(raw)

  await limit('otp-ip', clientIp(req), LIMITS.otpRequestPerIp)
  await limit('otp-phone', phone, LIMITS.otpRequestPerPhone, 'Too many codes sent to this number. Wait 15 minutes and try again.')

  const result = await requestOtp(phone)
  if (!result.ok) throw new HttpError(result.status, result.error)
  return json({ sent: true, mode: result.mode, expiresIn: result.expiresIn, ...(result.devCode ? { devCode: result.devCode } : {}) })
})

// src/lib/config.ts
// Every environment variable the server reads, in one place. Read at call
// time, so nothing here is baked in at build.

function env(name: string): string {
  return (process.env[name] ?? '').trim()
}

function intEnv(name: string, fallback: number, min = 0): number {
  const n = parseInt(env(name), 10)
  return Number.isInteger(n) && n >= min ? n : fallback
}

export const isProduction = () => process.env.NODE_ENV === 'production'

/** Signs the session cookie and the short-lived tokens. Required: without it nobody can sign in. */
export function sessionSecret(): string {
  const secret = env('SESSION_SECRET')
  return secret.length >= 32 ? secret : ''
}

/** The public address of the app, for links in emails and payment return URLs. */
export function appUrl(): string {
  return env('APP_URL').replace(/\/+$/, '') || 'http://localhost:3000'
}

/** A provider without a paid plan, or whose plan has lapsed, gets this many leads a cycle. */
export const baseQuota = () => intEnv('BASE_MONTHLY_QUOTA', 10)
/** Fewest providers a lead is placed with (1 to 3). Default 3: a lead always goes to three. */
export const minProvidersPerLead = () => Math.min(3, intEnv('MIN_PROVIDERS_PER_LEAD', 3, 1))
/** Days before the same phone can ask for the same service again. */
export const duplicateWindowDays = () => intEnv('DUPLICATE_WINDOW_DAYS', 30)
/**
 * Use X-Forwarded-For as the client address for the per-address rate limits.
 * On by default, which is right behind a proxy or platform that sets the header
 * (Vercel, nginx). Set TRUST_PROXY=0 when the Node server faces the internet
 * directly: the header is then the client's to forge, so per-address limits are
 * dropped and only the per-phone, per-email and per-reference limits apply.
 */
export const trustProxy = () => env('TRUST_PROXY') !== '0'

export function smtpConfig() {
  const host = env('SMTP_HOST')
  const from = env('SMTP_FROM')
  if (!host || !from) return null
  const port = intEnv('SMTP_PORT', 587, 1)
  return { host, port, from, user: env('SMTP_USER'), pass: env('SMTP_PASS'), secure: env('SMTP_SECURE') ? env('SMTP_SECURE') === '1' : port === 465 }
}

export type HttpChannelConfig = { url: string; authHeader: string; auth: string; body: string; format: 'json' | 'form' }

/** SMS_HTTP_* or WHATSAPP_HTTP_*: any gateway that takes one HTTP POST per message. */
export function httpChannelConfig(prefix: 'SMS' | 'WHATSAPP'): HttpChannelConfig | null {
  const url = env(`${prefix}_HTTP_URL`)
  if (!url) return null
  return {
    url,
    authHeader: env(`${prefix}_HTTP_AUTH_HEADER`) || 'Authorization',
    auth: env(`${prefix}_HTTP_AUTH`),
    body: env(`${prefix}_HTTP_BODY`) || '{"to":"{{to}}","text":"{{text}}"}',
    format: env(`${prefix}_HTTP_FORMAT`) === 'form' ? 'form' : 'json',
  }
}

export function razorpayConfig() {
  const keyId = env('RAZORPAY_KEY_ID')
  const keySecret = env('RAZORPAY_KEY_SECRET')
  const webhookSecret = env('RAZORPAY_WEBHOOK_SECRET')
  if (!keyId || !keySecret || !webhookSecret) return null
  return { keyId, keySecret, webhookSecret, apiBase: env('RAZORPAY_API_BASE').replace(/\/+$/, '') || 'https://api.razorpay.com' }
}

/**
 * How the request form proves a phone number:
 *  - 'sms'         a code is sent through the SMS gateway
 *  - 'dev'         development only: no gateway, the code is shown on screen and labelled as such
 *  - 'off'         the owner set PHONE_VERIFICATION=off: leads are accepted and marked "not verified"
 *  - 'unavailable' production without a gateway: the form cannot accept requests until one is set
 */
export type OtpMode = 'sms' | 'dev' | 'off' | 'unavailable'
export function otpMode(): OtpMode {
  if (env('PHONE_VERIFICATION').toLowerCase() === 'off') return 'off'
  if (httpChannelConfig('SMS')) return 'sms'
  return isProduction() ? 'unavailable' : 'dev'
}

export const testToolsOn = () => env('ENABLE_TEST_TOOLS') === '1'

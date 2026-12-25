// src/lib/screening.ts
// Spam screening for a submitted enquiry. Pure: text in, verdict out.
// `reject` stops the lead with a message; `flags` let it through with a note
// the operator and the provider can see.

export type ScreenInput = { name: string; description: string; city: string; honeypot?: unknown }
export type ScreenResult = { reject: string | null; flags: string[] }

const URL_RE = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|info|biz|ru|cn|xyz|top|io|in)\b/gi

const URL_ONE = new RegExp(URL_RE.source, 'i')

export function screenLead(input: ScreenInput): ScreenResult {
  const flags: string[] = []

  // A field people cannot see. Only a script fills it in.
  if (typeof input.honeypot === 'string' && input.honeypot.trim() !== '') {
    return { reject: 'This request could not be accepted.', flags: ['honeypot'] }
  }

  const description = input.description.trim()
  const links = description.match(URL_RE)?.length ?? 0
  if (links >= 3) return { reject: 'Remove the links and describe the job in your own words.', flags: ['many_links'] }
  if (URL_ONE.test(input.name) || /https?:\/\//i.test(input.city)) {
    return { reject: 'A name or city cannot contain a link.', flags: ['link_in_name'] }
  }

  if (links > 0) flags.push('contains_link')
  if (description.length < 10) flags.push('very_short')
  if (/(.)\1{7,}/.test(description)) flags.push('repeated_characters')
  const letters = description.replace(/[^a-zA-Z]/g, '')
  if (letters.length >= 20 && letters === letters.toUpperCase()) flags.push('all_capitals')

  return { reject: null, flags }
}

export const FLAG_LABELS: Record<string, string> = {
  contains_link: 'Contains a link',
  very_short: 'Very short description',
  repeated_characters: 'Repeated characters',
  all_capitals: 'Written in capitals',
  repeated_text: 'Same text sent from another number',
  phone_unverified: 'Phone not verified',
}

/** Text compared across enquiries: case, spacing and punctuation ignored. */
export function textFingerprint(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

// ── Rate limiting: fixed windows ─────────────────────────────────────────

/** The start of the fixed window `now` falls in. */
export function windowStartFor(now: Date, windowSeconds: number): Date {
  const ms = windowSeconds * 1000
  return new Date(Math.floor(now.getTime() / ms) * ms)
}

/** Seconds until the window `now` falls in closes: what Retry-After reports. */
export function retryAfterSeconds(now: Date, windowSeconds: number): number {
  const ms = windowSeconds * 1000
  return Math.max(1, Math.ceil((windowStartFor(now, windowSeconds).getTime() + ms - now.getTime()) / 1000))
}

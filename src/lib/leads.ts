// src/lib/leads.ts
// Shared lead helpers: status values, the customer reference, input validation
// and CSV encoding. No database access here, so both the client and the API
// routes can import it.

export const LEAD_STATUSES = ['new', 'contacted', 'won', 'lost'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]

// What a provider sees on the dashboard.
export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  won: 'Won',
  lost: 'Lost',
}

// What a customer sees when checking an enquiry.
export const CUSTOMER_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'Not contacted yet',
  contacted: 'Contacted you',
  won: 'Job agreed',
  lost: 'Closed',
}

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === 'string' && (LEAD_STATUSES as readonly string[]).includes(value)
}

export const SERVICE_IDS = [1, 2, 3] as const

// ── Reference ────────────────────────────────────────────────────────────
// Derived from the lead id, so nothing extra is stored: lead 42 is PW-000042.

export function leadReference(id: number): string {
  return `PW-${String(id).padStart(6, '0')}`
}

/** Accepts "PW-000042", "pw42", "#42" or "42". Returns the lead id, or null. */
export function parseLeadReference(input: string): number | null {
  const match = /^\s*(?:pw[-\s]?|#)?0*(\d{1,9})\s*$/i.exec(input)
  if (!match) return null
  const id = parseInt(match[1], 10)
  return id > 0 ? id : null
}

// ── Phone ────────────────────────────────────────────────────────────────

/** Drops spaces, dashes, dots and brackets; keeps a leading plus. */
export function normalizePhone(input: string): string {
  const trimmed = input.trim()
  const digits = trimmed.replace(/[\s\-().]/g, '')
  return digits
}

/** For public responses: only the last 4 digits stay readable, e.g. "*********3210". */
export function maskPhone(phone: string): string {
  const visible = phone.length > 4 ? phone.slice(-4) : ''
  return '*'.repeat(phone.length - visible.length) + visible
}

export function isValidPhone(input: string): boolean {
  return /^\+?\d{7,15}$/.test(normalizePhone(input))
}

// ── Validation ───────────────────────────────────────────────────────────

// ── Timing and budget: optional, said by the customer, shown to providers as tags ──

export const URGENCY_LABELS: Record<string, string> = {
  urgent: 'Urgent: within 48 hours',
  week: 'This week',
  month: 'This month',
  flexible: 'Flexible',
}

export const BUDGET_LABELS: Record<string, string> = {
  low: 'Small job',
  medium: 'Medium job',
  high: 'Large job',
  unsure: 'Not sure yet',
}

export function optionKey(value: unknown, labels: Record<string, string>): string {
  return typeof value === 'string' && Object.hasOwn(labels, value) ? value : ''
}

export function isValidPincode(input: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9 -]{2,9}$/.test(input.trim())
}

/** Days after assignment in which a provider can report a lead as bad. */
export const DISPUTE_WINDOW_DAYS = 14

export const DISPUTE_REASONS: Record<string, string> = {
  wrong_number: 'Wrong or unreachable number',
  not_requested: 'Customer did not ask for this',
  duplicate: 'Duplicate of another lead',
  out_of_area: 'Outside my service area',
  spam: 'Spam or fake',
  other: 'Something else',
}

export type LeadField = 'name' | 'phone' | 'city' | 'serviceId' | 'description'
export type LeadFieldErrors = Partial<Record<LeadField, string>>

export const LEAD_LIMITS = { name: 100, city: 80, description: 1000 }

export function validateLeadField(field: LeadField, raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : ''

  switch (field) {
    case 'name':
      if (!value) return 'Enter your full name.'
      if (value.length < 2) return 'A name needs at least 2 characters.'
      if (value.length > LEAD_LIMITS.name) return `Keep the name under ${LEAD_LIMITS.name} characters.`
      return null
    case 'phone':
      if (!value) return 'Enter a phone number.'
      if (!isValidPhone(value)) return 'Use 7 to 15 digits. A leading + is allowed.'
      return null
    case 'city':
      if (!value) return 'Enter your city.'
      if (value.length < 2) return 'A city needs at least 2 characters.'
      if (value.length > LEAD_LIMITS.city) return `Keep the city under ${LEAD_LIMITS.city} characters.`
      return null
    case 'serviceId':
      if (!value) return 'Choose a service.'
      if (!(SERVICE_IDS as readonly number[]).includes(parseInt(value, 10))) return 'Choose one of the listed services.'
      return null
    case 'description':
      if (!value) return 'Describe what you need.'
      if (value.length > LEAD_LIMITS.description)
        return `Keep the description under ${LEAD_LIMITS.description} characters.`
      return null
  }
}

export const LEAD_FIELDS: LeadField[] = ['name', 'phone', 'city', 'serviceId', 'description']

export function validateLead(input: Partial<Record<LeadField, unknown>>): LeadFieldErrors {
  const errors: LeadFieldErrors = {}
  for (const field of LEAD_FIELDS) {
    const message = validateLeadField(field, input[field])
    if (message) errors[field] = message
  }
  return errors
}

// ── Search ───────────────────────────────────────────────────────────────

export type SearchableLead = {
  id: number
  customerName: string
  phone: string
  city: string
  description: string
}

/** Case-insensitive match on name, city, phone, description or the reference. */
export function leadMatchesQuery(lead: SearchableLead, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const refId = parseLeadReference(q)
  if (refId !== null && refId === lead.id) return true
  return [lead.customerName, lead.city, lead.phone, lead.description, leadReference(lead.id)].some((text) =>
    text.toLowerCase().includes(q)
  )
}

// ── CSV ──────────────────────────────────────────────────────────────────

function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value)
  // A cell that opens with =, +, - or @ runs as a formula in a spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// src/lib/planInput.ts
// Validation of a plan's editable fields, shared by the two admin plan routes.
import { HttpError, str } from './http'

export function planFields(data: Record<string, unknown>, partial: boolean) {
  const out: { name?: string; leads?: number; priceMinor?: number; currency?: string; active?: boolean } = {}
  if (!partial || data.name !== undefined) {
    out.name = str(data.name, 60)
    if (out.name.length < 2) throw new HttpError(400, 'Give the plan a name.')
  }
  if (!partial || data.leads !== undefined) {
    out.leads = Number(data.leads)
    if (!Number.isInteger(out.leads) || out.leads < 1 || out.leads > 100000) throw new HttpError(400, 'Leads is a whole number from 1 up.')
  }
  if (!partial || data.priceMinor !== undefined) {
    out.priceMinor = Number(data.priceMinor)
    if (!Number.isInteger(out.priceMinor) || out.priceMinor < 0 || out.priceMinor > 100_000_000) throw new HttpError(400, 'The price is a whole number of the smallest currency unit, 0 or more.')
  }
  if (data.currency !== undefined) {
    out.currency = str(data.currency, 3).toUpperCase()
    if (!/^[A-Z]{3}$/.test(out.currency)) throw new HttpError(400, 'Currency is a three-letter code such as INR.')
  }
  if (data.active !== undefined) out.active = data.active === true
  return out
}


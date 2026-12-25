// src/lib/providerInput.ts
// Input cleaning shared by the provider's own account route and the admin routes.
import { normalizeArea } from './allocation'
import { HttpError } from './http'

/** A list of service areas: lower-cased city names or pincodes, no repeats. */
export function cleanAreas(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 50) throw new HttpError(400, 'List up to 50 cities or pincodes.')
  const areas = value.map((v) => (typeof v === 'string' ? normalizeArea(v) : ''))
  if (areas.some((a) => a.length < 2 || a.length > 40)) throw new HttpError(400, 'Each area is a city name or a pincode, 2 to 40 characters.')
  return [...new Set(areas)]
}

/** Service ids from a request body: whole numbers, no repeats. */
export function cleanServiceIds(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) throw new HttpError(400, 'Choose at least one service.')
  const ids = value.map((v) => Number(v))
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) throw new HttpError(400, 'Choose from the listed services.')
  return [...new Set(ids)]
}

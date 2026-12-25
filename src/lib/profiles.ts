// src/lib/profiles.ts
// What the public sees of a provider: only active providers, only what they
// chose to publish, and figures computed from real reviews and response times.
import { prisma } from './db'

/** The customer-facing response badge. Needs at least three answered leads, so one lucky reply does not earn it. */
export function responseBadge(medianMinutes: number | null, answered: number): string | null {
  if (medianMinutes === null || answered < 3) return null
  if (medianMinutes <= 60) return 'Usually responds within an hour'
  if (medianMinutes <= 24 * 60) return 'Usually responds the same day'
  return null
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** "Rahul Sharma" is shown as "Rahul S." */
export function publicName(full: string): string {
  const parts = full.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0]
}

export async function publicProviders(id?: number) {
  const providers = await prisma.provider.findMany({
    where: { status: 'active', ...(id ? { id } : {}) },
    orderBy: { id: 'asc' },
    include: {
      services: { include: { service: true }, orderBy: { serviceId: 'asc' } },
      reviews: { where: { hidden: false }, orderBy: { id: 'desc' }, include: { lead: { select: { name: true, serviceId: true, service: { select: { name: true } } } } } },
      leadAssignments: { where: { firstResponseAt: { not: null } }, select: { assignedAt: true, firstResponseAt: true }, orderBy: { id: 'desc' }, take: 50 },
    },
  })
  return providers.map((p) => {
    const minutes = p.leadAssignments.map((a) => (a.firstResponseAt!.getTime() - a.assignedAt.getTime()) / 60000)
    const ratings = p.reviews.map((r) => r.rating)
    return {
      id: p.id,
      name: p.name,
      about: p.about,
      city: p.city,
      areas: p.areas,
      paused: p.paused,
      memberSince: p.createdAt,
      services: p.services.map((s) => s.service.name),
      rating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      reviewCount: ratings.length,
      badge: responseBadge(median(minutes), minutes.length),
      reviews: p.reviews.map((r) => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, author: publicName(r.lead.name), service: r.lead.service.name })),
    }
  })
}

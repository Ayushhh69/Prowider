// src/lib/analytics.ts
// The operator's figures. Every number here is computed from the database at
// request time; nothing is hard-coded or cached.

import { prisma } from './db'
import { channelStatus } from './notify'
import { billingConfigured } from './billing'
import { otpMode, sessionSecret, testToolsOn } from './config'

type Funnel = { assigned: number; responded: number; won: number; lost: number; winRate: number | null; medianResponseMinutes: number | null }

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Conversion and response time over a set of assignments. Win rate is won / assigned. */
export function funnel(rows: { status: string; assignedAt: Date; firstResponseAt: Date | null }[]): Funnel {
  const won = rows.filter((r) => r.status === 'won').length
  const minutes = rows.filter((r) => r.firstResponseAt).map((r) => (r.firstResponseAt!.getTime() - r.assignedAt.getTime()) / 60000)
  const mid = median(minutes)
  return {
    assigned: rows.length,
    responded: minutes.length,
    won,
    lost: rows.filter((r) => r.status === 'lost').length,
    winRate: rows.length ? won / rows.length : null,
    medianResponseMinutes: mid === null ? null : Math.round(mid * 10) / 10,
  }
}

export async function operatorOverview(days = 30) {
  const now = new Date()
  const since = new Date(now.getTime() - days * 24 * 3600 * 1000)

  const [assignments, providers, services, leads, unplaced, unplacedOpen, failures, failureCount, sentCount, payments, openDisputes, pendingProviders] = await Promise.all([
    prisma.leadAssignment.findMany({
      where: { assignedAt: { gte: since } },
      select: { providerId: true, status: true, assignedAt: true, firstResponseAt: true, lead: { select: { serviceId: true } } },
    }),
    prisma.provider.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, status: true, paused: true } }),
    prisma.service.findMany({ orderBy: { id: 'asc' } }),
    prisma.lead.findMany({ where: { createdAt: { gte: since } }, select: { id: true, createdAt: true, _count: { select: { assignments: true } } } }),
    prisma.unplacedLead.findMany({ where: { resolvedAt: null }, orderBy: { id: 'desc' }, take: 50, include: { service: true } }),
    prisma.unplacedLead.count({ where: { resolvedAt: null } }),
    // Failures first and on their own limit, so a run of skipped attempts can never push a real failure off the list.
    Promise.all(['failed', 'skipped'].map((status) => prisma.notification.findMany({ where: { status, createdAt: { gte: since } }, orderBy: { id: 'desc' }, take: status === 'failed' ? 50 : 200, include: { provider: { select: { name: true } } } }))).then((lists) => lists.flat()),
    prisma.notification.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.notification.count({ where: { status: 'sent', createdAt: { gte: since } } }),
    prisma.payment.findMany({ where: { status: 'paid' }, select: { amountMinor: true, currency: true, paidAt: true, kind: true, source: true } }),
    prisma.dispute.count({ where: { status: 'open' } }),
    prisma.provider.count({ where: { status: 'pending' } }),
  ])

  // ── Leads per day, oldest first, every day present ──────────────────────
  const perDay = new Map<string, number>()
  for (let i = days - 1; i >= 0; i--) perDay.set(new Date(now.getTime() - i * 24 * 3600 * 1000).toISOString().slice(0, 10), 0)
  for (const lead of leads) {
    const key = lead.createdAt.toISOString().slice(0, 10)
    if (perDay.has(key)) perDay.set(key, perDay.get(key)! + 1)
  }

  // ── Revenue: recorded, paid payments only ───────────────────────────────
  const currency = payments[0]?.currency ?? 'INR'
  const revenueByMonth = new Map<string, number>()
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    revenueByMonth.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, 0)
  }
  let revenueTotal = 0
  let revenueWindow = 0
  for (const p of payments) {
    if (p.currency !== currency || !p.paidAt) continue
    revenueTotal += p.amountMinor
    if (p.paidAt >= since) revenueWindow += p.amountMinor
    const key = `${p.paidAt.getFullYear()}-${String(p.paidAt.getMonth() + 1).padStart(2, '0')}`
    if (revenueByMonth.has(key)) revenueByMonth.set(key, revenueByMonth.get(key)! + p.amountMinor)
  }

  const statusCounts = Object.fromEntries(failureCount.map((f) => [f.status, f._count._all]))

  return {
    days,
    generatedAt: now,
    totals: {
      leads: leads.length,
      underPlaced: leads.filter((l) => l._count.assignments < 3).length,
      ...funnel(assignments),
      unplacedOpen,
      openDisputes,
      pendingProviders,
    },
    leadsPerDay: [...perDay].map(([day, count]) => ({ day, count })),
    byProvider: providers.map((p) => ({ id: p.id, name: p.name, status: p.status, paused: p.paused, ...funnel(assignments.filter((a) => a.providerId === p.id)) })),
    byService: services.map((s) => ({ id: s.id, name: s.name, ...funnel(assignments.filter((a) => a.lead.serviceId === s.id)) })),
    unplaced: unplaced.map((u) => ({ id: u.id, name: u.name, phone: u.phone, city: u.city, pincode: u.pincode, service: u.service.name, description: u.description, reason: u.reason, createdAt: u.createdAt })),
    notifications: {
      sent: sentCount,
      failed: statusCounts.failed ?? 0,
      skipped: statusCounts.skipped ?? 0,
      recentProblems: failures.map((n) => ({ id: n.id, channel: n.channel, kind: n.kind, status: n.status, detail: n.detail, recipient: n.recipient, provider: n.provider?.name ?? null, createdAt: n.createdAt })),
    },
    revenue: { currency, total: revenueTotal, inWindow: revenueWindow, payments: payments.length, byMonth: [...revenueByMonth].map(([month, amountMinor]) => ({ month, amountMinor })) },
    setup: { ...channelStatus(), billing: billingConfigured(), phoneVerification: otpMode(), sessionSecret: !!sessionSecret(), webhookSecret: !!process.env.WEBHOOK_SECRET, testTools: testToolsOn() },
  }
}

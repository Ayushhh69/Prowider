// src/lib/billing/index.ts
// Plans, top-ups and payments.
//
// One payment provider, Razorpay, used through its hosted Payment Links (the
// customer pays on Razorpay's page; no card data touches this app) and its
// signed webhooks. Everything is behind RAZORPAY_* environment variables:
// without them `billingConfigured()` is false, checkout answers "not
// configured", and an admin assigns plans and records payments by hand.
//
// A plan payment buys one billing cycle: the provider's quota becomes the
// plan's, a new cycle starts, and it is paid through one month from now.
// A top-up adds pay-per-lead credits. Applying a payment is idempotent: the
// row moves from 'pending' to 'paid' exactly once.

import { prisma } from '../db'
import { appUrl, razorpayConfig } from '../config'
import { addMonths } from './cycle'
import { log } from '../log'

export const billingConfigured = () => razorpayConfig() !== null

export class BillingError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'BillingError'
  }
}

/** Starts a hosted checkout for a plan or a top-up. Returns the page to send the provider to. */
export async function startCheckout(providerId: number, planId: number): Promise<{ url: string; paymentId: number }> {
  const config = razorpayConfig()
  if (!config) throw new BillingError(503, 'Online payment is not configured. Ask the operator to set up your plan.')

  const [plan, provider] = await Promise.all([
    prisma.plan.findFirst({ where: { id: planId, active: true } }),
    prisma.provider.findUnique({ where: { id: providerId } }),
  ])
  if (!plan || !provider) throw new BillingError(404, 'That plan is not on offer.')
  if (plan.priceMinor <= 0) throw new BillingError(400, 'That plan has no price set.')

  const payment = await prisma.payment.create({
    data: { providerId, planId: plan.id, kind: plan.kind === 'topup' ? 'topup' : 'plan', leads: plan.leads, amountMinor: plan.priceMinor, currency: plan.currency, source: 'razorpay' },
  })

  let res: Response
  try {
    res = await fetch(`${config.apiBase}/v1/payment_links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}` },
      body: JSON.stringify({
        amount: plan.priceMinor,
        currency: plan.currency,
        description: `${plan.name} for ${provider.name}`.slice(0, 250),
        reference_id: `pw-pay-${payment.id}`,
        callback_url: `${appUrl()}/account?paid=${payment.id}`,
        callback_method: 'get',
        notes: { payment_id: String(payment.id), provider_id: String(providerId) },
      }),
      signal: AbortSignal.timeout(10000),
    })
  } catch (err) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', note: 'Could not reach the payment provider' } })
    log.error('checkout_unreachable', { err })
    throw new BillingError(502, 'The payment provider could not be reached. Nothing was charged.')
  }

  const data = (await res.json().catch(() => null)) as { id?: unknown; short_url?: unknown } | null
  if (!res.ok || !data || typeof data.id !== 'string' || typeof data.short_url !== 'string') {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', note: `Payment provider answered ${res.status}` } })
    log.error('checkout_refused', { status: res.status })
    throw new BillingError(502, 'The payment provider refused the request. Nothing was charged.')
  }

  await prisma.payment.update({ where: { id: payment.id }, data: { externalId: data.id } })
  return { url: data.short_url, paymentId: payment.id }
}

/**
 * Marks a pending payment paid and gives the provider what it bought, in one
 * transaction. Safe to call any number of times: only the first call changes
 * anything.
 */
export async function applyPayment(paymentId: number, now = new Date()): Promise<{ applied: boolean }> {
  return prisma.$transaction(async (tx) => {
    const moved = await tx.payment.updateMany({ where: { id: paymentId, status: 'pending' }, data: { status: 'paid', paidAt: now } })
    if (moved.count === 0) return { applied: false }
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } })

    if (payment.kind === 'topup') {
      await tx.provider.update({ where: { id: payment.providerId }, data: { credits: { increment: payment.leads } } })
    } else {
      await tx.provider.update({
        where: { id: payment.providerId },
        data: { planId: payment.planId, monthlyQuota: payment.leads, cycleAnchor: now, paidThrough: addMonths(now, 1) },
      })
    }
    return { applied: true }
  })
}

/** An admin puts a provider on a plan without a payment. The cycle starts now and has no end date. */
export async function assignPlanByHand(providerId: number, planId: number | null, baseQuota: number, now = new Date()) {
  if (planId === null) {
    return prisma.provider.update({ where: { id: providerId }, data: { planId: null, monthlyQuota: baseQuota, cycleAnchor: null, paidThrough: null } })
  }
  const plan = await prisma.plan.findFirst({ where: { id: planId, kind: 'monthly' } })
  if (!plan) throw new BillingError(404, 'No such monthly plan.')
  return prisma.provider.update({ where: { id: providerId }, data: { planId: plan.id, monthlyQuota: plan.leads, cycleAnchor: now, paidThrough: null } })
}

export type RazorpayEvent = {
  event?: string
  payload?: { payment_link?: { entity?: { id?: string; status?: string; amount?: number; amount_paid?: number; currency?: string } } }
}

/**
 * Handles one verified webhook event. `eventId` (Razorpay's x-razorpay-event-id)
 * is stored so a redelivery is recognised; the payment row's own
 * pending-to-paid step makes the money side idempotent even without it.
 */
export async function handleRazorpayEvent(event: RazorpayEvent, eventId: string | null): Promise<{ status: 'applied' | 'duplicate' | 'ignored'; reason?: string }> {
  if (eventId) {
    const seen = await prisma.webhookEvent.findUnique({ where: { idempotencyKey: `razorpay:${eventId}` } })
    if (seen) return { status: 'duplicate' }
  }
  if (event.event !== 'payment_link.paid') return { status: 'ignored', reason: 'event type not handled' }

  const link = event.payload?.payment_link?.entity
  if (!link?.id) return { status: 'ignored', reason: 'no payment link in the event' }
  const payment = await prisma.payment.findUnique({ where: { externalId: link.id } })
  if (!payment) return { status: 'ignored', reason: 'unknown payment link' }
  // Never trust a "paid" event for less than the price
  if (link.status !== 'paid' || (link.amount_paid ?? 0) < payment.amountMinor || (link.currency ?? payment.currency) !== payment.currency) {
    log.warn('payment_event_mismatch', { paymentId: payment.id, status: link.status, amountPaid: link.amount_paid })
    return { status: 'ignored', reason: 'amount or status does not match' }
  }

  const { applied } = await applyPayment(payment.id)
  if (eventId) {
    await prisma.webhookEvent.create({ data: { idempotencyKey: `razorpay:${eventId}`, kind: 'payment' } }).catch(() => {})
  }
  return { status: applied ? 'applied' : 'duplicate' }
}

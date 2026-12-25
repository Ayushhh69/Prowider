// POST /api/webhook/razorpay
// Razorpay calls this when a payment link is paid. The body is trusted only
// after its HMAC-SHA256 signature (X-Razorpay-Signature, keyed with
// RAZORPAY_WEBHOOK_SECRET) matches the raw bytes. Redeliveries are harmless:
// the event id is remembered and a payment is applied once.
import { NextRequest } from 'next/server'
import { handleRazorpayEvent, type RazorpayEvent } from '@/lib/billing'
import { razorpayConfig } from '@/lib/config'
import { HttpError, json, route } from '@/lib/http'
import { log } from '@/lib/log'
import { verifyHmacHex } from '@/lib/token'

export const POST = route(
  'webhook/razorpay',
  async (req: NextRequest) => {
    const config = razorpayConfig()
    if (!config) throw new HttpError(503, 'Billing is not configured')

    const raw = await req.text()
    if (!verifyHmacHex(raw, req.headers.get('x-razorpay-signature'), config.webhookSecret)) {
      log.warn('razorpay_bad_signature')
      throw new HttpError(401, 'Invalid signature')
    }

    let event: RazorpayEvent
    try {
      event = JSON.parse(raw)
    } catch {
      throw new HttpError(400, 'Body is not JSON')
    }
    const result = await handleRazorpayEvent(event, req.headers.get('x-razorpay-event-id'))
    log.info('razorpay_event', { type: event.event, ...result })
    return json({ ok: true, ...result })
  },
  { crossSite: true }
)

// src/app/api/webhook/reset-quota/route.ts
//
// WEBHOOK IDEMPOTENCY
// ───────────────────────────────────────────────────────────────────
// The caller must include an `idempotency_key` (UUID) in the request body.
// On first call: quota is reset and the key is stored in `webhook_events`.
// On repeat calls with the same key: the key is found, nothing is changed,
// and we return 200 (success) to the caller — idempotent by design.
//
// This prevents quota from being reset multiple times if the payment gateway
// retries the webhook due to a timeout or network error.
// ───────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { broadcast } from '@/lib/sse'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { idempotency_key } = body

    if (!idempotency_key || typeof idempotency_key !== 'string') {
      return NextResponse.json(
        { error: 'idempotency_key is required in request body' },
        { status: 400 }
      )
    }

    // ── Check if this webhook was already processed ───────────────────────
    const existing = await prisma.webhookEvent.findUnique({
      where: { idempotencyKey: idempotency_key },
    })

    if (existing) {
      return NextResponse.json(
        {
          success: true,
          duplicate: true,
          message: 'Webhook already processed — no changes made',
          processedAt: existing.processedAt,
        },
        { status: 200 }
      )
    }

    // ── Process: reset all provider quotas to 10 ──────────────────────────
    await prisma.$transaction([
      // Reset monthly quota on all providers
      prisma.provider.updateMany({ data: { monthlyQuota: 10 } }),
      // Record this webhook key to prevent reprocessing
      prisma.webhookEvent.create({ data: { idempotencyKey: idempotency_key } }),
    ])

    // ── Broadcast quota reset to dashboards ───────────────────────────────
    broadcast('quota_reset', { message: 'Provider quotas have been reset to 10' })

    return NextResponse.json(
      {
        success: true,
        duplicate: false,
        message: 'Quota reset successful for all providers',
      },
      { status: 200 }
    )
  } catch (err) {
    console.error('POST /api/webhook/reset-quota error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

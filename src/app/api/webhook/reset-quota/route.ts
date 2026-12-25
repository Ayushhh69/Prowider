// src/app/api/webhook/reset-quota/route.ts
//
// Opens a fresh quota window for every provider, once per idempotency key.
// Billing cycles now roll over by themselves (lib/billing/cycle.ts); this
// stays as the operator's override and for machines that already call it.
//
// Who may call it:
//  - a machine that sends WEBHOOK_SECRET in the `x-webhook-secret` header, or
//  - a signed-in admin (the admin screen's button).
// Nobody else, in any environment. Without WEBHOOK_SECRET the machine path is
// closed and only an admin session works.
//
// Idempotency: the caller sends an `idempotency_key`. The first call stores it
// in `webhook_events`; its `processed_at` IS the reset. A repeated key changes
// nothing and still answers 200, so a retry after a timeout is safe.
import { currentUser } from '@/lib/auth'
import { body, HttpError, json, route } from '@/lib/http'
import { quotaResetBody, resetQuota, webhookSecretMatches, WEBHOOK_SECRET_HEADER } from '@/lib/quotaReset'

export const POST = route(
  'webhook/reset-quota',
  async (req) => {
    const header = req.headers.get(WEBHOOK_SECRET_HEADER)
    if (header !== null) {
      if (!webhookSecretMatches(header)) throw new HttpError(401, 'Invalid webhook secret')
    } else {
      const user = await currentUser()
      if (!user) throw new HttpError(401, 'Send the webhook secret, or sign in as an admin')
      if (user.role !== 'admin') throw new HttpError(403, 'Admins only')
      // A browser call rides on the cookie, so it must come from this site
      const origin = req.headers.get('origin')
      if (origin && new URL(origin).host !== (req.headers.get('x-forwarded-host') ?? req.headers.get('host'))) throw new HttpError(403, 'Cross-site request refused')
    }

    const { idempotency_key } = await body(req)
    if (!idempotency_key || typeof idempotency_key !== 'string' || idempotency_key.length > 200) {
      throw new HttpError(400, 'idempotency_key is required in request body')
    }
    // ── Reset once per key; a repeated key is a no-op ─────────────────────
    return json(quotaResetBody(await resetQuota(idempotency_key)))
  },
  { crossSite: true }
)

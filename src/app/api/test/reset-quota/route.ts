// src/app/api/test/reset-quota/route.ts
// The Test Tools button: runs the same quota reset as
// POST /api/webhook/reset-quota, with the same idempotency key rule, on the
// admin's session, so the browser never has to hold the webhook secret.
// Only exists when ENABLE_TEST_TOOLS=1, and only for an admin.

import { body, HttpError, json, requireAdmin, route } from '@/lib/http'
import { quotaResetBody, resetQuota } from '@/lib/quotaReset'
import { testToolsDisabledResponse, testToolsEnabled } from '@/lib/testTools'

export const POST = route('test/reset-quota', async (req) => {
  if (!testToolsEnabled()) return testToolsDisabledResponse()
  await requireAdmin()
  const { idempotency_key } = await body(req)
  if (!idempotency_key || typeof idempotency_key !== 'string' || idempotency_key.length > 200) {
    throw new HttpError(400, 'idempotency_key is required in request body')
  }
  return json(quotaResetBody(await resetQuota(idempotency_key)))
})

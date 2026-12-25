// POST /api/billing/checkout { planId } -> { url } of the hosted payment page.
// Provider accounts only. 503 with a plain message when payment is not configured.
import { BillingError, startCheckout } from '@/lib/billing'
import { body, HttpError, json, requireProvider, route } from '@/lib/http'

export const POST = route('billing/checkout', async (req) => {
  const user = await requireProvider()
  const planId = Number((await body(req)).planId)
  if (!Number.isInteger(planId) || planId <= 0) throw new HttpError(400, 'Choose a plan.')
  try {
    return json(await startCheckout(user.providerId, planId))
  } catch (err) {
    if (err instanceof BillingError) throw new HttpError(err.status, err.message)
    throw err
  }
})

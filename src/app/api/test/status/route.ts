// src/app/api/test/status/route.ts
// Lets the /test-tools page ask whether the test tooling is switched on.
// 404 when ENABLE_TEST_TOOLS is not 1, like every other test-only route; admin only.

import { json, requireAdmin, route } from '@/lib/http'
import { testToolsDisabledResponse, testToolsEnabled } from '@/lib/testTools'

export const dynamic = 'force-dynamic'

export const GET = route('test/status', async () => {
  if (!testToolsEnabled()) return testToolsDisabledResponse()
  await requireAdmin()
  return json({ enabled: true })
})

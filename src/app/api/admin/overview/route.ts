// GET /api/admin/overview?days=30 -> the operator's figures. Admin only.
import { NextRequest } from 'next/server'
import { operatorOverview } from '@/lib/analytics'
import { json, requireAdmin, route } from '@/lib/http'

export const dynamic = 'force-dynamic'

export const GET = route('admin/overview', async (req: NextRequest) => {
  await requireAdmin()
  const days = parseInt(req.nextUrl.searchParams.get('days') ?? '30', 10)
  return json(await operatorOverview([7, 30, 90].includes(days) ? days : 30))
})

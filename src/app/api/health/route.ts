// GET /api/health -> 200 when the app can reach its database, 503 when it cannot.
// For uptime checks and load balancers. Says nothing about configuration or data.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { log } from '@/lib/log'

export const dynamic = 'force-dynamic'

export async function GET() {
  const started = Date.now()
  try {
    await prisma.$queryRaw`SELECT 1`
    return NextResponse.json({ status: 'ok', database: 'up', latencyMs: Date.now() - started, time: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    log.error('health_check_failed', { err })
    return NextResponse.json({ status: 'down', database: 'down', time: new Date().toISOString() }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}

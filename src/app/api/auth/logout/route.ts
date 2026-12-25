// POST /api/auth/logout -> clears the session cookie
import { NextResponse } from 'next/server'
import { clearedSessionCookie } from '@/lib/auth'
import { route } from '@/lib/http'

export const POST = route('auth/logout', async () => {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(clearedSessionCookie)
  return res
})

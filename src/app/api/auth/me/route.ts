// GET /api/auth/me -> the signed-in user, or 401
import { json, requireUser, route } from '@/lib/http'

export const dynamic = 'force-dynamic'

export const GET = route('auth/me', async () => json(await requireUser()))

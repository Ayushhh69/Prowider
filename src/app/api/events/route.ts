// src/app/api/events/route.ts
// Server-Sent Events endpoint for the dashboards. Signed-in users only: an
// admin stream gets every event, a provider stream only its own (lib/sse.ts).
import { randomUUID } from 'crypto'
import { requireUser, route } from '@/lib/http'
import { addClient, removeClient } from '@/lib/sse'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export const GET = route('events', async () => {
  const user = await requireUser()
  const clientId = randomUUID()

  const stream = new ReadableStream({
    start(controller) {
      addClient({ id: clientId, controller, role: user.role, providerId: user.providerId })
      // An initial message so the client knows the connection is alive
      controller.enqueue(new TextEncoder().encode(`event: connected\ndata: ${JSON.stringify({ clientId })}\n\n`))
    },
    cancel() {
      // Client disconnected (tab closed, navigation, etc.)
      removeClient(clientId)
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // Disable Nginx buffering for SSE
    },
  })
})

// src/app/api/events/route.ts
// Server-Sent Events endpoint.
// The dashboard connects here and stays connected.
// When a new lead is assigned, broadcast() in sse.ts pushes a message
// to every connected client without them needing to poll or refresh.

import { NextResponse } from 'next/server'
import { addClient, removeClient } from '@/lib/sse'
import { randomUUID } from 'crypto'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  const clientId = randomUUID()

  const stream = new ReadableStream({
    start(controller) {
      // Register this client
      addClient(clientId, controller)

      // Send an initial heartbeat so the client knows the connection is alive
      const heartbeat = new TextEncoder().encode(
        `event: connected\ndata: ${JSON.stringify({ clientId })}\n\n`
      )
      controller.enqueue(heartbeat)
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
}

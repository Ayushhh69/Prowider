// src/lib/sse.ts
// Server-Sent Events broadcast utility.
// Keeps a registry of active response streams and notifies all of them
// whenever a new lead is assigned.

type SSEClient = {
  id: string
  controller: ReadableStreamDefaultController
}

// Module-level registry of connected dashboard clients.
// In production with multiple server instances, replace this with
// Redis pub/sub or a similar external broadcast mechanism.
const clients = new Map<string, SSEClient>()

export function addClient(id: string, controller: ReadableStreamDefaultController) {
  clients.set(id, { id, controller })
}

export function removeClient(id: string) {
  clients.delete(id)
}

export function broadcast(event: string, data: unknown) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  const encoded = new TextEncoder().encode(payload)

  for (const [id, client] of clients) {
    try {
      client.controller.enqueue(encoded)
    } catch {
      // Client disconnected — clean up
      clients.delete(id)
    }
  }
}

export function clientCount() {
  return clients.size
}

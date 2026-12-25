// src/lib/sse.ts
// Server-Sent Events broadcast utility.
// Keeps a registry of signed-in dashboard streams. An admin stream receives
// every event; a provider stream only the events addressed to its provider.
// Events carry ids only, never customer data: the dashboard re-fetches
// through the API, which applies the role check again.

type SSEClient = {
  id: string
  controller: ReadableStreamDefaultController
  role: 'admin' | 'provider'
  providerId: number | null
}

// Module-level registry of connected dashboard clients.
// In production with multiple server instances, replace this with
// Redis pub/sub or a similar external broadcast mechanism.
const clients = new Map<string, SSEClient>()

export function addClient(client: SSEClient) {
  clients.set(client.id, client)
}

export function removeClient(id: string) {
  clients.delete(id)
}

/** `providerIds`: who the event concerns. Omitted: every signed-in stream gets it. */
export function broadcast(event: string, data: Record<string, unknown>, providerIds?: number[]) {
  const encoder = new TextEncoder()

  for (const [id, client] of clients) {
    let payload = data
    if (client.role !== 'admin') {
      if (providerIds && (client.providerId === null || !providerIds.includes(client.providerId))) continue
      // A provider never learns which other providers share a lead
      payload = { ...data, providerIds: undefined }
    }
    try {
      client.controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`))
    } catch {
      // Client disconnected — clean up
      clients.delete(id)
    }
  }
}

export function clientCount() {
  return clients.size
}

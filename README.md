# Prowider — Mini Lead Distribution System

A full-stack lead generation and distribution platform built with Next.js, PostgreSQL, and Prisma.

## Tech Stack

- **Frontend**: Next.js 14 (App Router)
- **Database**: PostgreSQL + Prisma ORM
- **Real-time**: Server-Sent Events (SSE)
- **Language**: TypeScript

---

## Setup Instructions

### Prerequisites
- Node.js 18+
- PostgreSQL 14+ running locally (or a hosted instance)

### 1. Clone and install

```bash
git clone <your-repo-url>
cd prowider
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env and set your DATABASE_URL
```

### 3. Run migrations and seed

```bash
npm run db:generate   # Generate Prisma client
npm run db:migrate    # Run migrations (creates all tables)
npm run db:seed       # Seed 3 services, 8 providers, allocation state
```

### 4. Start the dev server

```bash
npm run dev
# Open http://localhost:3000
```

### 5. For production

```bash
npm run build
npm run start
```

---

## Pages

| Route | Description |
|---|---|
| `/` | Landing page with system overview |
| `/request-service` | Customer lead submission form |
| `/dashboard` | Real-time provider dashboard |
| `/test-tools` | Webhook simulation & stress testing panel |

---

## Algorithm Explanation

### Allocation Algorithm

Each lead must be assigned to **exactly 3 providers**. The algorithm runs inside a single atomic database transaction with `Serializable` isolation.

**Step 1 — Mandatory assignment:**
- Service 1 → Provider 1 is always assigned first
- Service 2 → Provider 5 is always assigned first
- Service 3 → Provider 1 AND Provider 4 are assigned first

If a mandatory provider has hit their monthly quota (10 leads), they are skipped and an extra slot is pulled from the pool.

**Step 2 — Fair pool allocation:**
After mandatory providers are placed, remaining slots are filled from a service-specific pool using **round-robin rotation**:

- Service 1 pool: [2, 3, 4]
- Service 2 pool: [6, 7, 8]
- Service 3 pool: [2, 3, 5, 6, 7, 8]

The rotation index is stored in the `allocation_state` table, so it **persists across server restarts**. Providers at quota are skipped without advancing the index unfairly.

**Result**: Over time, pool providers receive an equal number of leads. No provider is repeatedly favored.

---

### Concurrency Handling

The critical section is the allocation step — if two requests for the same service arrive simultaneously, they could read the same `last_index` and assign the same provider twice.

**Solution**: `SELECT FOR UPDATE` on the `allocation_state` row.

```sql
SELECT id, last_index FROM allocation_state WHERE service_id = $1 FOR UPDATE
```

This lock means only one transaction can hold the row at a time. The second concurrent request will wait until the first commits, then proceed with the updated index. Combined with `Serializable` transaction isolation, this prevents:
- Index corruption
- Duplicate provider assignments
- Quota over-counting

**Database-level uniqueness**: The `lead_assignments` table has a `UNIQUE(lead_id, provider_id)` constraint as a final safety net.

---

### Webhook Idempotency

The quota-reset webhook requires an `idempotency_key` (UUID) from the caller.

**Flow:**
1. Check `webhook_events` table for the key
2. If found → return `{ success: true, duplicate: true }`, do nothing
3. If not found → reset all provider quotas to 10, insert the key, return success

This means calling the webhook 100 times with the same key has the same effect as calling it once. The payment gateway can safely retry on timeout without causing duplicate quota resets.

---

### Duplicate Lead Prevention

The `leads` table has a database-level unique constraint:

```sql
UNIQUE(phone, service_id)
```

This means the same phone number cannot submit two leads for the same service, even under concurrent requests. The application catches the `P2002` Prisma error and returns a `409 Conflict` with a user-friendly message.

---

### Real-Time Updates

The dashboard uses **Server-Sent Events (SSE)**:

1. Dashboard connects to `GET /api/events` and keeps the connection open
2. When a lead is created (`POST /api/leads`), `broadcast()` pushes a `lead_assigned` event to all connected clients
3. The dashboard receives the event, flashes the affected provider cards, and re-fetches updated data

SSE is simpler than WebSockets and requires no additional server infrastructure — it works over standard HTTP.

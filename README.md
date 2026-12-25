# Prowider — Lead Marketplace for Local Service Providers

Customers send one request; up to three local providers receive it as a lead, work it, and are billed by plan. An operator watches conversion, delivery and revenue.

## Tech Stack

- Next.js 16 (app router), React 18, TypeScript
- Prisma 5 on PostgreSQL
- nodemailer for SMTP; SMS, WhatsApp and Razorpay are plain HTTP calls, so there is no vendor SDK
- No paid service or third-party account is needed to run it locally

## Setup

### Prerequisites
Node 20 or later (the tests use Node's built-in runner; Node 22.18+ or 24 runs the TypeScript the tests import) and a PostgreSQL database.

### 1. Install
```bash
npm install
```

### 2. Configure
```bash
cp .env.example .env
```
Fill in at least `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. `.env.example` documents every variable; the table below is the summary. `.env` is gitignored: never commit it.

| Feature | Variables | When unset |
| --- | --- | --- |
| Required | `DATABASE_URL`, `APP_URL`, `SESSION_SECRET` (32+ characters), `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Nobody can sign in without `SESSION_SECRET`; no admin exists without the two admin values |
| Email (SMTP) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Email is "not configured": each skipped message is recorded, password-reset links cannot be sent |
| SMS and phone codes | `SMS_HTTP_URL`, `SMS_HTTP_AUTH`, `SMS_HTTP_AUTH_HEADER`, `SMS_HTTP_BODY`, `SMS_HTTP_FORMAT`, `PHONE_VERIFICATION` | In development the code is shown on screen, labelled; in production the request form is closed unless `PHONE_VERIFICATION=off` |
| WhatsApp | `WHATSAPP_HTTP_URL` and the same four companions | Not configured; nothing is attempted |
| Billing (Razorpay) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Billing is "not configured": an admin assigns plans and records payments by hand |
| Quota and matching | `BASE_MONTHLY_QUOTA` (10), `MIN_PROVIDERS_PER_LEAD` (3), `DUPLICATE_WINDOW_DAYS` (30) | The defaults in brackets |
| Operations | `WEBHOOK_SECRET`, `ENABLE_TEST_TOOLS`, `TRUST_PROXY` | Reset webhook is admin-only; test tools are off; `X-Forwarded-For` is trusted |

### 3. Migrate, seed, create the admin
```bash
npx prisma migrate deploy     # applies every migration
npm run db:seed               # development only: example services, providers and plans; wipes existing rows
npm run admin:create          # creates or updates the admin from ADMIN_EMAIL / ADMIN_PASSWORD
```
The seed refuses to run with `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=1`. The plans it creates carry **example prices** (flagged in the database and on screen): edit them under Billing before taking money.

**A database that was created earlier with `prisma db push`** has no migration history. Baseline it once, then deploy:
```bash
npx prisma migrate resolve --applied 20260518101728_init
# only if lead_assignments already has the status columns:
npx prisma migrate resolve --applied 20261224090000_lead_assignment_status
npx prisma migrate deploy
```
The first migration used to be SQLite SQL and could not be applied to PostgreSQL (`P3019`); it has been regenerated for PostgreSQL from the same schema.

### 4. Run
```bash
npm run dev          # http://localhost:3000
npm run build && npm start
```

## Roles

| Who | Signs in | Sees and does |
| --- | --- | --- |
| Customer | No | Sends a request (phone confirmed by a one-time code), tracks it with reference and phone, reviews a provider once that provider marks the job won |
| Provider | Email and password | Only its own leads: status, private note, follow-up date, bad-lead report, CSV export; its profile, areas, pause switch, plan and payments |
| Admin | Email and password | Everything: overview, all leads, providers and applications, disputes, plans and payments, test tools, the quota reset |

Passwords are hashed with scrypt. The session is a signed, http-only, SameSite cookie; the user is re-read from the database on every request, and changing or resetting a password signs out every other session. Every API route checks the role on the server, including the event stream, the CSV export and the status change.

## Pages

| Route | For |
| --- | --- |
| `/` | Customers: what the service does |
| `/request-service` | The request form, with the phone code step and the receipt |
| `/track` | Look a request up by reference and phone; leave a review |
| `/providers`, `/providers/[id]` | Public provider list and profiles with reviews |
| `/apply` | A provider applies; an admin approves before any lead is sent |
| `/login`, `/forgot-password`, `/reset-password` | Sign in and password reset by email |
| `/dashboard` | The lead ledger: a provider's own leads, or every provider for an admin |
| `/account` | Provider: availability, areas, profile, plan, payments, password |
| `/admin` | Operator overview: conversion, reply time, unplaced requests, delivery failures, revenue |
| `/admin/providers`, `/admin/disputes`, `/admin/billing` | Manage providers, decide bad-lead reports, plans and payments |
| `/test-tools` | Admin only, and only with `ENABLE_TEST_TOOLS=1` |
| `/terms`, `/privacy` | Drafts for the owner's legal review |
| `/api/health` | Liveness and database check, for a load balancer |

## How it works

### Allocation
A lead goes to up to three providers (`MIN_PROVIDERS_PER_LEAD`, default 3: all three or the request is recorded as unplaced). The lead row, the rotation cursor and the assignments are written in one transaction.

1. **Who can take it.** Providers that are approved, not paused, serve the service, cover the city or pincode (no areas set means everywhere), and have quota or a credit left.
2. **Mandatory providers first.** A service can name providers that always get its leads (`provider_services.mandatory`); one at its limit is skipped.
3. **Round-robin for the rest.** The remaining places rotate through the service's pool. The cursor lives in `allocation_state`, survives restarts, and rests just past the last provider picked, so a skipped provider never costs the next one its turn.

Which providers serve which service is data (`provider_services`), edited under Admin → Providers. The planning is a pure function in `src/lib/allocation.ts`, tested without a database.

**Quota.** A provider's limit for the cycle is its plan's lead count, or `BASE_MONTHLY_QUOTA` without a paid plan. A paid month starts when the payment is recorded and lasts one month; after it lapses the provider falls back to the base number. Credits (top-ups, accepted bad-lead reports) are spent only after the monthly leads are used and do not expire.

### Concurrency Handling

The critical section is the allocation step — if two requests arrive simultaneously, they could read the same `last_index` and the same quota counts, and assign the same provider twice or push a provider past its limit.

**Solution**: every allocation first locks the `allocation_state` rows.

```sql
SELECT id, service_id, last_index FROM allocation_state ORDER BY id FOR UPDATE
```

Only one transaction can hold the rows at a time. The second concurrent request waits until the first commits, then proceeds with the updated index and the updated quota counts. All rows are locked, not just the service's own, because services share providers (Provider 1 serves Services 1 and 3). The transaction runs at `Read Committed`: under `Serializable`, PostgreSQL aborts the waiting transaction with a serialization failure instead of letting it continue. This prevents:
- Index corruption
- Duplicate provider assignments
- Quota over-counting

**Database-level uniqueness**: The `lead_assignments` table has a `UNIQUE(lead_id, provider_id)` constraint as a final safety net.

---

### Lead quality

- **Phone code.** The form sends a 6-digit code (10 minutes, 5 attempts) through the SMS gateway. Without a gateway, development shows the code on screen in a labelled notice; production closes the form unless `PHONE_VERIFICATION=off`, in which case leads are marked "not verified".
- **Duplicates.** The same phone cannot ask for the same service twice within `DUPLICATE_WINDOW_DAYS`. The check runs inside the allocation lock, so five simultaneous copies produce one lead.
- **Screening.** A hidden field for bots, plus flags the provider sees (links in the text, repeated characters, the same text from another number).
- **Rate limits** on the request form, the lookup, the phone code, sign-in, password reset and applications, stored in the database so they hold across instances.
- **Bad leads.** A provider can report a lead within 14 days; if an admin accepts, one credit is returned.

### Delivery
When a lead is assigned the provider is told by email, and by SMS or WhatsApp where a gateway is set. Every attempt is stored (`notifications`: channel, sent, failed or skipped, and why) and shown under Admin → Overview. A message is recorded as sent only when the transport accepted it, and a failure never fails the lead.

### Billing
Razorpay hosted Payment Links: the provider picks a plan or a top-up, pays on Razorpay's page, and the signed `payment_link.paid` webhook at `/api/webhook/razorpay` activates it. The signature is verified against the raw body and each event is applied once. Payments are one-off: a plan payment buys one month and does not renew by itself.

### Quota reset webhook
`POST /api/webhook/reset-quota` with an `idempotency_key` starts a new quota window for every provider, once per key. It needs the `x-webhook-secret` header matching `WEBHOOK_SECRET`, or a signed-in admin. With billing in use the billing cycle replaces it; it stays for manual resets.

```bash
curl -X POST http://localhost:3000/api/webhook/reset-quota \
  -H "Content-Type: application/json" \
  -H "x-webhook-secret: $WEBHOOK_SECRET" \
  -d '{"idempotency_key":"<uuid>"}'
```

### Real-time updates
The dashboard listens on `GET /api/events` (server-sent events). An event says only that something changed and for whom; the page then re-fetches what its role may see. The listener registry is in memory, so with more than one server instance live updates reach only the clients of the instance that handled the change; the data itself is always correct on reload.

## Tests

```bash
npm run typecheck
npm test                    # unit tests, no database
npm run test:integration    # against a running app and a real PostgreSQL
```
The integration tests reset the database they are pointed at, so use a throwaway one. They expect the app on `http://localhost:5303` (override with `TEST_BASE_URL`) started with the fake gateways from `tests/helpers/fakes.mjs` (a local SMTP server and HTTP stand-ins for SMS, WhatsApp and Razorpay), `ENABLE_TEST_TOOLS=1` and `TRUST_PROXY=1`. `.github/workflows/ci.yml` shows the full sequence: type check, unit tests, migrate, build, start the fakes and the app, integration tests.

## Deploying

`next build` does not touch the database. Before deploying code that needs a schema change:
```bash
DATABASE_URL="<production url>" npx prisma migrate deploy
```
Then set the environment (see the table), run `npm run admin:create` once, replace the example plan prices, and leave `ENABLE_TEST_TOOLS` unset. Set `TRUST_PROXY=0` if the Node server faces the internet without a proxy. The terms and privacy pages are drafts: have them completed and approved before opening to the public.

## Design
The interface follows the system locked in `design.md` (Hallmark theme Ink: white paper, plain black type, hairline rules, one teal for what is live or open). Tokens live in `src/app/tokens.css`.

// prisma/seed.ts
// Resets the database to the demo state: 3 services, 8 providers, the
// allocation rules, example plans and the admin from the environment.
// It DELETES all existing leads, accounts and payments first, so it refuses
// to run in production unless SEED_ALLOW_PRODUCTION=1 is set.
import { PrismaClient } from '@prisma/client'
import { ensureAdmin } from './admin'
import { MANDATORY, POOL } from '../src/lib/allocation'

const prisma = new PrismaClient()

// EXAMPLE PRICES. Placeholders so the screens have something to show; they are
// marked `isExample` and labelled "example" in the app until the owner edits
// them under Admin > Billing. Amounts are in paise (INR minor units).
const EXAMPLE_PLANS = [
  { code: 'starter', name: 'Starter', kind: 'monthly', leads: 10, priceMinor: 99900 },
  { code: 'growth', name: 'Growth', kind: 'monthly', leads: 30, priceMinor: 249900 },
  { code: 'pro', name: 'Pro', kind: 'monthly', leads: 100, priceMinor: 699900 },
  { code: 'topup-5', name: 'Top-up: 5 leads', kind: 'topup', leads: 5, priceMinor: 59900 },
]

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== '1') {
    throw new Error('The seed deletes all data. Refusing to run with NODE_ENV=production (set SEED_ALLOW_PRODUCTION=1 to override).')
  }
  console.log('Seeding database...')

  // Clear existing data in dependency order
  await prisma.review.deleteMany()
  await prisma.dispute.deleteMany()
  await prisma.notification.deleteMany()
  await prisma.payment.deleteMany()
  await prisma.leadAssignment.deleteMany()
  await prisma.lead.deleteMany()
  await prisma.unplacedLead.deleteMany()
  await prisma.allocationState.deleteMany()
  await prisma.webhookEvent.deleteMany()
  await prisma.otpCode.deleteMany()
  await prisma.rateLimit.deleteMany()
  await prisma.user.deleteMany()
  await prisma.providerService.deleteMany()
  await prisma.provider.deleteMany()
  await prisma.plan.deleteMany()
  await prisma.service.deleteMany()

  // Create 3 services
  for (const id of [1, 2, 3]) await prisma.service.create({ data: { id, name: `Service ${id}` } })

  // Create 8 providers
  for (let i = 1; i <= 8; i++) {
    await prisma.provider.create({ data: { id: i, name: `Provider ${i}`, monthlyQuota: 10 } })
  }

  // The allocation rules: mandatory providers first, then the round-robin pool in order
  for (const serviceId of [1, 2, 3]) {
    await prisma.providerService.createMany({
      data: [
        ...MANDATORY[serviceId].map((providerId, position) => ({ providerId, serviceId, mandatory: true, position })),
        ...POOL[serviceId].map((providerId, position) => ({ providerId, serviceId, mandatory: false, position })),
      ],
    })
  }

  // Round-robin index per service, starting at 0
  await prisma.allocationState.createMany({ data: [1, 2, 3].map((serviceId) => ({ serviceId, lastIndex: 0 })) })

  await prisma.plan.createMany({ data: EXAMPLE_PLANS.map((p) => ({ ...p, currency: 'INR', isExample: true })) })

  // Rows above were inserted with explicit ids: move the sequences past them
  for (const table of ['services', 'providers']) {
    await prisma.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT MAX(id) FROM ${table}))`)
  }

  await ensureAdmin(prisma)
  console.log('Seed complete: 3 services, 8 providers, 4 example plans.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

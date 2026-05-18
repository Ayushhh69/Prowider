// prisma/seed.ts
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Seeding database...')

  // Clear existing data in correct order
  await prisma.leadAssignment.deleteMany()
  await prisma.lead.deleteMany()
  await prisma.allocationState.deleteMany()
  await prisma.webhookEvent.deleteMany()
  await prisma.provider.deleteMany()
  await prisma.service.deleteMany()

  // Create 3 services
  const service1 = await prisma.service.create({ data: { id: 1, name: 'Service 1' } })
  const service2 = await prisma.service.create({ data: { id: 2, name: 'Service 2' } })
  const service3 = await prisma.service.create({ data: { id: 3, name: 'Service 3' } })

  console.log('✅ Services created')

  // Create 8 providers
  for (let i = 1; i <= 8; i++) {
    await prisma.provider.create({
      data: { id: i, name: `Provider ${i}`, monthlyQuota: 10 },
    })
  }

  console.log('✅ Providers created')

  // Create allocation state rows for each service (round-robin index starts at 0)
  await prisma.allocationState.createMany({
    data: [
      { serviceId: service1.id, lastIndex: 0 },
      { serviceId: service2.id, lastIndex: 0 },
      { serviceId: service3.id, lastIndex: 0 },
    ],
  })

  console.log('✅ Allocation state initialized')
  console.log('🎉 Seed complete!')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

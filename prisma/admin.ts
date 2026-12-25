// prisma/admin.ts
// Creates or updates the admin account from ADMIN_EMAIL and ADMIN_PASSWORD.
// Run with `npm run admin:create`. Touches nothing else, so it is safe on a
// database with real data. There is no built-in password: without the two
// variables no admin is created.
import { PrismaClient } from '@prisma/client'
import { hashPassword, passwordProblem } from '../src/lib/token'

export async function ensureAdmin(prisma: PrismaClient): Promise<string | null> {
  const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD ?? ''
  if (!email || !password) {
    console.log('No admin created: set ADMIN_EMAIL and ADMIN_PASSWORD, then run `npm run admin:create`.')
    return null
  }
  const problem = passwordProblem(password)
  if (problem) throw new Error(`ADMIN_PASSWORD: ${problem}`)
  const passwordHash = await hashPassword(password)
  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { passwordHash, role: 'admin', providerId: null, sessionVersion: { increment: 1 } } })
  } else {
    await prisma.user.create({ data: { email, passwordHash, role: 'admin' } })
  }
  console.log(`Admin account ready: ${email}`)
  return email
}

if (require.main === module) {
  const prisma = new PrismaClient()
  ensureAdmin(prisma)
    .catch((e) => {
      console.error(e)
      process.exit(1)
    })
    .finally(() => prisma.$disconnect())
}

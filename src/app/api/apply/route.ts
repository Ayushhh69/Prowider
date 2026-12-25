// POST /api/apply { name, email, password, phone?, city, serviceIds, about? }
// A business applies to become a provider. The provider row is created as
// 'pending': it can sign in and complete its profile, but receives no leads
// until an admin approves it.
import { prisma } from '@/lib/db'
import { isEmail, normalizeEmail } from '@/lib/auth'
import { baseQuota, sessionSecret } from '@/lib/config'
import { body, clientIp, HttpError, json, limit, route, str } from '@/lib/http'
import { isValidPhone, normalizePhone } from '@/lib/leads'
import { cleanServiceIds } from '@/lib/providerInput'
import { LIMITS } from '@/lib/rateLimit'
import { screenLead } from '@/lib/screening'
import { hashPassword, passwordProblem } from '@/lib/token'

export const POST = route('apply', async (req) => {
  if (!sessionSecret()) throw new HttpError(503, 'Accounts are not configured on this server.')
  const data = await body(req)
  const name = str(data.name, 100)
  const city = str(data.city, 80)
  const about = str(data.about, 600)
  const email = normalizeEmail(data.email)
  const phone = typeof data.phone === 'string' ? data.phone.trim() : ''
  const fields: Record<string, string> = {}
  if (name.length < 2) fields.name = 'Enter the business name.'
  if (!isEmail(email)) fields.email = 'Enter an email address to sign in with.'
  const problem = passwordProblem(data.password)
  if (problem) fields.password = problem
  if (city.length < 2) fields.city = 'Enter the city you work from.'
  if (phone && !isValidPhone(phone)) fields.phone = 'Use 7 to 15 digits. A leading + is allowed.'
  const first = Object.values(fields)[0]
  if (first) throw new HttpError(400, first, { fields })
  const serviceIds = cleanServiceIds(data.serviceIds)

  await limit('apply-ip', clientIp(req), LIMITS.applyPerIp)
  if (screenLead({ name, description: about || 'no description given', city, honeypot: data.website }).reject) throw new HttpError(422, 'This application could not be accepted.')

  const known = await prisma.service.count({ where: { id: { in: serviceIds } } })
  if (known !== serviceIds.length) throw new HttpError(400, 'Choose from the listed services.')
  if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, 'That email already has an account. Sign in instead.', { fields: { email: 'That email already has an account.' } })

  const passwordHash = await hashPassword(data.password as string)
  try {
    const provider = await prisma.$transaction(async (tx) => {
      const created = await tx.provider.create({
        data: { name, city, about, status: 'pending', monthlyQuota: baseQuota(), contactEmail: email, contactPhone: phone ? normalizePhone(phone) : null },
      })
      for (const serviceId of serviceIds) {
        const last = await tx.providerService.aggregate({ where: { serviceId, mandatory: false }, _max: { position: true } })
        await tx.providerService.create({ data: { providerId: created.id, serviceId, mandatory: false, position: (last._max.position ?? -1) + 1 } })
      }
      await tx.user.create({ data: { email, passwordHash, role: 'provider', providerId: created.id } })
      return created
    })
    return json({ id: provider.id, status: provider.status }, 201)
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') throw new HttpError(409, 'That email already has an account. Sign in instead.')
    throw err
  }
})

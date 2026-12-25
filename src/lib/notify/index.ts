// src/lib/notify/index.ts
// Lead delivery. Three channels behind one interface: email (SMTP), SMS and
// WhatsApp (each a plain HTTP gateway). A channel without its environment
// variables is "not configured" and sends nothing.
//
// Rules this file keeps:
//  - A message counts as sent only when the transport accepted it.
//  - Every attempt is written to `notifications` with its outcome, so the
//    operator sees failures.
//  - Nothing here throws to the caller: a delivery problem never fails a lead.

import nodemailer from 'nodemailer'
import { prisma } from '../db'
import { appUrl, httpChannelConfig, smtpConfig, type HttpChannelConfig } from '../config'
import { log } from '../log'

export type ChannelName = 'email' | 'sms' | 'whatsapp'
export type Message = { to: string; subject: string; text: string }

export interface Channel {
  name: ChannelName
  configured(): boolean
  /** Resolves only when the transport accepted the message; throws otherwise. */
  send(message: Message): Promise<void>
}

const emailChannel: Channel = {
  name: 'email',
  configured: () => smtpConfig() !== null,
  async send(message) {
    const config = smtpConfig()
    if (!config) throw new Error('Email is not configured')
    const transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.user ? { user: config.user, pass: config.pass } : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    })
    const info = await transport.sendMail({ from: config.from, to: message.to, subject: message.subject, text: message.text })
    if (!info.accepted || info.accepted.length === 0) throw new Error(`The mail server refused the recipient: ${info.response ?? 'no reason given'}`)
  },
}

/** `{{to}}` and `{{text}}` in the body template, escaped for JSON. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => JSON.stringify(values[key] ?? '').slice(1, -1))
}

export function httpRequestFor(config: HttpChannelConfig, message: Message): { url: string; init: RequestInit } {
  const filled = fillTemplate(config.body, { to: message.to, text: message.text, subject: message.subject })
  const headers: Record<string, string> = {}
  if (config.auth) headers[config.authHeader] = config.auth
  let payload = filled
  if (config.format === 'form') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    payload = new URLSearchParams(JSON.parse(filled) as Record<string, string>).toString()
  } else {
    headers['Content-Type'] = 'application/json'
  }
  return { url: config.url, init: { method: 'POST', headers, body: payload } }
}

function httpChannel(name: 'sms' | 'whatsapp', prefix: 'SMS' | 'WHATSAPP'): Channel {
  return {
    name,
    configured: () => httpChannelConfig(prefix) !== null,
    async send(message) {
      const config = httpChannelConfig(prefix)
      if (!config) throw new Error(`${prefix} is not configured`)
      const { url, init } = httpRequestFor(config, message)
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(`The ${name} gateway answered ${res.status}`)
    },
  }
}

export const channels: Record<ChannelName, Channel> = {
  email: emailChannel,
  sms: httpChannel('sms', 'SMS'),
  whatsapp: httpChannel('whatsapp', 'WHATSAPP'),
}

export function channelStatus(): Record<ChannelName, boolean> {
  return { email: channels.email.configured(), sms: channels.sms.configured(), whatsapp: channels.whatsapp.configured() }
}

export type DeliveryStatus = 'sent' | 'failed' | 'skipped'
type Refs = { kind: string; providerId?: number | null; leadId?: number | null }

/** One attempt on one channel, recorded whatever happens. Never throws. */
export async function deliver(channelName: ChannelName, message: Message | null, refs: Refs, skipReason = ''): Promise<DeliveryStatus> {
  const channel = channels[channelName]
  let status: DeliveryStatus
  let detail = ''

  if (!message || !message.to) {
    status = 'skipped'
    detail = skipReason || 'No address on file'
  } else if (!channel.configured()) {
    status = 'skipped'
    detail = `${channelName} is not configured`
  } else {
    try {
      await channel.send(message)
      status = 'sent'
    } catch (err) {
      status = 'failed'
      detail = err instanceof Error ? err.message.slice(0, 300) : 'Unknown error'
      log.warn('notification_failed', { channel: channelName, kind: refs.kind, providerId: refs.providerId, leadId: refs.leadId, detail })
    }
  }

  try {
    await prisma.notification.create({
      data: { channel: channelName, kind: refs.kind, recipient: message?.to ?? '', status, detail, providerId: refs.providerId ?? null, leadId: refs.leadId ?? null },
    })
  } catch (err) {
    log.error('notification_record_failed', { err })
  }
  return status
}

/**
 * Tells each assigned provider about a new lead: by email always (a missing
 * address or missing SMTP is recorded as skipped), and by SMS and WhatsApp
 * when those gateways are configured and the provider has a phone on file.
 */
export async function notifyLeadAssigned(leadId: number): Promise<void> {
  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: { service: true, assignments: { include: { provider: { include: { users: { select: { email: true }, take: 1, orderBy: { id: 'asc' } } } } } } },
    })
    if (!lead) return
    const reference = `PW-${String(lead.id).padStart(6, '0')}`

    await Promise.all(
      lead.assignments.map(async ({ provider }) => {
        const refs = { kind: 'lead_assigned', providerId: provider.id, leadId: lead.id }
        const email = provider.contactEmail || provider.users[0]?.email || ''
        const where = lead.pincode ? `${lead.city} ${lead.pincode}` : lead.city
        const text = [
          `New lead ${reference} for ${provider.name}`,
          '',
          `Service: ${lead.service.name}`,
          `Customer: ${lead.name}`,
          `Phone: ${lead.phone}${lead.phoneVerified ? ' (verified)' : ' (not verified)'}`,
          `Area: ${where}`,
          '',
          lead.description,
          '',
          `Open your leads: ${appUrl()}/dashboard`,
        ].join('\n')
        const short = `New ${lead.service.name} lead ${reference}: ${lead.name}, ${lead.phone}, ${where}. ${appUrl()}/dashboard`

        await deliver('email', email ? { to: email, subject: `New lead ${reference}: ${lead.service.name} in ${lead.city}`, text } : null, refs, 'The provider has no email address')
        for (const name of ['sms', 'whatsapp'] as const) {
          if (!channels[name].configured()) continue
          await deliver(name, provider.contactPhone ? { to: provider.contactPhone, subject: '', text: short } : null, refs, 'The provider has no phone number')
        }
      })
    )
  } catch (err) {
    log.error('notify_lead_assigned_failed', { leadId, err })
  }
}

// tests/helpers/fakes.mjs
// Local stand-ins for the outside world, for the integration tests and for
// running the app on a laptop. Nothing here talks to a real service.
//
//   node tests/helpers/fakes.mjs
//
//   SMTP sink            127.0.0.1:5325   accepts any mail and keeps it in memory
//   HTTP fakes           127.0.0.1:5326
//     POST /sms                 an SMS gateway: 200, or 500 while failing is switched on
//     POST /whatsapp            the same for WhatsApp
//     POST /razorpay/v1/payment_links   a payment-links API: returns { id, short_url }
//     GET  /_mail  /_sms  /_whatsapp  /_links     what was captured
//     POST /_control { failSms?, failSmtp?, failRazorpay?, reset? }
import net from 'node:net'
import http from 'node:http'

const SMTP_PORT = Number(process.env.FAKE_SMTP_PORT ?? 5325)
const HTTP_PORT = Number(process.env.FAKE_HTTP_PORT ?? 5326)

const state = { mail: [], sms: [], whatsapp: [], links: [], failSms: false, failSmtp: false, failRazorpay: false }

// ── SMTP: just enough of RFC 5321 for nodemailer to hand a message over ──
net
  .createServer((socket) => {
    let buffer = ''
    let inData = false
    let message = { from: '', to: [], data: '' }
    socket.setEncoding('utf8')
    socket.write('220 fake-smtp ready\r\n')
    socket.on('error', () => {})
    socket.on('data', (chunk) => {
      buffer += chunk
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n')
          if (end === -1) return
          message.data = buffer.slice(0, end)
          buffer = buffer.slice(end + 5)
          inData = false
          state.mail.push({ ...message, at: new Date().toISOString() })
          message = { from: '', to: [], data: '' }
          socket.write('250 OK: queued\r\n')
          continue
        }
        const nl = buffer.indexOf('\r\n')
        if (nl === -1) return
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 2)
        const verb = line.slice(0, 4).toUpperCase()
        if (verb === 'EHLO' || verb === 'HELO') socket.write('250-fake-smtp\r\n250 SIZE 10485760\r\n')
        else if (verb === 'MAIL') {
          message.from = line
          socket.write('250 OK\r\n')
        } else if (verb === 'RCPT') {
          if (state.failSmtp) socket.write('550 Mailbox unavailable\r\n')
          else {
            message.to.push(line.replace(/^RCPT TO:\s*<?([^>\s]+)>?.*$/i, '$1'))
            socket.write('250 OK\r\n')
          }
        } else if (verb === 'DATA') {
          inData = true
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n')
        } else if (verb === 'RSET') socket.write('250 OK\r\n')
        else if (verb === 'QUIT') {
          socket.write('221 Bye\r\n')
          socket.end()
        } else socket.write('250 OK\r\n')
      }
    })
  })
  .listen(SMTP_PORT, '127.0.0.1', () => console.log(`fake SMTP on 127.0.0.1:${SMTP_PORT}`))

// ── HTTP: the SMS / WhatsApp gateways, the payment-links API, the control surface ──
function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => resolve(raw))
  })
}

http
  .createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    const raw = await readBody(req)
    let body = null
    try {
      body = raw ? JSON.parse(raw) : null
    } catch {
      body = Object.fromEntries(new URLSearchParams(raw))
    }
    const path = req.url.split('?')[0]

    if (req.method === 'GET' && path === '/_mail') return send(200, state.mail)
    if (req.method === 'GET' && path === '/_sms') return send(200, state.sms)
    if (req.method === 'GET' && path === '/_whatsapp') return send(200, state.whatsapp)
    if (req.method === 'GET' && path === '/_links') return send(200, state.links)
    if (req.method === 'POST' && path === '/_control') {
      if (body?.reset) Object.assign(state, { mail: [], sms: [], whatsapp: [], links: [] })
      for (const key of ['failSms', 'failSmtp', 'failRazorpay']) if (typeof body?.[key] === 'boolean') state[key] = body[key]
      return send(200, { failSms: state.failSms, failSmtp: state.failSmtp, failRazorpay: state.failRazorpay })
    }
    if (req.method === 'POST' && (path === '/sms' || path === '/whatsapp')) {
      if (state.failSms) return send(500, { error: 'gateway down' })
      state[path.slice(1)].push({ ...body, auth: req.headers.authorization ?? null, at: new Date().toISOString() })
      return send(200, { accepted: true })
    }
    if (req.method === 'POST' && path === '/razorpay/v1/payment_links') {
      if (state.failRazorpay) return send(500, { error: { description: 'fake outage' } })
      const id = `plink_fake${String(state.links.length + 1).padStart(6, '0')}${Date.now().toString(36)}`
      const link = { id, short_url: `http://127.0.0.1:${HTTP_PORT}/pay/${id}`, amount: body.amount, currency: body.currency, reference_id: body.reference_id, callback_url: body.callback_url, notes: body.notes, auth: req.headers.authorization ?? null }
      state.links.push(link)
      return send(200, { id, short_url: link.short_url, status: 'created' })
    }
    if (req.method === 'GET' && path.startsWith('/pay/')) {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end('<!doctype html><title>Fake hosted checkout</title><h1>Fake hosted checkout</h1><p>This stands in for the payment provider. No money moves.</p>')
    }
    send(404, { error: 'not found' })
  })
  .listen(HTTP_PORT, '127.0.0.1', () => console.log(`fake HTTP gateways on 127.0.0.1:${HTTP_PORT}`))

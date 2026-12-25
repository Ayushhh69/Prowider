// src/lib/log.ts
// Structured logging: one JSON object per line on stdout/stderr, which every
// log collector can parse. Errors keep their name, message, code and stack.

type Fields = Record<string, unknown>

function serialiseError(err: unknown): Fields {
  if (err instanceof Error) {
    const extra = err as Error & { code?: unknown; meta?: unknown }
    return { name: err.name, message: err.message, code: extra.code, stack: err.stack }
  }
  return { message: String(err) }
}

function write(level: 'info' | 'warn' | 'error', event: string, fields: Fields = {}) {
  const line: Fields = { time: new Date().toISOString(), level, event }
  for (const [key, value] of Object.entries(fields)) {
    line[key] = key === 'err' || value instanceof Error ? serialiseError(value) : value
  }
  const text = JSON.stringify(line)
  if (level === 'error') console.error(text)
  else if (level === 'warn') console.warn(text)
  else console.log(text)
}

export const log = {
  info: (event: string, fields?: Fields) => write('info', event, fields),
  warn: (event: string, fields?: Fields) => write('warn', event, fields),
  error: (event: string, fields?: Fields) => write('error', event, fields),
}

// src/lib/passwordReset.ts
// Password reset links. The token is signed, lasts an hour, and carries a
// fingerprint of the current password hash: once the password changes, the
// same link no longer verifies, so it works once without a table.

import { sessionSecret } from './config'
import { hmacHex, signToken, verifyToken } from './token'

const fingerprint = (passwordHash: string) => hmacHex(`reset:${passwordHash}`, sessionSecret()).slice(0, 24)

export function resetToken(user: { id: number; passwordHash: string }): string {
  return signToken('reset', { uid: user.id, fp: fingerprint(user.passwordHash) }, 3600, sessionSecret())
}

/** The user id the token is for, or null. The caller must still compare the fingerprint. */
export function readResetToken(token: unknown): { uid: number; fp: string } | null {
  const payload = verifyToken<{ uid: number; fp: string }>('reset', token, sessionSecret())
  return payload && Number.isInteger(payload.uid) && typeof payload.fp === 'string' ? payload : null
}

export const resetTokenMatches = (payload: { fp: string }, passwordHash: string) => payload.fp === fingerprint(passwordHash)

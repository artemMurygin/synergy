import { AuthError } from '../auth.api'

export type PasswordResetField = 'login' | 'comment'

/** How the recovery form shows a failed request. */
export type PasswordResetFailure =
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  /** The request did not reach the server, or the server failed (5xx, an unreadable answer): "Повторить". */
  | { kind: 'unavailable' }
  /** The server refused the data (400 and other 4xx): errors at the fields it named, otherwise a general message. */
  | { kind: 'rejected'; fields: PasswordResetField[] }

const FIELDS: readonly PasswordResetField[] = ['login', 'comment']

/** Fields named in a 400 validation message («→ at comment»). */
function invalidFields(message: string): PasswordResetField[] {
  return FIELDS.filter((field) => new RegExp(`→ at ${field}\\b`).test(message))
}

export function passwordResetFailure(error: unknown): PasswordResetFailure {
  if (!(error instanceof AuthError)) return { kind: 'unavailable' }
  if (error.code === 'RATE_LIMITED') return { kind: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds ?? null }
  const status = error.cause.status
  if (error.code === 'UNAVAILABLE' || status === null || status >= 500) return { kind: 'unavailable' }
  return { kind: 'rejected', fields: status === 400 ? invalidFields(error.cause.message) : [] }
}

import { describe, expect, it } from 'vitest'
import { ApiError, unavailableError, unexpectedResponseError } from '@/lib/errors'
import { AuthError, toAuthError } from '../auth.api'
import { passwordResetFailure } from './password-reset.errors'

const fromApi = (error: ApiError) => toAuthError(error)

describe('passwordResetFailure', () => {
  it('a network failure, a 5xx and an unreadable answer are "unavailable"', () => {
    expect(passwordResetFailure(fromApi(unavailableError()))).toEqual({ kind: 'unavailable' })
    expect(passwordResetFailure(fromApi(new ApiError('unexpected', 'boom', 500)))).toEqual({ kind: 'unavailable' })
    expect(passwordResetFailure(fromApi(new ApiError('unexpected', 'bad gateway', 502)))).toEqual({ kind: 'unavailable' })
    expect(passwordResetFailure(fromApi(unexpectedResponseError()))).toEqual({ kind: 'unavailable' })
    expect(passwordResetFailure(new Error('x'))).toEqual({ kind: 'unavailable' })
  })

  it('a 429 is rate limited with its Retry-After', () => {
    const error = new AuthError('RATE_LIMITED', new ApiError('unexpected', 'slow', 429, 'RATE_LIMITED', null, 30))
    expect(passwordResetFailure(error)).toEqual({ kind: 'rate_limited', retryAfterSeconds: 30 })
  })

  it('a 400 names the fields of the validation message', () => {
    const message = '✖ Too big: expected string to have <=64 characters\n  → at login\n✖ Comment is longer than 500 characters after trimming\n  → at comment'
    expect(passwordResetFailure(fromApi(new ApiError('bad_request', message, 400)))).toEqual({ kind: 'rejected', fields: ['login', 'comment'] })
    expect(passwordResetFailure(fromApi(new ApiError('bad_request', '✖ Too big\n  → at comment', 400)))).toEqual({ kind: 'rejected', fields: ['comment'] })
  })

  it('a 400 without a known field and other 4xx are a general refusal', () => {
    expect(passwordResetFailure(fromApi(new ApiError('bad_request', 'Invalid body', 400)))).toEqual({ kind: 'rejected', fields: [] })
    expect(passwordResetFailure(fromApi(new ApiError('forbidden', 'origin', 403, 'FORBIDDEN_ORIGIN')))).toEqual({ kind: 'rejected', fields: [] })
  })
})

import { z } from 'zod'
import { apiClient } from '@/lib/api-client'
import { toAuthError } from '../auth.api'

export interface PasswordResetRequestInput {
  login: string
  comment?: string
}

export const acceptedSchema = z.object({ status: z.literal('accepted') })

/** Public request to reset a password: no token, no session refresh; the server answers the same for any login. */
export async function requestPasswordReset(input: PasswordResetRequestInput): Promise<{ status: 'accepted' }> {
  const comment = input.comment?.trim()
  try {
    return await apiClient.request('/auth/password-reset-requests', {
      method: 'POST',
      body: comment ? { login: input.login, comment } : { login: input.login },
      schema: acceptedSchema
    })
  } catch (error) {
    throw toAuthError(error)
  }
}

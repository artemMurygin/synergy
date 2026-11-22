import { useMutation, type UseMutationResult } from '@tanstack/react-query'
import type { AuthError } from '../auth.api'
import { requestPasswordReset, type PasswordResetRequestInput } from './password-reset.api'

export function useRequestPasswordReset(): UseMutationResult<{ status: 'accepted' }, AuthError, PasswordResetRequestInput> {
  return useMutation<{ status: 'accepted' }, AuthError, PasswordResetRequestInput>({
    mutationFn: requestPasswordReset
  })
}

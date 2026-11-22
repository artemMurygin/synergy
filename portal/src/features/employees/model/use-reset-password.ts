import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'
import { resetEmployeePassword } from './password-reset.api'
import { PASSWORD_RESET_REQUESTS_KEY } from './password-reset.queries'
import type { ResetPasswordResult } from './password-reset.schema'
import { refreshEmployee } from './refresh-employee'

/** Resets the password; `gcTime: 0` keeps the one-time temporary password out of the cache. A 409 reloads the card to show the actual status. */
export function useResetPassword(employeeId: string): UseMutationResult<ResetPasswordResult, ApiError, void> {
  const client = useQueryClient()
  return useMutation<ResetPasswordResult, ApiError, void>({
    mutationFn: () => resetEmployeePassword(employeeId),
    gcTime: 0,
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: PASSWORD_RESET_REQUESTS_KEY }), refreshEmployee(client, employeeId)]),
    onError: (error) => {
      if (error.kind === 'conflict') {
        return Promise.all([client.invalidateQueries({ queryKey: PASSWORD_RESET_REQUESTS_KEY }), refreshEmployee(client, employeeId)])
      }
    }
  })
}

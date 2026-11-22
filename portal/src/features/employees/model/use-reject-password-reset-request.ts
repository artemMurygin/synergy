import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'
import { rejectPasswordResetRequest } from './password-reset.api'
import { PASSWORD_RESET_REQUESTS_KEY } from './password-reset.queries'

/** Rejects an open request; success and a 409 (closed by someone else) both reload the list and the counter. */
export function useRejectPasswordResetRequest(): UseMutationResult<Awaited<ReturnType<typeof rejectPasswordResetRequest>>, ApiError, string> {
  const client = useQueryClient()
  return useMutation<Awaited<ReturnType<typeof rejectPasswordResetRequest>>, ApiError, string>({
    mutationFn: rejectPasswordResetRequest,
    onSuccess: () => client.invalidateQueries({ queryKey: PASSWORD_RESET_REQUESTS_KEY }),
    onError: (error) => {
      if (error.kind === 'conflict' || error.kind === 'not_found') return client.invalidateQueries({ queryKey: PASSWORD_RESET_REQUESTS_KEY })
    }
  })
}

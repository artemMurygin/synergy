import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'

import { dismissEmployee } from './employees.api'
import type { Employee } from './employees.schema'
import { PASSWORD_RESET_REQUESTS_KEY } from './password-reset.queries'
import { refreshEmployee } from './refresh-employee'

/** The dismissal cancels the open password reset request, so the banner, the block and the counter reload too. */
function refreshAfterDismissal(client: QueryClient, id: string): Promise<unknown> {
  return Promise.all([refreshEmployee(client, id), client.invalidateQueries({ queryKey: PASSWORD_RESET_REQUESTS_KEY })])
}

/** Dismisses the employee; success and a 409 both reload the list, the card and the reset requests to show the actual state. */
export function useDismissEmployee(id: string): UseMutationResult<Employee, ApiError, void> {
  const client = useQueryClient()
  return useMutation<Employee, ApiError, void>({
    mutationFn: () => dismissEmployee(id),
    onSuccess: () => refreshAfterDismissal(client, id),
    onError: (error) => {
      if (error.kind === 'conflict') return refreshAfterDismissal(client, id)
    }
  })
}

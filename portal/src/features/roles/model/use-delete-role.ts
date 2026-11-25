import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'
import { deleteRole } from './roles.api'
import { ROLES_KEY, roleQuery } from './roles.queries'

/** Success and a 409 (in use) both reload the list: the assignment count may have been stale. */
export function useDeleteRole(): UseMutationResult<void, ApiError, string> {
  const client = useQueryClient()
  return useMutation<void, ApiError, string>({
    mutationFn: deleteRole,
    onSuccess: (_data, id) => {
      // The deleted role's detail must not be refetched (it would 404 and replace the page before the redirect)
      client.removeQueries({ queryKey: roleQuery(id).queryKey })
      return client.invalidateQueries({ queryKey: ROLES_KEY })
    },
    onError: (error) => {
      if (error.kind === 'conflict') return client.invalidateQueries({ queryKey: ROLES_KEY })
    }
  })
}

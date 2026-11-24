import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'
import { createRole } from './roles.api'
import { ROLES_KEY } from './roles.queries'
import type { Role, RoleInput } from './roles.schema'

export function useCreateRole(): UseMutationResult<Role, ApiError, RoleInput> {
  const client = useQueryClient()
  return useMutation<Role, ApiError, RoleInput>({
    mutationFn: createRole,
    onSuccess: () => client.invalidateQueries({ queryKey: ROLES_KEY })
  })
}

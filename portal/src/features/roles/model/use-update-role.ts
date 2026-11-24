import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'
import { updateRole } from './roles.api'
import { ROLES_KEY } from './roles.queries'
import type { Role, RoleInput } from './roles.schema'

export interface UpdateRoleInput {
  id: string
  input: RoleInput
}

export function useUpdateRole(): UseMutationResult<Role, ApiError, UpdateRoleInput> {
  const client = useQueryClient()
  return useMutation<Role, ApiError, UpdateRoleInput>({
    mutationFn: ({ id, input }) => updateRole(id, input),
    onSuccess: () => client.invalidateQueries({ queryKey: ROLES_KEY })
  })
}

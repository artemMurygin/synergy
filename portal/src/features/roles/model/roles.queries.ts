import { queryOptions } from '@tanstack/react-query'
import { getRole, listPermissions, listRoles } from './roles.api'

export const ROLES_KEY = ['roles'] as const

export function rolesListQuery() {
  return queryOptions({ queryKey: [...ROLES_KEY, 'list'], queryFn: listRoles, refetchOnMount: 'always' })
}

export function roleQuery(id: string) {
  return queryOptions({ queryKey: [...ROLES_KEY, 'detail', id], queryFn: () => getRole(id) })
}

export function permissionsCatalogQuery() {
  return queryOptions({
    queryKey: ['permissions-catalog'],
    queryFn: listPermissions,
    staleTime: Infinity
  })
}

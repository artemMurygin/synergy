import { authorizedRequest } from '@/features/auth'
import {
  permissionsCatalogSchema,
  roleSchema,
  rolesAnswerSchema,
  type PermissionCatalogItem,
  type Role,
  type RoleInput
} from './roles.schema'

const path = (id: string) => `/admin/roles/${encodeURIComponent(id)}`

export function listRoles(): Promise<Role[]> {
  return authorizedRequest('/admin/roles', { schema: rolesAnswerSchema })
}

export function getRole(id: string): Promise<Role> {
  return authorizedRequest(path(id), { schema: roleSchema })
}

export function listPermissions(): Promise<PermissionCatalogItem[]> {
  return authorizedRequest('/admin/permissions', { schema: permissionsCatalogSchema })
}

export function createRole(input: RoleInput): Promise<Role> {
  return authorizedRequest('/admin/roles', { method: 'POST', body: input, schema: roleSchema })
}

/** The set of grants is replaced as a whole. */
export function updateRole(id: string, input: RoleInput): Promise<Role> {
  return authorizedRequest(path(id), { method: 'PATCH', body: input, schema: roleSchema })
}

export function deleteRole(id: string): Promise<void> {
  return authorizedRequest(path(id), { method: 'DELETE' })
}

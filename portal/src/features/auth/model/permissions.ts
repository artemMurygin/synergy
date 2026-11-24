import { useMemo } from 'react'
import type { Permission, PermissionScope } from '@/lib/schemas'
import { useSessionStore } from './session.store'

export type { Permission, PermissionScope }

export interface PermissionsView {
  /** Whether the current user has the permission; only hides actions, the backend decides. */
  can: (permission: Permission) => boolean
  /** The scope of the permission; undefined when it is absent or has no scope (tasks.create). */
  scopeOf: (permission: Permission) => PermissionScope | undefined
}

export function usePermissions(): PermissionsView {
  const permissions = useSessionStore((s) => s.profile?.permissions)
  return useMemo(() => {
    const byPermission = new Map((permissions ?? []).map((g) => [g.permission, g.scope]))
    return {
      can: (permission) => byPermission.has(permission),
      scopeOf: (permission) => byPermission.get(permission)
    }
  }, [permissions])
}

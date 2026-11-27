import type { ReactNode } from 'react'
import { Outlet } from 'react-router'
import { useSessionStore } from './model/session.store'
import { usePermissions } from './model/permissions'
import type { Permission } from './model/permissions'

interface RequirePermissionProps {
  permission: Permission
  /** Shown instead of the section without the permission (not a redirect). */
  fallback: ReactNode
  children?: ReactNode
}

/** Hides a section from users without the permission; the section is never mounted, so it requests no data. */
export function RequirePermission({ permission, fallback, children }: RequirePermissionProps) {
  const status = useSessionStore((s) => s.status)
  const { can } = usePermissions()
  if (status !== 'signedIn') return null
  if (!can(permission)) return <>{fallback}</>
  return children ?? <Outlet />
}

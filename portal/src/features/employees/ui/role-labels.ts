export { ADMIN_ROLE_ID, EMPLOYEE_ROLE_ID } from '@/lib/system-roles'

/** A role from the dictionary that can be assigned to an employee. */
export interface RoleOption {
  id: string
  name: string
  description?: string
  /** System roles are listed first; custom ones come after */
  system?: boolean
}

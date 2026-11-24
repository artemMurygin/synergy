/** Fixed id of the system role «Администратор» (seeded by the backend migration). */
export const ADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000001'

/** A role from the dictionary that can be assigned to an employee. */
export interface RoleOption {
  id: string
  name: string
  description?: string
}

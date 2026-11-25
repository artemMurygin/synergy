/** Fixed id of the system role «Администратор» (seeded by the backend migration). */
export const ADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000001'

/** Fixed id of the system role «Сотрудник»: everyone has it, it is never assigned or removed. */
export const EMPLOYEE_ROLE_ID = '00000000-0000-4000-8000-000000000003'

/** A role from the dictionary that can be assigned to an employee. */
export interface RoleOption {
  id: string
  name: string
  description?: string
  /** System roles are listed first; custom ones come after */
  system?: boolean
}

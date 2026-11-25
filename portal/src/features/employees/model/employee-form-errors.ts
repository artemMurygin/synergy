import { ApiError } from '@/lib/errors'
import { employeeErrorCode } from './employees.errors'

export const LOGIN_TAKEN_MESSAGE = 'Этот логин уже занят'
export const EMAIL_TAKEN_MESSAGE = 'Этот email уже у другого сотрудника'
export const DEPARTMENT_GONE_MESSAGE = 'Отдел удалён. Выберите другой'
export const LAST_ADMIN_TITLE = 'Нельзя оставить систему без администратора'
export const LAST_ADMIN_TEXT = 'Сначала выдайте роль «Администратор» другому активному сотруднику'

export const ROLES_LAST_ADMIN_TITLE = 'Нельзя снять роль «Администратор» с последнего активного администратора'
export const ROLES_LAST_ADMIN_TEXT = 'Сначала назначьте администратором другого сотрудника'
export const ROLES_SELF_ADMIN_TITLE = 'Нельзя снять роль «Администратор» с самого себя'
export const ROLES_SELF_ADMIN_TEXT = 'Попросите другого администратора'

export interface RolesErrorNotice {
  kind: 'last_admin' | 'self_admin'
  title: string
  text: string
}

/** The 409 answers of "replace roles" that have their own text in the card; anything else is null (the generic message). */
export function rolesErrorNotice(error: unknown): RolesErrorNotice | null {
  switch (employeeErrorCode(error)) {
    case 'LAST_ADMIN':
      return { kind: 'last_admin', title: ROLES_LAST_ADMIN_TITLE, text: ROLES_LAST_ADMIN_TEXT }
    case 'ADMIN_SELF_REMOVAL_FORBIDDEN':
      return { kind: 'self_admin', title: ROLES_SELF_ADMIN_TITLE, text: ROLES_SELF_ADMIN_TEXT }
    default:
      return null
  }
}

export interface EmployeeFormFieldErrors {
  login?: string
  email?: string
  departmentId?: string
  general?: string
}

/** Maps a failed create or edit to the field that shows it; anything unknown becomes one general text. */
export function employeeFormErrors(error: unknown, mode: 'create' | 'edit'): EmployeeFormFieldErrors {
  if (!error) return {}
  switch (employeeErrorCode(error)) {
    case 'LOGIN_TAKEN':
      return { login: LOGIN_TAKEN_MESSAGE }
    case 'EMAIL_TAKEN':
      return { email: EMAIL_TAKEN_MESSAGE }
    case 'DEPARTMENT_NOT_FOUND':
      return { departmentId: DEPARTMENT_GONE_MESSAGE }
    default:
      break
  }
  if (error instanceof ApiError && error.kind === 'bad_request') return { general: error.message }
  return {
    general: mode === 'create' ? 'Не удалось создать сотрудника. Проверьте соединение и попробуйте ещё раз' : 'Не удалось сохранить изменения'
  }
}

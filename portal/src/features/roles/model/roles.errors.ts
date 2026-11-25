import { ApiError } from '@/lib/errors'

export const ROLE_NAME_TAKEN_MESSAGE = 'Роль с таким названием уже есть'
export const ROLE_SYSTEM_PROTECTED_MESSAGE = 'Системную роль нельзя изменить или удалить'

export interface RoleFormErrors {
  name?: string
  general?: string
}

/** Maps a failed create/update to the field that shows it. */
export function roleFormErrors(error: unknown): RoleFormErrors {
  if (!error) return {}
  if (error instanceof ApiError) {
    if (error.code === 'ROLE_NAME_TAKEN') return { name: ROLE_NAME_TAKEN_MESSAGE }
    if (error.code === 'ROLE_SYSTEM_PROTECTED') return { general: ROLE_SYSTEM_PROTECTED_MESSAGE }
    return { general: error.message }
  }
  return { general: 'Не удалось сохранить роль' }
}

/** Number of assignments from the ROLE_IN_USE message; null when the body carries none. */
function assignmentCount(error: ApiError): number | null {
  const match = /\d+/.exec(error.message)
  return match ? Number(match[0]) : null
}

function pluralEmployees(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'сотруднику'
  return 'сотрудникам'
}

export function roleDeleteErrorMessage(error: unknown, roleName: string, knownCount?: number): string {
  if (error instanceof ApiError) {
    if (error.code === 'ROLE_IN_USE') {
      const count = assignmentCount(error) ?? knownCount
      const who = count === undefined || count === null ? 'сотрудникам' : `${String(count)} ${pluralEmployees(count)}`
      return `Роль «${roleName}» назначена ${who}. Снимите её у сотрудников и повторите`
    }
    if (error.code === 'ROLE_SYSTEM_PROTECTED') return ROLE_SYSTEM_PROTECTED_MESSAGE
    return error.message
  }
  return 'Не удалось удалить роль'
}

/** Title of the ROLE_IN_USE block: "Роль назначена 8 сотрудникам — снимите её у них". */
export function roleInUseTitle(error: ApiError, knownCount?: number): string {
  const count = assignmentCount(error) ?? knownCount
  const who = count === undefined || count === null ? 'сотрудникам' : `${String(count)} ${pluralEmployees(count)}`
  return `Роль назначена ${who} — снимите её у них`
}

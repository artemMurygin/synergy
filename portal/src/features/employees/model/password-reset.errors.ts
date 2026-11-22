import { ApiError } from '@/lib/errors'

export const PASSWORD_RESET_ERROR_CODES = [
  'PASSWORD_RESET_REQUEST_CLOSED',
  'PASSWORD_RESET_REQUEST_NOT_FOUND',
  'EMPLOYEE_DISMISSED',
  'OWN_PASSWORD_RESET_FORBIDDEN'
] as const
export type PasswordResetErrorCode = (typeof PASSWORD_RESET_ERROR_CODES)[number]

/** The domain code of a password-reset API error, null for anything else (the UI shows the generic text). */
export function passwordResetErrorCode(error: unknown): PasswordResetErrorCode | null {
  if (!(error instanceof ApiError) || error.code === null) return null
  return (PASSWORD_RESET_ERROR_CODES as readonly string[]).includes(error.code) ? (error.code as PasswordResetErrorCode) : null
}

export interface PasswordResetNotice {
  /** `info` — the request was already handled elsewhere; `error` — the action failed (network, 5xx, refusal). */
  tone: 'info' | 'error'
  title: string
  text: string
}

/** Title, text and tone of the notice for a failed reject/reset; `fullName` is the employee of the request. */
export function passwordResetErrorNotice(error: unknown, fullName: string): PasswordResetNotice {
  switch (passwordResetErrorCode(error)) {
    case 'PASSWORD_RESET_REQUEST_CLOSED':
    case 'PASSWORD_RESET_REQUEST_NOT_FOUND':
      return { tone: 'info', title: `Запрос ${fullName} уже обработан`, text: 'Его закрыл другой администратор. Список обновлён.' }
    case 'EMPLOYEE_DISMISSED':
      return { tone: 'error', title: 'Пароль не сброшен: сотрудник уже уволен', text: 'Статус в карточке обновлён' }
    case 'OWN_PASSWORD_RESET_FORBIDDEN':
      return { tone: 'error', title: 'Свой пароль сбросить нельзя', text: 'Попросите другого администратора сбросить пароль' }
    default:
      return { tone: 'error', title: 'Не удалось выполнить действие', text: 'Проверьте соединение и попробуйте ещё раз' }
  }
}

export interface PasswordResetConfirmTexts {
  title: string
  description: string
  confirmLabel: string
  /** Short notice under the description; absent for the rejection. */
  notice?: Omit<PasswordResetNotice, 'tone'>
}

export const RESET_PASSWORD_CONFIRM = (fullName: string, login: string): PasswordResetConfirmTexts => ({
  title: 'Сбросить пароль сотрудника?',
  description: `${fullName} (${login}). Текущий пароль перестанет действовать. Временный пароль портал покажет один раз — передайте его сотруднику лично.`,
  confirmLabel: 'Сбросить пароль',
  notice: { title: 'Все сессии сотрудника завершатся', text: 'Он выйдет из портала на всех устройствах и войдёт уже с временным паролем.' }
})

export const REJECT_REQUEST_CONFIRM = (fullName: string, login: string): PasswordResetConfirmTexts => ({
  title: 'Отклонить запрос на сброс пароля?',
  description: `Пароль сотрудника ${fullName} (${login}) не изменится, запрос пропадёт из списка. Если доступ всё ещё нужен, сотрудник отправит новый запрос.`,
  confirmLabel: 'Отклонить запрос'
})

import { describe, expect, it } from 'vitest'
import { ApiError, unavailableError } from '@/lib/errors'
import {
  passwordResetErrorCode,
  passwordResetErrorNotice,
  REJECT_REQUEST_CONFIRM,
  RESET_PASSWORD_CONFIRM
} from './password-reset.errors'

function apiError(code: string | null, status = 409): ApiError {
  return new ApiError('conflict', 'm', status, code)
}

describe('passwordResetErrorCode', () => {
  it.each(['PASSWORD_RESET_REQUEST_CLOSED', 'PASSWORD_RESET_REQUEST_NOT_FOUND', 'EMPLOYEE_DISMISSED', 'OWN_PASSWORD_RESET_FORBIDDEN'])('recognises %s', (code) => {
    expect(passwordResetErrorCode(apiError(code))).toBe(code)
  })

  it('returns null for other codes and non-API errors', () => {
    expect(passwordResetErrorCode(apiError('LAST_ADMIN'))).toBeNull()
    expect(passwordResetErrorCode(apiError(null))).toBeNull()
    expect(passwordResetErrorCode(new Error('x'))).toBeNull()
  })
})

describe('passwordResetErrorNotice', () => {
  it('names the employee for a closed request', () => {
    expect(passwordResetErrorNotice(apiError('PASSWORD_RESET_REQUEST_CLOSED'), 'Ковалёв Максим')).toEqual({
      tone: 'info',
      title: 'Запрос Ковалёв Максим уже обработан',
      text: 'Его закрыл другой администратор. Список обновлён.'
    })
  })

  it('has fixed texts for dismissed and own reset', () => {
    expect(passwordResetErrorNotice(apiError('EMPLOYEE_DISMISSED'), 'А').title).toBe('Пароль не сброшен: сотрудник уже уволен')
    expect(passwordResetErrorNotice(apiError('OWN_PASSWORD_RESET_FORBIDDEN'), 'А').title).toBe('Свой пароль сбросить нельзя')
  })

  it('falls back to a generic text', () => {
    const notice = passwordResetErrorNotice(new Error('x'), 'А')
    expect(notice.title.length).toBeGreaterThan(0)
    expect(notice.text.length).toBeGreaterThan(0)
  })

  it.each([
    ['a network failure', unavailableError()],
    ['a 5xx', new ApiError('unexpected', 'm', 500)],
    ['a 503', new ApiError('unexpected', 'm', 503)]
  ])('shows %s with the error tone', (_name, error) => {
    expect(passwordResetErrorNotice(error, 'А')).toMatchObject({ tone: 'error', title: 'Не удалось выполнить действие' })
  })

  it('a not found request is the same info notice as a closed one', () => {
    expect(passwordResetErrorNotice(new ApiError('not_found', 'm', 404, 'PASSWORD_RESET_REQUEST_NOT_FOUND'), 'А').tone).toBe('info')
  })
})

describe('confirmation texts', () => {
  it('build the dialogs for an employee', () => {
    const reset = RESET_PASSWORD_CONFIRM('Иванов Иван', 'ivanov')
    expect(reset.title).toBe('Сбросить пароль сотрудника?')
    expect(reset.description).toContain('Иванов Иван (ivanov)')
    expect(reset.confirmLabel).toBe('Сбросить пароль')
    const reject = REJECT_REQUEST_CONFIRM('Иванов Иван', 'ivanov')
    expect(reject.title).toBe('Отклонить запрос на сброс пароля?')
    expect(reject.description).toContain('Иванов Иван (ivanov)')
    expect(reject.confirmLabel).toBe('Отклонить запрос')
  })
})

import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/errors'
import { ROLE_NAME_TAKEN_MESSAGE, ROLE_SYSTEM_PROTECTED_MESSAGE, roleDeleteErrorMessage, roleFormErrors } from './roles.errors'

const conflict = (code: string, message = 'x') => new ApiError('conflict', message, 409, code)

describe('roleFormErrors', () => {
  it('returns nothing without an error', () => expect(roleFormErrors(null)).toEqual({}))
  it('puts ROLE_NAME_TAKEN on the name field', () => {
    expect(roleFormErrors(conflict('ROLE_NAME_TAKEN'))).toEqual({ name: ROLE_NAME_TAKEN_MESSAGE })
  })
  it('puts ROLE_SYSTEM_PROTECTED into the dialog', () => {
    expect(roleFormErrors(conflict('ROLE_SYSTEM_PROTECTED'))).toEqual({ general: ROLE_SYSTEM_PROTECTED_MESSAGE })
  })
  it('falls back to the server message and to a generic text', () => {
    expect(roleFormErrors(new ApiError('bad_request', 'плохо', 400, 'PERMISSION_UNKNOWN'))).toEqual({ general: 'плохо' })
    expect(roleFormErrors(new Error('boom'))).toEqual({ general: 'Не удалось сохранить роль' })
  })
})

describe('roleDeleteErrorMessage', () => {
  it('names the number of assignments from ROLE_IN_USE', () => {
    expect(roleDeleteErrorMessage(conflict('ROLE_IN_USE', 'Роль назначена: 2'), 'Менеджер')).toContain('2 сотрудникам')
    expect(roleDeleteErrorMessage(conflict('ROLE_IN_USE', 'Роль назначена: 1'), 'Менеджер')).toContain('1 сотруднику')
  })
  it('uses the known count when the body has none', () => {
    expect(roleDeleteErrorMessage(conflict('ROLE_IN_USE', 'in use'), 'Менеджер', 3)).toContain('3 сотрудникам')
  })
  it('explains a protected system role', () => {
    expect(roleDeleteErrorMessage(conflict('ROLE_SYSTEM_PROTECTED'), 'admin')).toBe(ROLE_SYSTEM_PROTECTED_MESSAGE)
  })
  it('handles unknown errors', () => {
    expect(roleDeleteErrorMessage(new Error('x'), 'r')).toBe('Не удалось удалить роль')
  })
})

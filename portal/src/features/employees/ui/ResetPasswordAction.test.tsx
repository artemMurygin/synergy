import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { employeeFixture } from '../model/employees.fixtures'
import { ResetPasswordAction } from './ResetPasswordAction'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'adm', mustChangePassword: false, roles: ['admin'], fullName: 'adm', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function setup(reset: () => Response) {
  const onReset = vi.fn()
  const stub = stubFetch((c) => (c.method === 'POST' && c.path === `/admin/employees/${employeeFixture.id}/reset-password` ? reset() : json({}, 404)))
  const Wrapper = queryWrapper(createTestClient())
  render(
    <Wrapper>
      <ResetPasswordAction employee={employeeFixture} onReset={onReset} />
    </Wrapper>
  )
  return { ...stub, onReset }
}

const dialog = () => screen.getByRole('alertdialog')
const open = () => userEvent.click(screen.getByRole('button', { name: 'Сбросить пароль' }))

describe('ResetPasswordAction', () => {
  it('asks first: the texts, the sessions notice, focus on "Отмена", cancel sends nothing', async () => {
    const { calls, onReset } = setup(() => json({}))
    await open()
    expect(within(dialog()).getByText('Сбросить пароль сотрудника?')).toBeTruthy()
    expect(within(dialog()).getByText(/Иванов Иван Петрович \(ivanov\)/)).toBeTruthy()
    expect(within(dialog()).getByText('Все сессии сотрудника завершатся')).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Отмена' }))
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Отмена' }))
    expect(calls).toHaveLength(0)
    expect(onReset).not.toHaveBeenCalled()
  })

  it('confirming passes the result with the temporary password to onReset', async () => {
    const result = { employee: employeeFixture, temporaryPassword: 'Tmp-pass-1' }
    const { onReset } = setup(() => json(result))
    await open()
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Сбросить пароль' }))
    await waitFor(() => expect(onReset).toHaveBeenCalledWith(result))
  })

  it.each([
    ['EMPLOYEE_DISMISSED', 'Пароль не сброшен: сотрудник уже уволен'],
    ['OWN_PASSWORD_RESET_FORBIDDEN', 'Свой пароль сбросить нельзя']
  ])('a 409 %s shows the text and no password', async (code, title) => {
    const { onReset } = setup(() => json({ message: 'no', code }, 409))
    await open()
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Сбросить пароль' }))
    expect(await screen.findByText(title)).toBeTruthy()
    expect(onReset).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

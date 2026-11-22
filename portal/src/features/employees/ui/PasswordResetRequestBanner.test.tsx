import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { PasswordResetRequestBanner } from './PasswordResetRequestBanner'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'adm', mustChangePassword: false, roles: ['admin'], fullName: 'adm', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const request = (extra: Record<string, unknown> = {}) => ({
  id: 'r1',
  employee: { id: 'e1', login: 'ivanov', fullName: 'Иванов Иван', department: null },
  comment: null,
  createdAt: '2026-11-06T10:00:00.000Z',
  lastRequestedAt: '2026-11-06T10:00:00.000Z',
  ...extra
})

function server(initial: ReturnType<typeof request>[], rejectStatus = 200) {
  const state = { open: initial }
  const stub = stubFetch((c) => {
    if (c.method === 'GET' && c.path === '/admin/password-reset-requests') return json({ items: state.open, total: state.open.length, limit: 100, page: 0 })
    if (c.method === 'POST' && c.path === '/admin/password-reset-requests/r1/reject') {
      state.open = []
      return rejectStatus === 200 ? json({ ...request(), status: 'rejected', closedAt: '2026-11-06T11:00:00.000Z' }) : json({ message: 'closed', code: 'PASSWORD_RESET_REQUEST_CLOSED' }, rejectStatus)
    }
    return json({}, 404)
  })
  return stub
}

function renderBanner() {
  const Wrapper = queryWrapper(createTestClient())
  return render(
    <Wrapper>
      <PasswordResetRequestBanner employeeId="e1" />
    </Wrapper>
  )
}

describe('PasswordResetRequestBanner', () => {
  it('renders nothing without an open request and asks for this employee only', async () => {
    const { calls } = server([])
    const { container } = renderBanner()
    await waitFor(() => expect(calls.length).toBeGreaterThan(0))
    expect(new URLSearchParams(calls[0]?.search).get('employeeId')).toBe('e1')
    expect(container.textContent).toBe('')
  })

  it('shows the time, the comment as text, the hint and no reset button', async () => {
    server([request({ comment: '<i>позвоните</i>', lastRequestedAt: '2026-11-06T12:30:00.000Z' })])
    renderBanner()
    expect(await screen.findByText('Сотрудник просит сбросить пароль')).toBeTruthy()
    expect(screen.getByText(/Запрошено .*, повторно в /)).toBeTruthy()
    expect(screen.getByText('Комментарий сотрудника')).toBeTruthy()
    expect(screen.getByText('<i>позвоните</i>')).toBeTruthy()
    expect(document.querySelector('i')).toBeNull()
    expect(screen.getByText('Сбросить пароль можно в блоке «Доступ» ниже')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Сбросить пароль' })).toBeNull()
  })

  it('cancel sends nothing; confirming rejects and the banner disappears', async () => {
    const { calls } = server([request()])
    renderBanner()
    await userEvent.click(await screen.findByRole('button', { name: 'Отклонить запрос' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отмена' }))
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Отклонить запрос' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отклонить запрос' }))
    await waitFor(() => expect(screen.queryByText('Сотрудник просит сбросить пароль')).toBeNull())
    expect(calls.some((c) => c.method === 'POST')).toBe(true)
  })

  it('a 409 shows the message and the banner goes after the reload', async () => {
    server([request()], 409)
    renderBanner()
    await userEvent.click(await screen.findByRole('button', { name: 'Отклонить запрос' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отклонить запрос' }))
    expect(await screen.findByText('Запрос Иванов Иван уже обработан')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Сотрудник просит сбросить пароль')).toBeNull())
  })
})

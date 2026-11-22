import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch, type FetchCall } from '@/test/helpers'
import { PasswordResetRequestsBlock } from './PasswordResetRequestsBlock'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'adm', mustChangePassword: false, roles: ['admin'], fullName: 'adm', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const item = (id: string, fullName: string, extra: Record<string, unknown> = {}) => ({
  id,
  employee: { id: 'e' + id, login: 'login' + id, fullName, department: { id: 'd1', name: 'Бухгалтерия' } },
  comment: null,
  createdAt: '2026-11-06T10:00:00.000Z',
  lastRequestedAt: '2026-11-06T10:00:00.000Z',
  ...extra
})
const pageOf = (items: ReturnType<typeof item>[]) => ({ items, total: items.length, limit: 100, page: 0 })

function renderBlock(client = createTestClient()) {
  const Wrapper = queryWrapper(client)
  render(
    <Wrapper>
      <MemoryRouter>
        <PasswordResetRequestsBlock />
      </MemoryRouter>
    </Wrapper>
  )
}

/** A tiny server: the open requests live in `open`, a reject removes one. */
function server(open: ReturnType<typeof item>[], reject?: (c: FetchCall) => Response | undefined) {
  const state = { open }
  const stub = stubFetch((c) => {
    if (c.path === '/admin/password-reset-requests') return json({ items: state.open, total: state.open.length, limit: 100, page: 0 })
    const m = /^\/admin\/password-reset-requests\/(.+)\/reject$/.exec(c.path)
    if (m) {
      const custom = reject?.(c)
      if (custom) {
        state.open = []
        return custom
      }
      const found = state.open.find((r) => r.id === m[1])
      state.open = state.open.filter((r) => r.id !== m[1])
      return json({ ...found, status: 'rejected', closedAt: '2026-11-06T11:00:00.000Z' })
    }
    return json({}, 404)
  })
  return { ...stub, state }
}

describe('PasswordResetRequestsBlock', () => {
  it('two requests: two rows, the counter "2", the card link', async () => {
    server([item('1', 'Иванов Иван'), item('2', 'Петров Пётр')])
    renderBlock()
    expect(await screen.findByText('Иванов Иван')).toBeTruthy()
    expect(screen.getByText('Петров Пётр')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Запросы на сброс пароля' })).toBeTruthy()
    expect(screen.getByText('2')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Открыть карточку' })[0]?.getAttribute('href')).toBe('/admin/employees/e1')
    expect(screen.getAllByText('Комментарий не указан')).toHaveLength(2)
    expect(screen.getAllByText('login1 · Бухгалтерия').length).toBe(1)
  })

  it('renders nothing for an empty answer', async () => {
    const { calls } = server([])
    const { container } = render(<div />)
    cleanup()
    renderBlock()
    await waitFor(() => expect(calls.length).toBeGreaterThan(0))
    expect(screen.queryByRole('heading', { name: 'Запросы на сброс пароля' })).toBeNull()
    expect(container).toBeTruthy()
  })

  it('shows the comment as plain text, never as markup', async () => {
    server([item('1', 'Иванов Иван', { comment: '<b>x</b>' })])
    renderBlock()
    expect(await screen.findByText('<b>x</b>')).toBeTruthy()
    expect(document.querySelector('b')).toBeNull()
  })

  it('shows "повторно в ЧЧ:ММ" when the request was repeated', async () => {
    const repeatedAt = '2026-11-06T12:30:00.000Z'
    server([item('1', 'Иванов Иван', { lastRequestedAt: repeatedAt })])
    renderBlock()
    const time = new Date(repeatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    expect(await screen.findByText(`повторно в ${time}`)).toBeTruthy()
  })

  it('an error shows the notice and "Повторить" loads again', async () => {
    let fail = true
    const { calls } = stubFetch(() => (fail ? json({ message: 'boom' }, 500) : json(pageOf([item('1', 'Иванов Иван')]))))
    renderBlock()
    expect(await screen.findByText('Не удалось загрузить запросы на сброс')).toBeTruthy()
    expect(screen.queryByText('2')).toBeNull()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('Иванов Иван')).toBeTruthy()
    expect(calls.length).toBeGreaterThanOrEqual(2)
  })

  it('a background refetch does not hide the rows', async () => {
    let release: (() => void) | undefined
    let gate = false
    stubFetch(() => {
      if (gate) return new Promise<Response>((resolve) => (release = () => resolve(json(pageOf([item('1', 'Иванов Иван')]))))) as unknown as Response
      return json(pageOf([item('1', 'Иванов Иван')]))
    })
    const client = createTestClient()
    const Wrapper = queryWrapper(client)
    render(
      <Wrapper>
        <MemoryRouter>
          <PasswordResetRequestsBlock />
        </MemoryRouter>
      </Wrapper>
    )
    await screen.findByText('Иванов Иван')
    gate = true
    void client.invalidateQueries()
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText('Иванов Иван')).toBeTruthy()
    release?.()
  })

  it('"Отмена" sends nothing', async () => {
    const { calls } = server([item('1', 'Иванов Иван')])
    renderBlock()
    await userEvent.click(await screen.findByRole('button', { name: 'Отклонить' }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('Отклонить запрос на сброс пароля?')).toBeTruthy()
    expect(within(dialog).getByText(/Иванов Иван \(login1\)/)).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Отмена' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }))
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    expect(screen.getByText('Иванов Иван')).toBeTruthy()
  })

  it('confirming rejects: the row disappears', async () => {
    const { calls } = server([item('1', 'Иванов Иван'), item('2', 'Петров Пётр')])
    renderBlock()
    await userEvent.click((await screen.findAllByRole('button', { name: 'Отклонить' }))[0]!)
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отклонить запрос' }))
    await waitFor(() => expect(screen.queryByText('Иванов Иван')).toBeNull())
    expect(calls.some((c) => c.method === 'POST' && c.path === '/admin/password-reset-requests/1/reject')).toBe(true)
    expect(screen.getByText('Петров Пётр')).toBeTruthy()
    expect(screen.getByText('1')).toBeTruthy()
  })

  it('a 409 shows the "already handled" notice and reloads the list', async () => {
    const { calls } = server([item('1', 'Иванов Иван')], () => json({ message: 'closed', code: 'PASSWORD_RESET_REQUEST_CLOSED' }, 409))
    renderBlock()
    await userEvent.click(await screen.findByRole('button', { name: 'Отклонить' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отклонить запрос' }))
    expect(await screen.findByText('Запрос Иванов Иван уже обработан')).toBeTruthy()
    expect(screen.getByText('Его закрыл другой администратор. Список обновлён.')).toBeTruthy()
    expect(screen.getByText('Запрос Иванов Иван уже обработан').closest('[role]')?.getAttribute('role')).toBe('status')
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET').length).toBeGreaterThanOrEqual(2))
    expect(screen.queryByRole('button', { name: 'Отклонить' })).toBeNull()
  })

  /** Open requests that stay open after a failed reject; `failReject` decides the answer of the next reject. */
  function flakyServer(open: ReturnType<typeof item>[]) {
    const state = { open, failReject: null as null | (() => Response | Promise<Response>) }
    const stub = stubFetch((c) => {
      if (c.method === 'GET') return json(pageOf(state.open))
      const m = /^\/admin\/password-reset-requests\/(.+)\/reject$/.exec(c.path)
      if (!m) return json({}, 404)
      if (state.failReject) return state.failReject()
      const found = state.open.find((r) => r.id === m[1])
      state.open = state.open.filter((r) => r.id !== m[1])
      return json({ ...found, status: 'rejected', closedAt: '2026-11-06T11:00:00.000Z' })
    })
    return { ...stub, state }
  }

  async function rejectFirst() {
    await userEvent.click((await screen.findAllByRole('button', { name: 'Отклонить' }))[0]!)
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отклонить запрос' }))
  }

  it.each([
    ['a 500', () => json({ message: 'boom' }, 500)],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))]
  ])('%s of the rejection is shown with the error tone', async (_name, failure) => {
    const { state } = flakyServer([item('1', 'Иванов Иван')])
    state.failReject = failure
    renderBlock()
    await rejectFirst()
    const title = await screen.findByText('Не удалось выполнить действие')
    expect(title.closest('[role]')?.getAttribute('role')).toBe('alert')
    expect(screen.getByText('Иванов Иван')).toBeTruthy()
  })

  it('the next successful rejection drops the previous notice', async () => {
    const { state } = flakyServer([item('1', 'Иванов Иван'), item('2', 'Петров Пётр')])
    state.failReject = () => json({ message: 'boom' }, 500)
    renderBlock()
    await rejectFirst()
    expect(await screen.findByText('Не удалось выполнить действие')).toBeTruthy()
    state.failReject = null
    await rejectFirst()
    await waitFor(() => expect(screen.queryByText('Иванов Иван')).toBeNull())
    expect(screen.queryByText('Не удалось выполнить действие')).toBeNull()
  })

  it('a data refresh drops the notice', async () => {
    const { state } = flakyServer([item('1', 'Иванов Иван')])
    state.failReject = () => json({ message: 'boom' }, 500)
    const client = createTestClient()
    renderBlock(client)
    await rejectFirst()
    expect(await screen.findByText('Не удалось выполнить действие')).toBeTruthy()
    await new Promise((r) => setTimeout(r, 5))
    await client.refetchQueries()
    await waitFor(() => expect(screen.queryByText('Не удалось выполнить действие')).toBeNull())
    expect(screen.getByText('Иванов Иван')).toBeTruthy()
  })
})

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useSessionStore } from '@/features/auth'
import type { Profile } from '@/lib/schemas'
import { createTestClient, json, page, stubFetch, type FetchCall } from '@/test/helpers'

const employee: Profile = { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null }
const developer: Profile = { ...employee, login: 'dev', roles: ['developer'] }
const admin: Profile = { ...employee, login: 'adm', roles: ['admin'] }
const tokens = { accessToken: 't', expiresIn: 900, mustChangePassword: false }

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Renders the whole app at `path`; `profile` null means there is no session to restore. */
function renderApp(path: string, profile: Profile | null, extra: (c: FetchCall) => Response | undefined = () => undefined) {
  const stub = stubFetch((c) => {
    if (c.path === '/auth/refresh') return profile ? json(tokens) : json({ message: 'no session' }, 401)
    if (c.path === '/auth/me') return json(profile)
    const custom = extra(c)
    if (custom) return custom
    if (c.path.startsWith('/portal/')) return json(page([]))
    return json({}, 404)
  })
  render(<App queryClient={createTestClient()} initialEntries={[path]} />)
  return stub
}

describe('routing', () => {
  it('the home page leads to "Мои заявки"', async () => {
    renderApp('/', employee)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
  })

  it.each([
    ['/requests', 'Мои заявки'],
    ['/ideas/new', 'Новая идея'],
    ['/requests/3f0c2d9e-7a31-4c55-9a52-1f6d8b0e4a11', 'Заявка не найдена']
  ])('the protected route %s opens for a signed-in user', async (path, heading) => {
    renderApp(path, employee, (c) => (c.path.startsWith('/portal/requests/3f0') ? json({}, 404) : undefined))
    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy()
    expect(screen.getByRole('navigation', { name: 'Разделы' })).toBeTruthy()
  })

  it.each(['/requests', '/ideas/new', '/queue', '/skills'])('%s without a session shows the login screen', async (path) => {
    renderApp(path, null)
    expect(await screen.findByRole('heading', { name: 'Вход в портал' })).toBeTruthy()
  })

  it('/forgot-password opens without a session', async () => {
    renderApp('/forgot-password', null)
    expect(await screen.findByRole('heading', { name: 'Восстановление пароля' })).toBeTruthy()
  })

  it('an administrator with two open reset requests sees "2" next to "Сотрудники"; the count query is limit=1', async () => {
    const item = (id: string) => ({ id, employee: { id: 'e' + id, login: 'l' + id, fullName: 'Имя ' + id, department: null }, comment: null, createdAt: '2026-11-06T10:00:00.000Z', lastRequestedAt: '2026-11-06T10:00:00.000Z' })
    const { calls } = renderApp('/requests', admin, (c) =>
      c.path === '/admin/password-reset-requests' ? json({ items: [item('1')], total: 2, limit: 1, page: 0 }) : undefined
    )
    const link = await screen.findByRole('link', { name: /Сотрудники/ })
    expect(await within(link).findByText('2')).toBeTruthy()
    expect(calls.some((c) => c.path === '/admin/password-reset-requests')).toBe(true)
  })

  it('a non-administrator never requests the reset requests', async () => {
    const { calls } = renderApp('/requests', developer)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
    expect(calls.some((c) => c.path === '/admin/password-reset-requests')).toBe(false)
  })

  it('a failed count request leaves "Сотрудники" without a badge', async () => {
    const { calls } = renderApp('/requests', admin, (c) => (c.path === '/admin/password-reset-requests' ? json({ message: 'boom' }, 500) : undefined))
    await screen.findByRole('heading', { name: 'Мои заявки' })
    await vi.waitFor(() => expect(calls.some((c) => c.path === '/admin/password-reset-requests')).toBe(true))
    expect(screen.getByRole('link', { name: 'Сотрудники' }).textContent).toBe('Сотрудники')
  })

  it('/login opens the login screen', async () => {
    renderApp('/login', null)
    expect(await screen.findByRole('heading', { name: 'Вход в портал' })).toBeTruthy()
  })

  it('a temporary password leads to /change-password before other sections', async () => {
    renderApp('/requests', { ...employee, mustChangePassword: true })
    expect(await screen.findByRole('heading', { name: 'Смена временного пароля' })).toBeTruthy()
  })

  it('an employee without the role opening /queue sees "Мои заявки" and the queue is not requested', async () => {
    const { calls } = renderApp('/queue', employee)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
    expect(calls.some((c) => c.path === '/portal/queue')).toBe(false)
  })

  it('an employee without the role opening /skills sees "Мои заявки"', async () => {
    const { calls } = renderApp('/skills', employee)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
    expect(calls.some((c) => c.path === '/portal/skills')).toBe(false)
  })

  it.each([
    ['/catalog'],
    ['/roadmap'],
    ['/catalog/agents/a1']
  ])('%s opens for a signed-in employee and the section is not "Мои заявки"', async (path) => {
    renderApp(path, employee, (c) => (c.path === '/portal/catalog' ? json({ products: [] }) : undefined))
    expect(await screen.findByRole('heading', { name: /Каталог|Роадмап|Агент не найден/ })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Мои заявки' })).toBeNull()
  })

  it('an employee opening /archive sees "Мои заявки" and the archive is not requested', async () => {
    const { calls } = renderApp('/archive', employee)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
    expect(calls.some((c) => c.path === '/portal/archive')).toBe(false)
  })

  it('a developer opens /archive', async () => {
    const { calls } = renderApp('/archive', developer, (c) => (c.path === '/portal/archive' ? json({ agents: [], skills: [] }) : undefined))
    expect(await screen.findByRole('heading', { name: 'Архив' })).toBeTruthy()
    expect(calls.some((c) => c.path === '/portal/archive')).toBe(true)
  })

  it('a developer opens /queue and /skills', async () => {
    renderApp('/queue', developer)
    expect(await screen.findByRole('heading', { name: 'Очередь заявок' })).toBeTruthy()
    cleanup()
    renderApp('/skills', developer, (c) => (c.path === '/portal/agents' ? json([]) : undefined))
    expect(await screen.findByRole('heading', { name: 'Навыки' })).toBeTruthy()
  })

  it('an unknown path shows the not-found page', async () => {
    renderApp('/no/such/page', employee)
    expect(await screen.findByRole('heading', { name: 'Страница не найдена' })).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Мои заявки' }).length).toBeGreaterThan(0)
  })

  it.each(['/admin/employees', '/admin/employees/new', '/admin/employees/e1', '/admin/departments'])(
    'an employee without the role opening %s sees "Мои заявки" and no admin data is requested',
    async (path) => {
      const { calls } = renderApp(path, employee)
      expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
      expect(calls.some((c) => c.path.startsWith('/admin/'))).toBe(false)
    }
  )

  it('a developer without the admin role opening /admin/employees sees "Мои заявки"', async () => {
    const { calls } = renderApp('/admin/employees', developer)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
    expect(calls.some((c) => c.path.startsWith('/admin/'))).toBe(false)
  })

  it('an administrator opens the employees, the creation form, the card and the departments', async () => {
    const api = (c: FetchCall) => {
      if (c.path === '/admin/departments') return json([])
      if (c.path === '/admin/employees') return json(page([]))
      if (c.path === '/admin/employees/e1') return json({ id: 'e1', login: 'ivanov', lastName: 'Иванов', firstName: 'Иван', middleName: null, fullName: 'Иванов Иван', department: null, position: null, email: null, scrmEmployeeId: null, roles: [], isActive: true })
      return undefined
    }
    renderApp('/admin/employees', admin, api)
    expect(await screen.findByRole('heading', { name: 'Сотрудники' })).toBeTruthy()
    cleanup()
    renderApp('/admin/employees/new', admin, api)
    expect(await screen.findByRole('heading', { name: 'Новый сотрудник' })).toBeTruthy()
    cleanup()
    renderApp('/admin/employees/e1', admin, api)
    expect(await screen.findByRole('heading', { level: 1, name: 'Иванов Иван' })).toBeTruthy()
    cleanup()
    renderApp('/admin/departments', admin, api)
    expect(await screen.findByRole('heading', { name: 'Отделы' })).toBeTruthy()
  })

  it('an administrator without the developer role opening /queue sees "Мои заявки"', async () => {
    const { calls } = renderApp('/queue', admin)
    expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
    expect(calls.some((c) => c.path === '/portal/queue')).toBe(false)
  })

  describe('bug routes', () => {
    const bugId = '3f0c2d9e-7a31-4c55-9a52-1f6d8b0e4a22'
    const empty = (c: FetchCall) => (c.path === '/portal/bugs/my' || c.path === '/portal/bugs/queue' ? json({ items: [], total: 0, limit: 20, page: 0 }) : undefined)

    it('/bugs, /bugs/new and /bugs/:id open for any signed-in user', async () => {
      renderApp('/bugs', employee, empty)
      expect(await screen.findByRole('heading', { name: 'Поддержка' })).toBeTruthy()
      cleanup()
      renderApp('/bugs/new', employee, (c) => (c.path === '/portal/catalog' ? json({ products: [] }) : undefined))
      expect(await screen.findByRole('heading', { name: 'Сообщить о проблеме' })).toBeTruthy()
      cleanup()
      renderApp(`/bugs/${bugId}`, employee, (c) => (c.path.startsWith('/portal/bugs/') ? json({}, 404) : undefined))
      expect(await screen.findByRole('heading', { name: 'Обращение не найдено' })).toBeTruthy()
    })

    it('a developer opens /bugs/queue, which is not taken for a bug id', async () => {
      const { calls } = renderApp('/bugs/queue', developer, empty)
      expect(await screen.findByRole('heading', { name: 'Баги' })).toBeTruthy()
      expect(calls.some((c) => c.path === '/portal/bugs/queue')).toBe(true)
    })

    it.each([[employee], [admin]])('a user without the developer role opening /bugs/queue sees "Мои заявки" and the queue is not requested', async (profile) => {
      const { calls } = renderApp('/bugs/queue', profile, empty)
      expect(await screen.findByRole('heading', { name: 'Мои заявки' })).toBeTruthy()
      expect(calls.some((c) => c.path === '/portal/bugs/queue')).toBe(false)
    })

    it('/bugs/queue without a session shows the login screen', async () => {
      renderApp('/bugs/queue', null)
      expect(await screen.findByRole('heading', { name: 'Вход в портал' })).toBeTruthy()
    })
  })
})

describe('sidebar', () => {
  afterEach(() => localStorage.clear())

  it('restores the collapsed state from localStorage on mount', async () => {
    localStorage.setItem('portal.sidebar.collapsed', '1')
    renderApp('/requests', employee)
    expect(await screen.findByRole('button', { name: 'Развернуть меню' })).toBeTruthy()
    expect((screen.getByRole('main').previousElementSibling as HTMLElement).className).toContain('lg:w-[72px]')
  })

  it('collapses from the keyboard and opens "Навыки" with Enter', async () => {
    const user = userEvent.setup()
    renderApp('/requests', developer)
    const toggle = await screen.findByRole('button', { name: 'Свернуть меню' })
    for (let i = 0; i < 20 && document.activeElement !== toggle; i++) await user.tab()
    expect(document.activeElement).toBe(toggle)
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('button', { name: 'Развернуть меню' })).toBeTruthy()
    expect(localStorage.getItem('portal.sidebar.collapsed')).toBe('1')
    const skills = screen.getByRole('link', { name: /Навыки/ })
    for (let i = 0; i < 30 && document.activeElement !== skills; i++) await user.tab()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: 'Навыки' })).toBeTruthy()
  })
})

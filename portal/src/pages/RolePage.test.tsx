import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { adminRoleFixture, managerRoleFixture, permissionsCatalogFixture } from '@/features/roles/model/roles.fixtures'
import { createTestClient, json, queryWrapper, stubFetch, type FetchCall } from '@/test/helpers'
import { RolePage } from './RolePage'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'e2', login: 'akotova', mustChangePassword: false, roles: ['admin'], fullName: 'Котова Анна Сергеевна', lastName: 'Котова', firstName: 'Анна', middleName: 'Сергеевна', position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderAt(path: string) {
  const Wrapper = queryWrapper(createTestClient())
  render(
    <Wrapper>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/roles" element={<p>roles-list</p>} />
          <Route path="/admin/roles/new" element={<RolePage />} />
          <Route path="/admin/roles/:id" element={<RolePage />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>
  )
}

function api(extra: (c: FetchCall) => Response | undefined = () => undefined) {
  return stubFetch((c) => {
    const custom = extra(c)
    if (custom) return custom
    if (c.path === '/admin/permissions') return json(permissionsCatalogFixture)
    if (c.path === `/admin/roles/${managerRoleFixture.id}` && c.method === 'GET') return json({ ...managerRoleFixture, employeeCount: 8 })
    if (c.path === `/admin/roles/${adminRoleFixture.id}`) return json(adminRoleFixture)
    if (c.path === '/admin/roles' && c.method === 'POST') return json({ ...managerRoleFixture, id: 'new' }, 201)
    if (c.path === `/admin/roles/${managerRoleFixture.id}` && c.method === 'PATCH') return json(managerRoleFixture)
    if (c.path === `/admin/roles/${managerRoleFixture.id}` && c.method === 'DELETE') return new Response(null, { status: 204 })
    return json({ code: 'ROLE_NOT_FOUND', message: 'нет' }, 404)
  })
}

describe('RolePage: creation', () => {
  it('shows the heading, the back link and the empty form after the catalog loads', async () => {
    api()
    renderAt('/admin/roles/new')
    expect(await screen.findByRole('heading', { level: 1, name: 'Новая роль' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Роли/ }).getAttribute('href')).toBe('/admin/roles')
    expect(screen.getByText(/Назначить роль сотрудникам можно в их карточках/)).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Создать роль' })).toBeTruthy()
  })

  it('creates the role and goes to the list', async () => {
    const { calls } = api()
    renderAt('/admin/roles/new')
    await userEvent.type(await screen.findByLabelText('Название'), 'Аналитик')
    await userEvent.click(screen.getByRole('button', { name: 'Создать роль' }))
    expect(await screen.findByText('roles-list')).toBeTruthy()
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Аналитик', description: '', grants: [] })
  })

  it('shows ROLE_NAME_TAKEN at the name field and stays on the page', async () => {
    api((c) => (c.method === 'POST' ? json({ code: 'ROLE_NAME_TAKEN', message: 'занято' }, 409) : undefined))
    renderAt('/admin/roles/new')
    await userEvent.type(await screen.findByLabelText('Название'), 'Аналитик')
    await userEvent.click(screen.getByRole('button', { name: 'Создать роль' }))
    expect(await screen.findByText('Роль с таким названием уже есть')).toBeTruthy()
    expect(screen.queryByText('roles-list')).toBeNull()
  })
})

describe('RolePage: existing role', () => {
  const path = `/admin/roles/${managerRoleFixture.id}`

  it('shows a loading state, then the card with the meta line', async () => {
    api()
    renderAt(path)
    expect(screen.getByRole('status').textContent).toContain('Загружаем')
    expect(await screen.findByRole('heading', { level: 1, name: 'Руководитель отдела' })).toBeTruthy()
    expect(screen.getByText('Кастомная роль · назначена 8 сотрудникам')).toBeTruthy()
    expect((screen.getByLabelText('Название') as HTMLInputElement).value).toBe('Руководитель отдела')
  })

  it('saves with PATCH and goes to the list', async () => {
    const { calls } = api()
    renderAt(path)
    await userEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))
    expect(await screen.findByText('roles-list')).toBeTruthy()
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Руководитель отдела', description: 'Видит задачи подчинённых', grants: managerRoleFixture.grants })
  })

  it('deletes through the confirmation and goes to the list even when the deleted role then answers 404', async () => {
    let deleted = false
    api((c) => {
      if (c.path === `/admin/roles/${managerRoleFixture.id}` && c.method === 'DELETE') {
        deleted = true
        return new Response(null, { status: 204 })
      }
      if (deleted && c.path === `/admin/roles/${managerRoleFixture.id}` && c.method === 'GET') return json({ code: 'ROLE_NOT_FOUND', message: 'нет' }, 404)
      return undefined
    })
    renderAt(path)
    await userEvent.click(await screen.findByRole('button', { name: 'Удалить роль' }))
    await userEvent.click(screen.getByRole('button', { name: 'Удалить' }))
    expect(await screen.findByText('roles-list')).toBeTruthy()
  })

  it('goes back to the list on "Отмена"', async () => {
    api()
    renderAt(path)
    await userEvent.click(await screen.findByRole('button', { name: 'Отмена' }))
    expect(await screen.findByText('roles-list')).toBeTruthy()
  })

  it('shows the administrator read-only with the "Системная" badge and no actions', async () => {
    api()
    renderAt(`/admin/roles/${adminRoleFixture.id}`)
    expect(await screen.findByText('Системная')).toBeTruthy()
    expect(screen.getByText('Системная роль · назначена 2 сотрудникам')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Удалить роль' })).toBeNull()
  })

  it('shows "Роль не найдена" with a way back on 404', async () => {
    api()
    renderAt('/admin/roles/missing')
    expect(await screen.findByText('Роль не найдена')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'К списку ролей' }).getAttribute('href')).toBe('/admin/roles')
  })

  it('shows an error with "Повторить" when the load fails', async () => {
    let fail = true
    api((c) => (c.path === '/admin/permissions' && fail ? ((fail = false), json({ message: 'boom' }, 500)) : undefined))
    renderAt(path)
    const retry = await screen.findByRole('button', { name: 'Повторить' })
    await userEvent.click(retry)
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Руководитель отдела' })).toBeTruthy())
  })
})

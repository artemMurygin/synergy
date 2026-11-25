import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminRoleFixture, developerRoleFixture, employeeRoleFixture, managerRoleFixture } from '@/features/roles/model/roles.fixtures'
import type { Role } from '@/features/roles'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { RolesPage } from './RolesPage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}

function renderPage() {
  const Wrapper = queryWrapper(createTestClient())
  render(
    <Wrapper>
      <MemoryRouter initialEntries={['/admin/roles']}>
        <Routes>
          <Route path="/admin/roles" element={<RolesPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>
  )
}

const system: Role[] = [adminRoleFixture, developerRoleFixture, employeeRoleFixture]

describe('RolesPage', () => {
  it('shows the heading, the roles and the button «Создать роль»', async () => {
    stubFetch((c) => (c.path === '/admin/roles' ? json([...system, managerRoleFixture]) : json({}, 404)))
    renderPage()
    expect(screen.getByRole('heading', { name: 'Роли' })).toBeTruthy()
    expect(await screen.findByText('Руководитель отдела')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Создать роль' })).toBeTruthy()
    expect(screen.queryByText('Своих ролей пока нет')).toBeNull()
  })

  it('shows the loading state', () => {
    stubFetch(() => new Promise<Response>(() => undefined) as unknown as Response)
    renderPage()
    expect(within(screen.getByRole('status')).getByText('Загружаем роли…')).toBeTruthy()
  })

  it('keeps the system roles and shows the empty block when there are no custom ones', async () => {
    stubFetch((c) => (c.path === '/admin/roles' ? json(system) : json({}, 404)))
    renderPage()
    expect(await screen.findByText('Своих ролей пока нет')).toBeTruthy()
    expect(screen.getByText('Создайте роль, например «Руководитель отдела»')).toBeTruthy()
    expect(screen.getAllByText('Системная')).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: 'Создать роль' }).length).toBeGreaterThan(0)
  })

  it('shows the error with a retry that reloads the list', async () => {
    let fail = true
    stubFetch((c) => {
      if (c.path !== '/admin/roles') return json({}, 404)
      return fail ? json({ message: 'Сервис недоступен' }, 500) : json([...system, managerRoleFixture])
    })
    renderPage()
    expect(await screen.findByText('Не удалось загрузить роли')).toBeTruthy()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('Руководитель отдела')).toBeTruthy()
  })

  it('goes to the creation page', async () => {
    stubFetch((c) => (c.path === '/admin/roles' ? json([...system, managerRoleFixture]) : json({}, 404)))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Создать роль' }))
    expect(screen.getByTestId('where').textContent).toBe('/admin/roles/new')
  })

  it('opens a role on its page', async () => {
    stubFetch((c) => (c.path === '/admin/roles' ? json([...system, managerRoleFixture]) : json({}, 404)))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Изменить роль Руководитель отдела' }))
    expect(screen.getByTestId('where').textContent).toBe(`/admin/roles/${managerRoleFixture.id}`)
  })
})

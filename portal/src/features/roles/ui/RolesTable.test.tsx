import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminRoleFixture, developerRoleFixture, employeeRoleFixture, managerRoleFixture } from '../model/roles.fixtures'
import { RolesTable } from './RolesTable'

afterEach(cleanup)

const all = [adminRoleFixture, developerRoleFixture, employeeRoleFixture, managerRoleFixture]

function setup(renderDelete?: (role: (typeof all)[number]) => React.ReactNode) {
  const onOpen = vi.fn()
  render(<RolesTable roles={all} onOpen={onOpen} renderDelete={renderDelete} />)
  return { onOpen }
}

const row = (name: string) => screen.getByText(name, { selector: 'span' }).closest('tr') as HTMLElement

describe('RolesTable', () => {
  it('has the columns Роль, Описание, Прав, Сотрудников', () => {
    setup()
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['Роль', 'Описание', 'Прав', 'Сотрудников'])
    )
  })

  it('shows the name with the badge «Системная», the description and both counts', () => {
    setup()
    const r = within(row('Администратор'))
    expect(r.getByText('Системная')).toBeTruthy()
    expect(r.getByText('Полный доступ')).toBeTruthy()
    expect(r.getByText('6')).toBeTruthy()
    expect(r.getByText('2')).toBeTruthy()
  })

  it('has no badge for a custom role', () => {
    setup()
    const r = within(row('Руководитель отдела'))
    expect(r.queryByText('Системная')).toBeNull()
    expect(r.getByText('Видит задачи подчинённых')).toBeTruthy()
  })

  it('shows «все, всегда» instead of the count for the employee role', () => {
    setup()
    const r = within(row('Сотрудник'))
    expect(r.getByText('все, всегда')).toBeTruthy()
    expect(r.queryByText('40')).toBeNull()
  })

  it('opens the admin role read-only and the others for editing', async () => {
    const { onOpen } = setup()
    expect(screen.getByRole('button', { name: 'Открыть роль Администратор' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Изменить роль Руководитель отдела' }))
    expect(onOpen).toHaveBeenCalledWith(managerRoleFixture)
    expect(screen.getByRole('button', { name: 'Изменить роль Разработчик' })).toBeTruthy()
  })

  it('renders the delete slot for custom roles only', () => {
    setup((role) => <button type="button">Удалить роль {role.name}</button>)
    expect(screen.getByRole('button', { name: 'Удалить роль Руководитель отдела' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Удалить роль (Администратор|admin|developer|employee)/ })).toBeNull()
  })
})

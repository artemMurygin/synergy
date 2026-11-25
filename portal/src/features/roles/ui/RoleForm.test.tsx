import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminRoleFixture, managerRoleFixture, permissionsCatalogFixture } from '../model/roles.fixtures'
import type { Role } from '../model/roles.schema'
import { RoleForm, type RoleFormProps } from './RoleForm'

afterEach(cleanup)

const developerRole: Role = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'developer',
  description: 'Очередь заявок',
  system: true,
  grants: [{ permission: 'tasks.read', scope: 'own' }],
  employeeCount: 5
}

function setup(props: Partial<RoleFormProps> = {}) {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  render(<RoleForm catalog={permissionsCatalogFixture} onSubmit={onSubmit} onCancel={onCancel} {...props} />)
  return { onSubmit, onCancel }
}

describe('RoleForm: creation', () => {
  it('starts empty with the "Создать роль" button', () => {
    setup()
    expect((screen.getByLabelText('Название') as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('button', { name: 'Создать роль' })).toBeTruthy()
    expect(screen.getByText('обязательно, уникальное')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Удалить роль' })).toBeNull()
  })

  it('does not submit an empty name and shows the error at the field with focus', async () => {
    const { onSubmit } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Создать роль' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByText('Введите название роли')).toBeTruthy()
    const name = screen.getByLabelText('Название')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(name)
  })

  it('treats a blank name as empty', async () => {
    const { onSubmit } = setup()
    await userEvent.type(screen.getByLabelText('Название'), '   ')
    await userEvent.click(screen.getByRole('button', { name: 'Создать роль' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByText('Введите название роли')).toBeTruthy()
  })

  it('submits the trimmed name, the description and the chosen grants', async () => {
    const { onSubmit } = setup()
    await userEvent.type(screen.getByLabelText('Название'), '  Аналитик ')
    await userEvent.type(screen.getByLabelText('Описание'), 'Отчёты')
    await userEvent.click(screen.getByRole('combobox', { name: 'Задачи: Читать' }))
    await userEvent.click(screen.getByRole('option', { name: /Отдела/ }))
    await userEvent.click(screen.getByRole('switch', { name: 'Задачи: Создавать' }))
    await userEvent.click(screen.getByRole('button', { name: 'Создать роль' }))
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Аналитик',
      description: 'Отчёты',
      grants: [{ permission: 'tasks.read', scope: 'department' }, { permission: 'tasks.create' }]
    })
  })
})

describe('RoleForm: server answers', () => {
  it('shows ROLE_NAME_TAKEN at the name field and moves focus there', () => {
    setup({ errors: { name: 'Роль с таким названием уже есть' } })
    expect(screen.getByText('Роль с таким названием уже есть')).toBeTruthy()
    const name = screen.getByLabelText('Название')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(name)
  })

  it('shows a general error in an alert', () => {
    setup({ errors: { general: 'Системную роль нельзя изменить или удалить' } })
    expect(screen.getByText('Системную роль нельзя изменить или удалить')).toBeTruthy()
  })

  it('shows "Сохраняем…" and locks the fields while the request runs', () => {
    setup({ role: managerRoleFixture, isSubmitting: true })
    const save = screen.getByRole('button', { name: 'Сохраняем…' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    expect((screen.getByLabelText('Название') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Описание') as HTMLTextAreaElement).disabled).toBe(true)
  })
})

describe('RoleForm: custom role', () => {
  it('fills the fields and the matrix from the role', () => {
    setup({ role: managerRoleFixture })
    expect((screen.getByLabelText('Название') as HTMLInputElement).value).toBe('Руководитель отдела')
    expect((screen.getByLabelText('Описание') as HTMLTextAreaElement).value).toBe('Видит задачи подчинённых')
    expect(screen.getByRole('combobox', { name: 'Задачи: Читать' }).textContent).toContain('Подчинённые')
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeTruthy()
  })

  it('replaces the grants as a whole on save', async () => {
    const { onSubmit } = setup({ role: managerRoleFixture })
    await userEvent.click(screen.getByRole('combobox', { name: 'Задачи: Читать' }))
    await userEvent.click(screen.getByRole('option', { name: /Нет/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Руководитель отдела', description: 'Видит задачи подчинённых', grants: [{ permission: 'tasks.create' }] })
  })

  it('cancels and renders the delete action slot', async () => {
    const { onCancel } = setup({ role: managerRoleFixture, deleteAction: <button type="button">Удалить роль</button> })
    expect(screen.getByRole('button', { name: 'Удалить роль' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(onCancel).toHaveBeenCalled()
  })
})

describe('RoleForm: administrator', () => {
  it('is read-only: no save, locked fields and matrix, a notice', () => {
    setup({ role: adminRoleFixture })
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Отмена' })).toBeNull()
    expect(screen.getByText('Права администратора изменить нельзя')).toBeTruthy()
    expect((screen.getByLabelText('Название') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Описание') as HTMLTextAreaElement).disabled).toBe(true)
    expect((screen.getByRole('combobox', { name: 'Задачи: Читать' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('системная')).toBeTruthy()
  })
})

describe('RoleForm: developer and employee', () => {
  it('locks the name but keeps the description and the matrix editable', async () => {
    const { onSubmit } = setup({ role: developerRole })
    expect((screen.getByLabelText('Название') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('нельзя переименовать')).toBeTruthy()
    expect(screen.getByText('Системная роль: удалить и переименовать нельзя')).toBeTruthy()
    expect((screen.getByLabelText('Описание') as HTMLTextAreaElement).disabled).toBe(false)
    await userEvent.click(screen.getByRole('combobox', { name: 'Задачи: Читать' }))
    await userEvent.click(screen.getByRole('option', { name: /Все/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    expect(onSubmit).toHaveBeenCalledWith({ name: 'developer', description: 'Очередь заявок', grants: [{ permission: 'tasks.read', scope: 'all' }] })
  })
})

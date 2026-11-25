import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RolesEditor, type RolesEditorProps } from './RolesEditor'

afterEach(cleanup)

function setup(props: Partial<RolesEditorProps> = {}) {
  const onSave = vi.fn()
  const element = (extra: Partial<RolesEditorProps> = {}) => <RolesEditor value={[DEV]} roles={options} onSave={onSave} {...props} {...extra} />
  const view = render(element())
  return { onSave, rerender: (extra: Partial<RolesEditorProps>) => view.rerender(element(extra)) }
}

const ADMIN = '00000000-0000-4000-8000-000000000001'
const DEV = 'role-dev'
const EMPLOYEE = '00000000-0000-4000-8000-000000000003'
const ANALYST = 'role-analyst'
const options = [
  { id: ADMIN, name: 'Администратор', description: 'сотрудники и отделы', system: true },
  { id: DEV, name: 'Разработчик', description: 'очередь заявок и навыки', system: true },
  { id: EMPLOYEE, name: 'Сотрудник', description: 'базовые права', system: true },
  { id: ANALYST, name: 'Аналитик', description: 'отчёты', system: false }
]

const checkbox = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const save = () => screen.getByRole('button', { name: /Сохранить роли|Сохраняем/ }) as HTMLButtonElement

describe('RolesEditor', () => {
  it('is a group "Роли" with every role of the dictionary and its explanation', () => {
    setup()
    const group = screen.getByRole('group', { name: 'Роли' })
    expect(within(group).getByRole('checkbox', { name: 'Разработчик' })).toBeTruthy()
    expect(within(group).getByRole('checkbox', { name: 'Администратор' })).toBeTruthy()
    expect(screen.getByText('очередь заявок и навыки')).toBeTruthy()
    expect(screen.getByText('сотрудники и отделы')).toBeTruthy()
    expect(within(group).getByRole('checkbox', { name: 'Аналитик' })).toBeTruthy()
  })

  it('splits the roles into «Системные» and «Кастомные»', () => {
    setup()
    expect(screen.getByText('Системные')).toBeTruthy()
    expect(screen.getByText('Кастомные')).toBeTruthy()
  })

  it('shows no group captions when all roles are of one kind', () => {
    setup({ roles: options.filter((role) => role.system) })
    expect(screen.queryByText('Кастомные')).toBeNull()
  })

  it('shows «Сотрудник» checked and disabled with «действует всегда», and never saves it', async () => {
    const { onSave } = setup()
    const employee = checkbox('Сотрудник')
    expect(employee.checked).toBe(true)
    expect(employee.disabled).toBe(true)
    expect(screen.getByText(/действует всегда/)).toBeTruthy()
    await userEvent.click(checkbox('Аналитик'))
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith([DEV, ANALYST])
  })

  it('checks the roles the employee has', () => {
    setup({ value: [ADMIN] })
    expect(checkbox('Разработчик').checked).toBe(false)
    expect(checkbox('Администратор').checked).toBe(true)
  })

  it('always shows the delay hint without a number and ties it to the group', () => {
    setup()
    const hint = screen.getByText(/Изменение вступит в силу не сразу/)
    expect(hint.textContent).toContain('после обновления его сессии')
    expect(hint.textContent).not.toMatch(/\d/)
    const group = screen.getByRole('group', { name: 'Роли' })
    expect(group.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent).toContain('Изменение вступит в силу не сразу')
  })

  it('keeps "Сохранить роли" disabled until the set changes', async () => {
    const { onSave } = setup()
    expect(save().disabled).toBe(true)
    await userEvent.click(checkbox('Администратор'))
    expect(save().disabled).toBe(false)
    await userEvent.click(checkbox('Администратор'))
    expect(save().disabled).toBe(true)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('saves the whole set', async () => {
    const { onSave } = setup()
    await userEvent.click(checkbox('Администратор'))
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith([ADMIN, DEV])
  })

  it('can save an empty set', async () => {
    const { onSave } = setup()
    await userEvent.click(checkbox('Разработчик'))
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith([])
  })

  it('shows "Роли сохранены" as a status after saving', () => {
    setup({ saved: true })
    expect(screen.getByText('Роли сохранены')).toBeTruthy()
  })

  it('on LAST_ADMIN shows the message and returns to the server set', async () => {
    const { rerender } = setup({ value: [ADMIN] })
    await userEvent.click(checkbox('Администратор'))
    expect(checkbox('Администратор').checked).toBe(false)
    rerender({ value: [ADMIN], lastAdminError: true })
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText('Нельзя снять роль «Администратор» с последнего активного администратора')).toBeTruthy()
    expect(within(alert).getByText('Сначала назначьте администратором другого сотрудника')).toBeTruthy()
    expect(checkbox('Администратор').checked).toBe(true)
    expect(save().disabled).toBe(true)
  })

  it('when the admin removes admin from himself shows the self message and returns to the server set', async () => {
    const { rerender } = setup({ value: [ADMIN] })
    await userEvent.click(checkbox('Администратор'))
    rerender({ value: [ADMIN], selfAdminError: true })
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText('Нельзя снять роль «Администратор» с самого себя')).toBeTruthy()
    expect(within(alert).getByText('Попросите другого администратора')).toBeTruthy()
    expect(checkbox('Администратор').checked).toBe(true)
  })

  it('follows a new set of roles from the server', () => {
    const { rerender } = setup({ value: [DEV] })
    rerender({ value: [DEV, ADMIN] })
    expect(checkbox('Администратор').checked).toBe(true)
  })

  it('shows a general error as an alert', () => {
    setup({ error: 'Не удалось сохранить роли' })
    expect(within(screen.getByRole('alert')).getByText('Не удалось сохранить роли')).toBeTruthy()
  })

  it('shows "Сохраняем…" and disables the button while pending', () => {
    setup({ pending: true })
    expect(save().textContent).toBe('Сохраняем…')
    expect(save().disabled).toBe(true)
  })

  it('never shows a role name in Latin', () => {
    setup({ value: [ADMIN, DEV] })
    expect(screen.queryByText(/\b(admin|developer|employee)\b/)).toBeNull()
  })
})

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PermissionGrant } from '@/lib/schemas'
import { permissionsCatalogFixture } from '../model/roles.fixtures'
import { PermissionMatrix } from './PermissionMatrix'

afterEach(cleanup)

function setup(value: PermissionGrant[], readOnly = false) {
  const onChange = vi.fn()
  render(<PermissionMatrix catalog={permissionsCatalogFixture} value={value} onChange={onChange} readOnly={readOnly} />)
  return { onChange }
}

describe('PermissionMatrix', () => {
  it('groups permissions under "Задачи" and "Расшифровки встреч"', () => {
    setup([])
    const tasks = screen.getByRole('group', { name: 'Задачи' })
    const transcripts = screen.getByRole('group', { name: 'Расшифровки встреч' })
    expect(within(tasks).getAllByRole('combobox')).toHaveLength(3)
    expect(within(tasks).getAllByRole('switch')).toHaveLength(1)
    expect(within(transcripts).getAllByRole('combobox')).toHaveLength(2)
    expect(within(transcripts).queryAllByRole('switch')).toHaveLength(0)
  })

  it('shows site_monitor.read under "Монитор сайта" as a switch and toggles it', async () => {
    const { onChange } = setup([])
    const group = screen.getByRole('group', { name: 'Монитор сайта' })
    expect(within(group).queryAllByRole('combobox')).toHaveLength(0)
    const sw = within(group).getByRole('switch', { name: 'Монитор сайта: Читать' })
    await userEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith([{ permission: 'site_monitor.read' }])
  })

  it('shows catalog.edit under "Ценовая политика" as a switch and toggles it', async () => {
    const { onChange } = setup([])
    const group = screen.getByRole('group', { name: 'Ценовая политика' })
    const sw = within(group).getByRole('switch', { name: 'Ценовая политика: Править' })
    await userEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith([{ permission: 'catalog.edit' }])
  })

  it('shows the scope of each grant and "Нет" for absent ones', () => {
    setup([{ permission: 'tasks.read', scope: 'department' }])
    expect(screen.getByRole('combobox', { name: 'Задачи: Читать' }).textContent).toContain('Отдела')
    expect(screen.getByRole('combobox', { name: 'Задачи: Изменять' }).textContent).toContain('Нет')
  })

  it('shows the permission code in the row', () => {
    setup([])
    expect(screen.getByText('tasks.read')).toBeTruthy()
    expect(screen.getByText('transcripts.update')).toBeTruthy()
  })

  it('adds a grant when a scope is chosen', async () => {
    const { onChange } = setup([{ permission: 'tasks.create' }])
    await userEvent.click(screen.getByRole('combobox', { name: 'Задачи: Читать' }))
    await userEvent.click(screen.getByRole('option', { name: /Подчинённые/ }))
    expect(onChange).toHaveBeenCalledWith([{ permission: 'tasks.create' }, { permission: 'tasks.read', scope: 'subordinates' }])
  })

  it('replaces the scope of an existing grant and drops it on "Нет"', async () => {
    const { onChange } = setup([{ permission: 'tasks.read', scope: 'own' }, { permission: 'tasks.update', scope: 'own' }])
    await userEvent.click(screen.getByRole('combobox', { name: 'Задачи: Читать' }))
    await userEvent.click(screen.getByRole('option', { name: /Все/ }))
    expect(onChange).toHaveBeenLastCalledWith([{ permission: 'tasks.update', scope: 'own' }, { permission: 'tasks.read', scope: 'all' }])
    await userEvent.click(screen.getByRole('combobox', { name: 'Задачи: Изменять' }))
    await userEvent.click(screen.getByRole('option', { name: /Нет/ }))
    expect(onChange).toHaveBeenLastCalledWith([{ permission: 'tasks.read', scope: 'own' }])
  })

  it('toggles tasks.create with the switch, without scope', async () => {
    const { onChange } = setup([])
    const sw = screen.getByRole('switch', { name: 'Задачи: Создавать' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    await userEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith([{ permission: 'tasks.create' }])
  })

  it('switches tasks.create off', async () => {
    const { onChange } = setup([{ permission: 'tasks.create' }, { permission: 'tasks.read', scope: 'own' }])
    const sw = screen.getByRole('switch', { name: 'Задачи: Создавать' })
    expect(sw.getAttribute('aria-checked')).toBe('true')
    await userEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith([{ permission: 'tasks.read', scope: 'own' }])
  })

  it('readOnly disables every control and shows the values', async () => {
    const { onChange } = setup([{ permission: 'tasks.read', scope: 'all' }, { permission: 'tasks.create' }], true)
    const select = screen.getByRole('combobox', { name: 'Задачи: Читать' }) as HTMLButtonElement
    expect(select.disabled).toBe(true)
    expect(select.textContent).toContain('Все')
    const sw = screen.getByRole('switch', { name: 'Задачи: Создавать' }) as HTMLButtonElement
    expect(sw.disabled).toBe(true)
    expect(sw.getAttribute('aria-checked')).toBe('true')
    await userEvent.click(sw)
    expect(onChange).not.toHaveBeenCalled()
  })
})

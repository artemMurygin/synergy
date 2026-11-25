import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScopeSelect } from './scope-select'

afterEach(cleanup)

const ALL = ['own', 'department', 'subordinates', 'all'] as const

function setup(props: Partial<React.ComponentProps<typeof ScopeSelect>> = {}) {
  const onChange = vi.fn()
  render(<ScopeSelect aria-label="Читать" value={null} options={ALL} onChange={onChange} {...props} />)
  return { onChange, trigger: screen.getByRole('combobox', { name: 'Читать' }) }
}

describe('ScopeSelect', () => {
  it('shows the label of the value, "Нет" for null', () => {
    const { trigger } = setup()
    expect(trigger.textContent).toContain('Нет')
  })

  it.each([
    ['own', 'Свои'],
    ['department', 'Отдела'],
    ['subordinates', 'Подчинённые'],
    ['all', 'Все']
  ] as const)('shows %s as %s', (value, label) => {
    const { trigger } = setup({ value })
    expect(trigger.textContent).toContain(label)
  })

  it('opens a listbox with "Нет" and every option', async () => {
    const { trigger } = setup({ value: 'own' })
    await userEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const options = screen.getAllByRole('option').map((o) => o.querySelector('[data-label]')?.textContent)
    expect(options).toEqual(['Нет', 'Свои', 'Отдела', 'Подчинённые', 'Все'])
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Свои')
  })

  it('offers only the given options plus "Нет"', async () => {
    const { trigger } = setup({ options: ['own', 'all'] })
    await userEvent.click(trigger)
    expect(screen.getAllByRole('option')).toHaveLength(3)
  })

  it('selects with the mouse and closes', async () => {
    const { trigger, onChange } = setup()
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('option', { name: /Отдела/ }))
    expect(onChange).toHaveBeenCalledWith('department')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('selecting "Нет" reports null', async () => {
    const { trigger, onChange } = setup({ value: 'all' })
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('option', { name: /Нет/ }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('works with the keyboard: arrows move, Enter selects, focus returns to the trigger', async () => {
    const { trigger, onChange } = setup({ value: 'own' })
    trigger.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith('department')
    expect(document.activeElement).toBe(trigger)
  })

  it('Escape closes without changing', async () => {
    const { trigger, onChange } = setup()
    await userEvent.click(trigger)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)
  })

  it('Home and End jump to the first and last option', async () => {
    const { trigger, onChange } = setup({ value: 'own' })
    trigger.focus()
    await userEvent.keyboard('{ArrowDown}{End}{Enter}')
    expect(onChange).toHaveBeenCalledWith('all')
  })

  it('disabled does not open', async () => {
    const { trigger, onChange } = setup({ disabled: true, value: 'all' })
    expect((trigger as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(trigger)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })
})

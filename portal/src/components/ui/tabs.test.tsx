import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Tabs, type TabItem } from './tabs'

afterEach(cleanup)

const items: TabItem[] = [
  { value: 'changed', label: 'Изменённые', badge: 446 },
  { value: 'added', label: 'Новые', badge: 26 },
  { value: 'removed', label: 'Удалённые', badge: 0 },
  { value: 'reliability', label: 'Надёжность', badge: 7, tone: 'warning' }
]

function setup(value = 'changed') {
  const onChange = vi.fn()
  render(<Tabs items={items} value={value} onChange={onChange} ariaLabel="Разделы отчёта" />)
  return { onChange }
}

describe('Tabs', () => {
  it('renders tablist with tabs and aria-selected', () => {
    setup('added')
    expect(screen.getByRole('tablist', { name: 'Разделы отчёта' })).toBeTruthy()
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(4)
    expect(screen.getByRole('tab', { name: /Новые/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: /Изменённые/ }).getAttribute('aria-selected')).toBe('false')
  })

  it('uses roving tabindex', () => {
    setup('added')
    expect(screen.getByRole('tab', { name: /Новые/ }).getAttribute('tabindex')).toBe('0')
    expect(screen.getByRole('tab', { name: /Изменённые/ }).getAttribute('tabindex')).toBe('-1')
  })

  it('shows badge numbers including zero and warning tone', () => {
    setup()
    expect(screen.getByText('446')).toBeTruthy()
    expect(screen.getByText('0')).toBeTruthy()
    expect(screen.getByText('7').getAttribute('data-tone')).toBe('warning')
    expect(screen.getByText('26').getAttribute('data-tone')).toBe('default')
  })

  it('selects on click', async () => {
    const { onChange } = setup()
    await userEvent.click(screen.getByRole('tab', { name: /Удалённые/ }))
    expect(onChange).toHaveBeenCalledWith('removed')
  })

  it('moves with arrows, wrapping around, and Home/End', async () => {
    const { onChange } = setup()
    screen.getByRole('tab', { name: /Изменённые/ }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenLastCalledWith('added')
    await userEvent.keyboard('{ArrowLeft}')
    expect(onChange).toHaveBeenLastCalledWith('changed')
    await userEvent.keyboard('{ArrowLeft}')
    expect(onChange).toHaveBeenLastCalledWith('reliability')
    await userEvent.keyboard('{End}')
    expect(onChange).toHaveBeenLastCalledWith('reliability')
    await userEvent.keyboard('{Home}')
    expect(onChange).toHaveBeenLastCalledWith('changed')
  })

  it('has a horizontally scrollable strip that does not scroll the page', () => {
    setup()
    const list = screen.getByRole('tablist')
    expect(list.className).toContain('overflow-x-auto')
    expect(list.className).toContain('max-w-full')
  })

  describe('pills variant', () => {
    const scroll = vi.fn()

    function setupPills(value = 'changed') {
      scroll.mockClear()
      Element.prototype.scrollIntoView = scroll
      const onChange = vi.fn()
      const view = render(<Tabs items={items} value={value} onChange={onChange} ariaLabel="Разделы отчёта" variant="pills" />)
      return { onChange, ...view }
    }

    it('puts the number into the label', () => {
      setupPills()
      expect(screen.getByRole('tab', { name: 'Новые 26' })).toBeTruthy()
      expect(screen.getByRole('tab', { name: 'Удалённые 0' })).toBeTruthy()
    })

    it('scrolls only the strip (scrollLeft), never the window via scrollIntoView', () => {
      const { rerender, onChange } = setupPills('added')
      const strip = screen.getByRole('tablist')
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 100 })
      screen.getByRole('tab', { name: /Надёжность/ }).getBoundingClientRect = () => ({ left: 300, width: 40 }) as DOMRect
      strip.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect
      rerender(<Tabs items={items} value="reliability" onChange={onChange} ariaLabel="Разделы отчёта" variant="pills" />)
      expect(strip.scrollLeft).toBe(270)
      expect(scroll).not.toHaveBeenCalled()
    })

    it('marks the active pill dark and keeps the warning tone', () => {
      setupPills('changed')
      expect(screen.getByRole('tab', { name: /Изменённые/ }).className).toContain('bg-ink')
      expect(screen.getByRole('tab', { name: /Надёжность/ }).getAttribute('data-tone')).toBe('warning')
      expect(screen.getByRole('tab', { name: /Новые/ }).getAttribute('data-tone')).toBe('default')
    })

    it('keeps the keyboard behaviour', async () => {
      const { onChange } = setupPills()
      screen.getByRole('tab', { name: /Изменённые/ }).focus()
      await userEvent.keyboard('{ArrowLeft}')
      expect(onChange).toHaveBeenLastCalledWith('reliability')
      expect(screen.getByRole('tab', { name: /Новые/ }).getAttribute('tabindex')).toBe('-1')
    })
  })
})

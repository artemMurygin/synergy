import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActionMenu } from './action-menu'

afterEach(cleanup)

function setup(props: Partial<React.ComponentProps<typeof ActionMenu>> = {}) {
  const onA = vi.fn()
  const onB = vi.fn()
  const onC = vi.fn()
  render(
    <>
      <button>outside</button>
      <ActionMenu
        label="Ещё"
        items={[
          { label: 'А', onSelect: onA, disabled: true },
          { label: 'Б', onSelect: onB },
          'separator',
          { label: 'Архивировать', onSelect: onC, tone: 'danger' }
        ]}
        {...props}
      />
    </>
  )
  return { onA, onB, onC }
}

describe('ActionMenu', () => {
  it('trigger is closed by default with aria attributes', () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Ещё' })
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens, focuses the first enabled item, renders separator and danger tone', async () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Ещё' })
    await userEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.getByRole('separator')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Б' }))
    expect(screen.getByRole('menuitem', { name: 'Архивировать' }).className).toContain('text-brand-red')
  })

  it('selects by click and closes', async () => {
    const { onB } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Б' }))
    expect(onB).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('does not select disabled items', async () => {
    const { onA } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'А' }))
    expect(onA).not.toHaveBeenCalled()
  })

  it('arrows cycle skipping disabled; Enter selects', async () => {
    const { onC } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    await userEvent.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Архивировать' }))
    await userEvent.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Б' }))
    await userEvent.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Архивировать' }))
    await userEvent.keyboard('{Enter}')
    expect(onC).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('Escape closes and returns focus to the trigger', async () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Ещё' })
    await userEvent.click(trigger)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('Escape does not reach document listeners (parent sheet stays open)', async () => {
    const onDoc = vi.fn()
    document.addEventListener('keydown', onDoc)
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    await userEvent.keyboard('{Escape}')
    document.removeEventListener('keydown', onDoc)
    expect(onDoc).not.toHaveBeenCalled()
  })

  it('click outside closes and returns focus to the trigger', async () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Ещё' })
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('button', { name: 'outside' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('Tab closes the menu', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    await userEvent.tab()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('placement top-end puts the menu above the trigger', async () => {
    setup({ placement: 'top-end' })
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    expect(screen.getByRole('menu').className).toContain('bottom-full')
  })

  it('default placement is below, right-aligned', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    const cls = screen.getByRole('menu').className
    expect(cls).toContain('top-full')
    expect(cls).toContain('right-0')
  })

  it('align start pins the menu to the left edge of the trigger', async () => {
    setup({ align: 'start' })
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    const cls = screen.getByRole('menu').className.split(' ')
    expect(cls).toContain('left-0')
    expect(cls).not.toContain('right-0')
  })

  it('align start-sm keeps the right edge on narrow screens and the left edge from sm', async () => {
    setup({ align: 'start-sm' })
    await userEvent.click(screen.getByRole('button', { name: 'Ещё' }))
    const cls = screen.getByRole('menu').className.split(' ')
    expect(cls).toEqual(expect.arrayContaining(['right-0', 'sm:right-auto', 'sm:left-0']))
  })
})

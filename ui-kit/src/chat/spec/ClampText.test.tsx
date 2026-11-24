import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ClampText } from './ClampText'

const sizes = { scrollHeight: 20, clientHeight: 20 }

beforeEach(() => {
  sizes.scrollHeight = 20
  sizes.clientHeight = 20
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => sizes.scrollHeight })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => sizes.clientHeight })
})

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
})

describe('ClampText', () => {
  it('has no toggle when the text fits', () => {
    render(<ClampText text="Короткий текст" lines={2} />)
    expect(screen.getByText('Короткий текст')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('clamps to the given number of lines', () => {
    const { rerender } = render(<ClampText text="Текст" lines={2} />)
    expect(screen.getByText('Текст').style.webkitLineClamp).toBe('2')
    rerender(<ClampText text="Текст" lines={4} />)
    expect(screen.getByText('Текст').style.webkitLineClamp).toBe('4')
  })

  it('shows "ещё" with aria-expanded=false on overflow', () => {
    sizes.scrollHeight = 80
    render(<ClampText text="Длинный текст" lines={2} />)
    const button = screen.getByRole('button', { name: 'ещё' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.className).toContain('text-accent-blue')
  })

  it('expands on click and collapses back', async () => {
    sizes.scrollHeight = 80
    const user = userEvent.setup()
    render(<ClampText text="Длинный текст" lines={2} />)
    await user.click(screen.getByRole('button', { name: 'ещё' }))
    const button = screen.getByRole('button', { name: 'свернуть' })
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Длинный текст').style.webkitLineClamp).toBe('')
    await user.click(button)
    expect(screen.getByRole('button', { name: 'ещё' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('works from the keyboard', async () => {
    sizes.scrollHeight = 80
    const user = userEvent.setup()
    render(<ClampText text="Длинный текст" lines={2} />)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'ещё' }))
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'свернуть' })).toBeTruthy()
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'ещё' })).toBeTruthy()
  })
})

describe('ClampText: linkify', () => {
  it('с linkify рендерит ссылку внутри обрезки', () => {
    render(<ClampText text="Смотри https://a.ru/x" lines={4} linkify />)
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('https://a.ru/x')
    expect(link.closest('span')?.parentElement?.style.webkitLineClamp || link.parentElement?.style.webkitLineClamp).toBeTruthy()
  })

  it('без linkify адрес остаётся текстом', () => {
    render(<ClampText text="Смотри https://a.ru/x" lines={4} />)
    expect(screen.queryByRole('link')).toBeNull()
  })
})

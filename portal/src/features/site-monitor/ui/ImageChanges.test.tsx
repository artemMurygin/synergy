import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ImageChanges } from './ImageChanges'

afterEach(cleanup)

const names = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1)}`)
const side = (list: string[]) => ({ count: list.length, names: list })

describe('ImageChanges', () => {
  it('shows removed names first with «−», then added with «+»', () => {
    const { container } = render(<ImageChanges images={{ removed: side(['Пристав']), added: side(['Риелтор', 'b.webp']) }} />)
    expect(screen.getByText('ИЗОБРАЖЕНИЯ')).toBeTruthy()
    const rows = [...container.querySelectorAll('[data-kind]')]
    expect(rows.map((r) => r.getAttribute('data-kind'))).toEqual(['removed', 'added', 'added'])
    expect(rows.map((r) => r.textContent)).toEqual(['−Пристав', '+Риелтор', '+b.webp'])
  })

  it('shows the first 12 rows and expands/collapses the rest', () => {
    render(<ImageChanges images={{ removed: side(names('r', 10)), added: side(names('a', 5)) }} />)
    expect(screen.getByText('a2')).toBeTruthy()
    expect(screen.queryByText('a3')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Показать остальное: ещё 3 изображения' }))
    expect(screen.getByText('a5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть' }))
    expect(screen.queryByText('a5')).toBeNull()
  })

  it('shows one row per numeric side, skips zero', () => {
    const { container } = render(<ImageChanges images={{ removed: { count: 5, names: [] }, added: { count: 1, names: [] } }} />)
    expect([...container.querySelectorAll('[data-kind]')].map((r) => r.textContent)).toEqual([
      '−убрано 5 изображений',
      '+добавлено 1 изображение'
    ])
    cleanup()
    const zero = render(<ImageChanges images={{ removed: { count: 0, names: [] }, added: { count: 2, names: [] } }} />)
    expect([...zero.container.querySelectorAll('[data-kind]')].map((r) => r.textContent)).toEqual(['+добавлено 2 изображения'])
  })

  it('renders nothing when both sides are empty', () => {
    const { container } = render(<ImageChanges images={{ removed: side([]), added: { count: 0, names: [] } }} />)
    expect(container.textContent).toBe('')
  })
})

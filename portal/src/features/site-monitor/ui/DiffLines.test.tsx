import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DiffLines } from './DiffLines'
import { LinkChanges } from './LinkChanges'

afterEach(cleanup)

const lines = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`)

describe('DiffLines', () => {
  it('marks removed and added lines', () => {
    render(<DiffLines text={{ removedLines: ['Было 100'], addedLines: ['Стало 120'], removedTotal: 1, addedTotal: 1 }} />)
    expect(screen.getByText('Было 100').closest('[data-kind]')?.getAttribute('data-kind')).toBe('removed')
    expect(screen.getByText('Стало 120').closest('[data-kind]')?.getAttribute('data-kind')).toBe('added')
    expect(screen.getByText('−')).toBeTruthy()
    expect(screen.getByText('+')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows the first 12 lines of each side and expands the rest', () => {
    render(<DiffLines text={{ removedLines: lines('r', 14), addedLines: lines('a', 12), removedTotal: 14, addedTotal: 12 }} />)
    expect(screen.getByText('r 12')).toBeTruthy()
    expect(screen.queryByText('r 13')).toBeNull()
    const more = screen.getByRole('button', { name: 'Показать остальное: ещё 2 строки' })
    fireEvent.click(more)
    expect(screen.getByText('r 14')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Показать остальное/ })).toBeNull()
  })
})

describe('LinkChanges', () => {
  it('shows pairs with old and new href, removed and added links', () => {
    render(
      <LinkChanges
        links={{
          pairs: [{ text: 'Профессия:', old: '/old', new: '/new' }],
          removed: [{ text: 'Дизайнер', href: '/a' }],
          added: [{ text: 'Колледж', href: '/b' }]
        }}
      />
    )
    expect(screen.getByText('«Профессия:»')).toBeTruthy()
    expect(screen.getByText('/old')).toBeTruthy()
    expect(screen.getByText('/new')).toBeTruthy()
    expect(screen.getByText(/Ссылка убрана:/).parentElement?.textContent).toContain('«Дизайнер»')
    expect(screen.getByText(/Ссылка добавлена:/).parentElement?.textContent).toContain('«Колледж»')
  })
})

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cardListItemFixture } from '../model/site-monitor.fixtures'
import { ChangeCardItem } from './ChangeCardItem'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const narrow = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))

const mount = (overrides = {}, expanded = false) =>
  render(
    <ChangeCardItem
      item={cardListItemFixture({ pagesCount: 8, changesCount: 3, shotsCount: 2, ...overrides })}
      expanded={expanded}
      onToggle={() => {}}
      slots={{ details: <div>детали</div> }}
    />
  )

describe('ChangeCardItem: desktop', () => {
  it('shows the address, the section and the service line', () => {
    mount()
    expect(screen.getByText('https://synergy.ru/about/price/')).toBeTruthy()
    expect(screen.getByText('раздел /about/price')).toBeTruthy()
    expect(screen.getByText('описание: модель')).toBeTruthy()
    expect(screen.getByText('8 страниц')).toBeTruthy()
  })
})

describe('ChangeCardItem: narrow screen (oQ8fR)', () => {
  it('shows the tag, the short page count, title, summary and the toggle', () => {
    narrow()
    mount()
    expect(screen.getByText('изменён текст')).toBeTruthy()
    expect(screen.getByText('8 стр.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Стоимость обучения' })).toBeTruthy()
    expect(screen.getByText('Цена выросла')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Что изменилось' })).toBeTruthy()
  })

  it('hides the page count for a single page', () => {
    narrow()
    mount({ pagesCount: 1 })
    expect(screen.queryByText(/стр\./)).toBeNull()
  })

  it('hides the address, the section and the service line in the list', () => {
    narrow()
    mount()
    expect(screen.queryByText('https://synergy.ru/about/price/')).toBeNull()
    expect(screen.queryByText(/раздел/)).toBeNull()
    expect(screen.queryByText('описание: модель')).toBeNull()
    expect(screen.queryByText(/снимк/)).toBeNull()
  })

  it('clamps the title to two lines and toggles', async () => {
    narrow()
    const onToggle = vi.fn()
    render(<ChangeCardItem item={cardListItemFixture()} expanded={false} onToggle={onToggle} slots={{ details: null }} />)
    expect(screen.getByRole('heading').className).toContain('line-clamp-2')
    await userEvent.click(screen.getByRole('button', { name: 'Что изменилось' }))
    expect(onToggle).toHaveBeenCalled()
  })

  it('shows the details when expanded', () => {
    narrow()
    mount({}, true)
    expect(screen.getByText('детали')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Свернуть' }).getAttribute('aria-expanded')).toBe('true')
  })
})

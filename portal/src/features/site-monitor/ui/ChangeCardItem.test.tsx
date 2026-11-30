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

const mount = (overrides = {}) =>
  render(
    <ChangeCardItem
      item={cardListItemFixture({ pagesCount: 8, changesCount: 3, shotsCount: 2, ...overrides })}
      onOpen={() => {}}
    />
  )

describe('ChangeCardItem: desktop', () => {
  it('shows the address and the section, without the description source and the shots count', () => {
    mount()
    expect(screen.getByText('https://synergy.ru/about/price/')).toBeTruthy()
    expect(screen.getByText('раздел /about/price')).toBeTruthy()
    expect(screen.queryByText(/^описание:/)).toBeNull()
    expect(screen.queryByText(/^снимок:|^снимков нет/)).toBeNull()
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

  it('hides the address and the section in the list', () => {
    narrow()
    mount()
    expect(screen.queryByText('https://synergy.ru/about/price/')).toBeNull()
    expect(screen.queryByText(/раздел/)).toBeNull()
    expect(screen.queryByText(/^описание:/)).toBeNull()
    expect(screen.queryByText(/снимк/)).toBeNull()
  })

  it('clamps the title to two lines and opens the card', async () => {
    narrow()
    const onOpen = vi.fn()
    render(<ChangeCardItem item={cardListItemFixture()} onOpen={onOpen} />)
    expect(screen.getByRole('heading').className).toContain('line-clamp-2')
    await userEvent.click(screen.getByRole('button', { name: 'Что изменилось' }))
    expect(onOpen).toHaveBeenCalled()
  })
})

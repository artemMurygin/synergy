import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../model/site-monitor.api'
import { cardListItemFixture, changeCardFixture } from '../model/site-monitor.fixtures'
import { MobileCard } from './MobileCard'

vi.mock('../model/site-monitor.api')

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

function mount(props: Partial<Parameters<typeof MobileCard>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onBack = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <MobileCard
        date="2026-11-26"
        cardId="card-1"
        item={cardListItemFixture({ title: 'Корпоративная логистика', url: 'https://synergy.ru/abiturientam/logistika', pagesCount: 8 })}
        position={1}
        total={246}
        onBack={onBack}
        details={<div data-testid="details">детали</div>}
        {...props}
      />
    </QueryClientProvider>
  )
  return { onBack }
}

describe('MobileCard (Qimj8)', () => {
  it('shows the back bar with the position among loaded cards and the total', () => {
    mount()
    expect(screen.getByText('Изменённые · 1 из 246')).toBeTruthy()
  })

  it('shows only "Изменённые" when the card is not among the loaded ones', () => {
    mount({ position: null, item: undefined })
    vi.mocked(api.getCard).mockResolvedValue(changeCardFixture())
    expect(screen.getByText('Изменённые')).toBeTruthy()
  })

  it('calls onBack from the bar', async () => {
    const { onBack } = mount()
    await userEvent.click(screen.getByRole('button', { name: 'Назад' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('shows tag, pages count, title, address link by path, and the description with its source', () => {
    mount()
    expect(screen.getByText('изменён текст')).toBeTruthy()
    expect(screen.getByText('8 страниц')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Корпоративная логистика' })).toBeTruthy()
    const link = screen.getByRole('link', { name: '/abiturientam/logistika' })
    expect(link.getAttribute('href')).toBe('https://synergy.ru/abiturientam/logistika')
    expect(link.className).toContain('break-all')
    expect(screen.getByText('Цена выросла')).toBeTruthy()
    expect(screen.getByText('описание: модель')).toBeTruthy()
    expect(screen.getByTestId('details')).toBeTruthy()
  })

  it('takes the title and description from the card data when the list item is not loaded', async () => {
    vi.mocked(api.getCard).mockResolvedValue(changeCardFixture({ title: 'Из данных карточки', summary: 'Описание из карточки' }))
    mount({ item: undefined, position: null })
    expect(await screen.findByRole('heading', { name: 'Из данных карточки' })).toBeTruthy()
    expect(screen.getByText('Описание из карточки')).toBeTruthy()
    expect(api.getCard).toHaveBeenCalledWith('2026-11-26', 'card-1')
  })

  it('does not request the card by itself when the list item is known', () => {
    mount()
    expect(api.getCard).not.toHaveBeenCalled()
  })

  it('has no fixed widths that could cause horizontal scroll', () => {
    mount()
    const root = screen.getByTestId('mobile-card')
    expect(root.className).toContain('min-w-0')
    expect(root.className).not.toMatch(/\bw-\[\d/)
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import * as api from '../model/site-monitor.api'
import { cardListItemFixture, cardsPageFixture, changeCardFixture, reportOverviewFixture } from '../model/site-monitor.fixtures'
import { ChangeCardItem } from './ChangeCardItem'
import { ChangedTab, type ChangedTabStateProps } from './ChangedTab'

vi.mock('../model/site-monitor.api')

const overview = reportOverviewFixture()
const items = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => cardListItemFixture({ id: `c${String(from + i)}`, title: `Карточка ${String(from + i)}` }))

const slots = {
  details: (cardId: string) => <div data-testid="details">детали {cardId}</div>,
  state: ({ kind, onReset, onRetry, filters }: ChangedTabStateProps) => (
    <div data-testid="state" data-kind={kind} data-filters={(filters ?? []).join('|')}>
      {onRetry && <button onClick={onRetry}>retry-from-state</button>}
      <button onClick={onReset}>reset-from-state</button>
    </div>
  )
}

function Loc() {
  const l = useLocation()
  return <output data-testid="loc">{l.pathname + l.search}</output>
}

function mount(entry = '/site-monitor/2026-11-26', reportOffline = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        {children}
        <Loc />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const view = render(<ChangedTab date="2026-11-26" overview={overview} slots={slots} reportOffline={reportOffline} />, { wrapper })
  return { ...view, client }
}

beforeEach(() => vi.resetAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const narrow = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))

const loc = () => screen.getByTestId('loc').textContent ?? ''

describe('ChangedTab: list', () => {
  it('renders the first portion with counters', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 3), total: 3, totalAll: 5 }))
    mount()
    expect(await screen.findByText('Карточка 1')).toBeTruthy()
    expect(screen.getByText('Показано 3 из 5 карточек')).toBeTruthy()
    expect(api.getCards).toHaveBeenCalledWith('2026-11-26', expect.objectContaining({ page: 1, pageSize: 50 }))
    expect(screen.queryByRole('button', { name: /Показать ещё/ })).toBeNull()
  })

  it('loads the next portion by "Показать ещё N карточек"', async () => {
    vi.mocked(api.getCards)
      .mockResolvedValueOnce(cardsPageFixture({ items: items(1, 50), total: 120, totalAll: 120, page: 1 }))
      .mockResolvedValueOnce(cardsPageFixture({ items: items(51, 50), total: 120, totalAll: 120, page: 2 }))
    mount()
    await screen.findByText('Карточка 1')
    const more = screen.getByRole('button', { name: 'Показать ещё 50 карточек' })
    await userEvent.click(more)
    expect(await screen.findByText('Карточка 51')).toBeTruthy()
    expect(api.getCards).toHaveBeenLastCalledWith('2026-11-26', expect.objectContaining({ page: 2 }))
    expect(screen.getByRole('button', { name: 'Показать ещё 20 карточек' })).toBeTruthy()
  })

  it('a filter change starts again from the first portion', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 50), total: 120, totalAll: 120 }))
    mount()
    await screen.findByText('Карточка 1')
    await userEvent.click(screen.getByRole('button', { name: /техническое/ }))
    await waitFor(() => expect(api.getCards).toHaveBeenCalledTimes(2))
    expect(api.getCards).toHaveBeenLastCalledWith(
      '2026-11-26',
      expect.objectContaining({ page: 1, tags: ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок'] })
    )
    expect(loc()).toContain('tags=')
  })
})

describe('ChangedTab: open card', () => {
  it('opening a card writes it to the address and shows the details in a popup', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    mount()
    await screen.findByText('Карточка 2')
    await userEvent.click(screen.getAllByRole('button', { name: /Что изменилось/ })[1]!)
    expect(loc()).toContain('card=c2')
    const dialog = screen.getByRole('dialog', { name: 'Карточка 2' })
    expect(within(dialog).getByTestId('details').textContent).toBe('детали c2')
    expect(screen.getByRole('heading', { name: 'Карточка 1' })).toBeTruthy()
  })

  it('opens the card named in the address; the close button and Esc remove it from the address', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    mount('/site-monitor/2026-11-26?card=c1')
    expect(await screen.findByTestId('details')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(loc()).not.toContain('card=')
    await userEvent.click(screen.getAllByRole('button', { name: /Что изменилось/ })[0]!)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(loc()).not.toContain('card=')
  })

  it('a direct link to a card outside the loaded list opens the popup with the card data', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    vi.mocked(api.getCard).mockResolvedValue(changeCardFixture({ id: 'c99', title: 'Дальняя карточка' }))
    mount('/site-monitor/2026-11-26?card=c99')
    expect(await screen.findByRole('dialog', { name: 'Дальняя карточка' })).toBeTruthy()
    expect(screen.getByTestId('details').textContent).toBe('детали c99')
  })
})

describe('ChangedTab: empty states', () => {
  it('no cards and no filters -> empty', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: [], total: 0, totalAll: 0 }))
    mount()
    expect((await screen.findByTestId('state')).getAttribute('data-kind')).toBe('empty')
  })

  it('no cards with filters -> filtered, reset clears the address', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: [], total: 0, totalAll: 9 }))
    mount('/site-monitor/2026-11-26?substantive=1&section=/about')
    const state = await screen.findByTestId('state')
    expect(state.getAttribute('data-kind')).toBe('filtered')
    await userEvent.click(within(state).getByRole('button'))
    expect(loc()).toBe('/site-monitor/2026-11-26')
  })
})

describe('ChangeCardItem', () => {
  const base = { onOpen: () => undefined }

  it('shows title, tag, pages count, first url, section, summary and flags', () => {
    render(
      <ChangeCardItem
        {...base}
        item={cardListItemFixture({ title: 'Цены', pagesCount: 8, url: 'https://synergy.ru/a/', section: '/a', summary: 'Цена выросла', changesCount: 2, shotsCount: 1 })}
      />
    )
    expect(screen.getByText('Цены')).toBeTruthy()
    expect(screen.getByText('изменён текст')).toBeTruthy()
    expect(screen.getByText('8 страниц')).toBeTruthy()
    expect(screen.getByText('https://synergy.ru/a/')).toBeTruthy()
    expect(screen.getByText('раздел /a')).toBeTruthy()
    expect(screen.getByText('Цена выросла')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Что изменилось · 2 изменения' }).getAttribute('aria-haspopup')).toBe('dialog')
    expect(screen.queryByText(/^описание:/)).toBeNull()
    expect(screen.queryByText(/^снимок:|^снимков нет/)).toBeNull()
  })

  it('summarySource none shows the placeholder', () => {
    render(<ChangeCardItem {...base} item={cardListItemFixture({ summary: '', summarySource: 'none', shotsCount: 0 })} />)
    expect(screen.getByText('Описание не сформировано')).toBeTruthy()
  })

  it('the button calls onOpen', async () => {
    const onOpen = vi.fn()
    render(<ChangeCardItem onOpen={onOpen} item={cardListItemFixture()} />)
    await userEvent.click(screen.getByRole('button', { name: /Что изменилось/ }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})

describe('ChangedTab: error and filters', () => {
  it('shows the error state with retry instead of the empty one when cards fail to load', async () => {
    vi.mocked(api.getCards).mockRejectedValue(new ApiError('not_found', 'нет', 404, 'SITE_MONITOR_RUN_NOT_FOUND'))
    mount()
    const state = await screen.findByTestId('state')
    expect(state.getAttribute('data-kind')).toBe('error')
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 1), total: 1, totalAll: 1 }))
    await userEvent.click(screen.getByText('retry-from-state'))
    expect(await screen.findByText('Карточка 1')).toBeTruthy()
  })

  it('lists active filters in the filtered state', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: [], total: 0, totalAll: 5 }))
    mount('/site-monitor/2026-11-26?tags=a&section=/school&q=стоимость')
    const state = await screen.findByTestId('state')
    expect(state.getAttribute('data-kind')).toBe('filtered')
    expect((state.getAttribute('data-filters') ?? '').split('|')).toEqual(['Метка: a', 'Раздел: /school', 'Поиск: «стоимость»'])
  })
})

describe('ChangedTab: connection lost with cards on screen', () => {
  const lost = () => new ApiError('not_found', 'нет связи', 404, null)

  it('a failed next portion shows the banner above the cards; retry loads that portion', async () => {
    vi.mocked(api.getCards).mockResolvedValueOnce(cardsPageFixture({ items: items(1, 50), total: 120, totalAll: 120, page: 1 }))
    mount()
    await screen.findByText('Карточка 1')
    vi.mocked(api.getCards).mockRejectedValueOnce(lost())
    await userEvent.click(screen.getByRole('button', { name: 'Показать ещё 50 карточек' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Карточка 1')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Показать ещё/ })).toBeTruthy()
    expect(screen.queryByTestId('state')).toBeNull()
    vi.mocked(api.getCards).mockResolvedValueOnce(cardsPageFixture({ items: items(51, 50), total: 120, totalAll: 120, page: 2 }))
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('Карточка 51')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(api.getCards).toHaveBeenLastCalledWith('2026-11-26', expect.objectContaining({ page: 2 }))
  })

  it('a failed background refresh shows the banner; retry refetches', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    const { client } = mount()
    await screen.findByText('Карточка 1')
    vi.mocked(api.getCards).mockRejectedValueOnce(lost())
    await act(async () => {
      await client.invalidateQueries()
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Карточка 2')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByText('Карточка 1')).toBeTruthy()
  })

  it('reportOffline hides the tab banner', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    const { client } = mount('/site-monitor/2026-11-26', true)
    await screen.findByText('Карточка 1')
    vi.mocked(api.getCards).mockRejectedValueOnce(lost())
    await act(async () => {
      await client.invalidateQueries()
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByText('Карточка 2')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('ChangedTab: narrow screen', () => {
  it('shows the mobile row instead of the filter bar and applies the sheet to the address', async () => {
    narrow()
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 5 }))
    mount()
    expect(await screen.findByText('Карточка 1')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Метки' })).toBeNull()
    expect(screen.getByText('Показано 2 из 5 карточек')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Фильтры' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Только содержательные' }))
    expect(loc()).not.toContain('substantive')
    await userEvent.click(screen.getByRole('button', { name: /^Показать/ }))
    await waitFor(() => expect(loc()).toContain('substantive=1'))
    expect(screen.getByRole('button', { name: 'Фильтры · 1' })).toBeTruthy()
  })
})

describe('ChangedTab: full-screen card on a narrow screen', () => {
  beforeEach(() => {
    vi.stubGlobal('scrollTo', vi.fn())
  })

  it('shows the card instead of the list and filters, with the position in the bar', async () => {
    narrow()
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 3), total: 246, totalAll: 246 }))
    mount('/site-monitor/2026-11-26?card=c2&tags=a')
    expect(await screen.findByText('Изменённые · 2 из 246')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Карточка 2' })).toBeTruthy()
    expect(screen.getByTestId('details').textContent).toBe('детали c2')
    expect(screen.queryByText('Карточка 1')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Фильтры/ })).toBeNull()
    expect(loc()).toContain('tags=a')
  })

  it('the bar says just "Изменённые" when the card is not among the loaded ones', async () => {
    narrow()
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 3), total: 246, totalAll: 246 }))
    mount('/site-monitor/2026-11-26?card=zzz')
    expect(await screen.findByText('Изменённые')).toBeTruthy()
    expect(screen.getByTestId('details').textContent).toBe('детали zzz')
  })

  it('opening a card from the list adds a history entry and Back returns to the list', async () => {
    narrow()
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    mount()
    await screen.findByText('Карточка 1')
    await userEvent.click(screen.getAllByRole('button', { name: 'Что изменилось' })[1]!)
    expect(loc()).toContain('card=c2')
    expect(await screen.findByText('Изменённые · 2 из 2')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Назад' }))
    await waitFor(() => expect(loc()).not.toContain('card='))
    expect(await screen.findByText('Карточка 1')).toBeTruthy()
  })

  it('Back on a direct link drops only card by replace', async () => {
    narrow()
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    mount('/site-monitor/2026-11-26?card=c1&substantive=1')
    await userEvent.click(await screen.findByRole('button', { name: 'Назад' }))
    await waitFor(() => expect(loc()).not.toContain('card='))
    expect(loc()).toContain('substantive=1')
    expect(await screen.findByText('Карточка 2')).toBeTruthy()
  })

  it('restores the scroll position of the list after Back', async () => {
    narrow()
    const scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
    vi.stubGlobal('scrollY', 640)
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    mount()
    await screen.findByText('Карточка 1')
    await userEvent.click(screen.getAllByRole('button', { name: 'Что изменилось' })[0]!)
    await screen.findByRole('button', { name: 'Назад' })
    await userEvent.click(screen.getByRole('button', { name: 'Назад' }))
    await screen.findByText('Карточка 1')
    expect(scrollTo).toHaveBeenLastCalledWith(0, 640)
  })

  it('on a wide screen the card opens in a popup over the list', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: items(1, 2), total: 2, totalAll: 2 }))
    mount('/site-monitor/2026-11-26?card=c1')
    expect(await screen.findByText('Карточка 2')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull()
  })
})

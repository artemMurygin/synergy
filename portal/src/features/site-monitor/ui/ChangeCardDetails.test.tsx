import { QueryClient } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import cardJson from '@/test/contract/site-monitor-card-responses.json'
import { ApiError } from '@/lib/errors'
import { queryWrapper } from '@/test/helpers'
import * as api from '../model/site-monitor.api'
import { changeCardFixture } from '../model/site-monitor.fixtures'
import { changeCardSchema, type ChangeCard } from '../model/site-monitor.schema'
import { ChangeCardDetails } from './ChangeCardDetails'

vi.mock('../model/site-monitor.api')

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function renderDetails(card: ChangeCard | Error) {
  vi.mocked(api.getCard).mockImplementation(() => (card instanceof Error ? Promise.reject(card) : Promise.resolve(card)))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
  const view = render(<ChangeCardDetails date="2026-11-26" cardId="card-1" />, { wrapper: queryWrapper(client) })
  return { ...view, client }
}

describe('ChangeCardDetails', () => {
  it('loads the card on mount and shows pages as links in a new tab', async () => {
    renderDetails(changeCardFixture())
    const link = await screen.findByRole('link', { name: /Стоимость/ })
    expect(link.getAttribute('href')).toBe('https://synergy.ru/about/price/')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(api.getCard).toHaveBeenCalledWith('2026-11-26', 'card-1')
  })

  it('shows the address when the page title is only spaces', async () => {
    const base = changeCardFixture()
    renderDetails({ ...base, pages: [{ ...base.pages[0], title: '   ', url: 'https://synergy.ru/about/price/' }] })
    const link = await screen.findByRole('link', { name: 'https://synergy.ru/about/price/' })
    expect(link.parentElement?.textContent).toBe('https://synergy.ru/about/price/')
  })

  it('shows the meta table with field, old and new values', async () => {
    renderDetails(changeCardFixture({ meta: [{ field: 'Заголовок', old: 'Цены', new: 'Стоимость' }] }))
    await screen.findByText('Заголовок')
    expect(screen.getAllByText('Цены').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Стоимость').length).toBeGreaterThan(0)
  })

  it('shows a block with title, kind, diff lines, links, image count and shots', async () => {
    const base = changeCardFixture()
    const block = {
      ...base.blocks[0]!,
      links: { pairs: [{ text: 'Профессия:', old: '/old', new: '/new' }], removed: [], added: [] },
      images: { added: [{ src: '/a.png', alt: 'Риелтор' }, { src: '/b/%D0%AF.webp?x=1', alt: '' }], removed: [{ src: '/c.png', alt: 'Пристав' }] }
    }
    renderDetails(changeCardFixture({ blocks: [block] }))
    await screen.findByText('Блок цен')
    expect(screen.getByText('изменён')).toBeTruthy()
    expect(screen.getByText('Было 100 000')).toBeTruthy()
    expect(screen.getByText('Стало 120 000')).toBeTruthy()
    expect(screen.getByText('/new')).toBeTruthy()
    expect(screen.getByText('ИЗОБРАЖЕНИЯ')).toBeTruthy()
    expect(screen.getByText('Пристав').closest('[data-kind]')?.getAttribute('data-kind')).toBe('removed')
    expect(screen.getByText('Риелтор').closest('[data-kind]')?.getAttribute('data-kind')).toBe('added')
    expect(screen.getByText('Я.webp')).toBeTruthy()
    expect(screen.getAllByRole('img').length).toBe(1)
  })

  it('expands a card from the contract fixture with image lists', async () => {
    renderDetails(changeCardSchema.parse((cardJson as unknown[])[0]))
    await screen.findByText('ИЗОБРАЖЕНИЯ')
    expect(screen.getByText('Судебный пристав')).toBeTruthy()
    expect(screen.queryByText('Не удалось загрузить карточку')).toBeNull()
  })

  it('shows «N изображений» for added and removed blocks', async () => {
    const base = changeCardFixture()
    renderDetails(changeCardFixture({ blocks: [{ ...base.blocks[0]!, kind: 'added', images: 2 }] }))
    await screen.findByText(/2 изображения/)
    expect(screen.queryByText('ИЗОБРАЖЕНИЯ')).toBeNull()
  })

  it('shows changes outside of blocks', async () => {
    renderDetails(changeCardFixture({ outside: { note: 'вне блоков' } }))
    await screen.findByText('ИЗМЕНЕНИЯ ВНЕ БЛОКОВ')
    expect(screen.getByText(/вне блоков/, { selector: 'dd, span, p' })).toBeTruthy()
  })

  it('wraps long outside keys and values by words, not by letters', async () => {
    renderDetails(changeCardFixture({ outside: { ['k'.repeat(80)]: 'слово '.repeat(30) } }))
    await screen.findByText('ИЗМЕНЕНИЯ ВНЕ БЛОКОВ')
    const dd = screen.getByText(/слово/).closest('dd')!
    const dt = dd.previousElementSibling as HTMLElement
    expect(dd.className).toContain('[overflow-wrap:anywhere]')
    expect(dd.className).not.toContain('break-all')
    expect(dt.className).toContain('[overflow-wrap:anywhere]')
    expect(dt.className).not.toContain('shrink-0')
  })

  it('shows "Карточка не найдена" on 404', async () => {
    renderDetails(new ApiError('not_found', 'x', 404, 'SITE_MONITOR_CARD_NOT_FOUND'))
    await waitFor(() => expect(screen.getByText('Карточка не найдена')).toBeTruthy())
  })

  it('keeps the shown card when a background refresh fails', async () => {
    const { client } = renderDetails(changeCardFixture())
    await screen.findByRole('link', { name: /Стоимость/ })
    vi.mocked(api.getCard).mockRejectedValue(new ApiError('conflict', 'сбой', 409, null))
    await act(async () => {
      await client.invalidateQueries()
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(api.getCard).toHaveBeenCalledTimes(4) // first load + refetch + 2 retries (shouldRetrySiteMonitor)
    expect(screen.getByRole('link', { name: /Стоимость/ })).toBeTruthy()
    expect(screen.queryByText('Не удалось загрузить карточку')).toBeNull()
  })

  it('shows "Карточка не найдена" when a background refresh returns 404 though data is cached', async () => {
    const { client } = renderDetails(changeCardFixture())
    await screen.findByRole('link', { name: /Стоимость/ })
    vi.mocked(api.getCard).mockRejectedValue(new ApiError('not_found', 'x', 404, 'SITE_MONITOR_CARD_NOT_FOUND'))
    await act(async () => {
      await client.invalidateQueries()
    })
    await waitFor(() => expect(screen.getByText('Карточка не найдена')).toBeTruthy())
  })

  it('shows "Не удалось загрузить карточку" when there is no data', async () => {
    renderDetails(new ApiError('forbidden', 'нет', 403, null))
    await waitFor(() => expect(screen.getByText('Не удалось загрузить карточку')).toBeTruthy())
  })
})

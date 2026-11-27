import { QueryClient } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import { queryWrapper } from '@/test/helpers'
import * as api from '../model/site-monitor.api'
import { changeCardFixture } from '../model/site-monitor.fixtures'
import type { ChangeCard } from '../model/site-monitor.schema'
import { ChangeCardDetails } from './ChangeCardDetails'

vi.mock('../model/site-monitor.api')

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function renderDetails(card: ChangeCard | Error) {
  vi.mocked(api.getCard).mockImplementation(() => (card instanceof Error ? Promise.reject(card) : Promise.resolve(card)))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<ChangeCardDetails date="2026-11-26" cardId="card-1" />, { wrapper: queryWrapper(client) })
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
      images: { added: 2, removed: 1 }
    }
    renderDetails(changeCardFixture({ blocks: [block] }))
    await screen.findByText('Блок цен')
    expect(screen.getByText('изменён')).toBeTruthy()
    expect(screen.getByText('Было 100 000')).toBeTruthy()
    expect(screen.getByText('Стало 120 000')).toBeTruthy()
    expect(screen.getByText('/new')).toBeTruthy()
    expect(screen.getByText(/3 изображения/)).toBeTruthy()
    expect(screen.getAllByRole('img').length).toBe(1)
  })

  it('shows changes outside of blocks', async () => {
    renderDetails(changeCardFixture({ outside: { note: 'вне блоков' } }))
    await screen.findByText('ИЗМЕНЕНИЯ ВНЕ БЛОКОВ')
    expect(screen.getByText(/вне блоков/, { selector: 'dd, span, p' })).toBeTruthy()
  })

  it('shows "Карточка не найдена" on 404', async () => {
    renderDetails(new ApiError('not_found', 'x', 404, 'SITE_MONITOR_CARD_NOT_FOUND'))
    await waitFor(() => expect(screen.getByText('Карточка не найдена')).toBeTruthy())
  })
})

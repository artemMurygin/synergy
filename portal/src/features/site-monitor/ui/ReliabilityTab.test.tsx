import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import * as api from '../model/site-monitor.api'
import { reliabilityFixture } from '../model/site-monitor.fixtures'
import { ReliabilityTab } from './ReliabilityTab'

vi.mock('../model/site-monitor.api')

function mount(reportOffline = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  )
  const view = render(<ReliabilityTab date="2026-11-26" reportOffline={reportOffline} />, { wrapper })
  return { ...view, client }
}

const full = reliabilityFixture({
  notDownloaded: [
    { url: 'https://synergy.ru/express_professions', title: 'Экспресс-курсы', result: 'http_error', httpStatus: 500 },
    { url: 'https://synergy.ru/x', title: 'Недоступная', result: 'unreachable', httpStatus: null }
  ],
  doubtful: [
    {
      url: 'https://synergy.ru/second',
      title: 'Второе высшее',
      reasons: [
        { code: 'shrunk', text: 'текст сократился в 21 раз' },
        { code: 'no_title', text: 'нет заголовка' }
      ]
    }
  ],
  sharedFiltered: { appeared: 99, disappeared: 108, pagesTotal: 12 },
  ignoredByRules: 28060,
  descriptions: { model: 308, template: 1, none: 0 }
})

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

describe('ReliabilityTab', () => {
  it('shows the summary', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(full)
    mount()
    const summary = await screen.findByRole('group', { name: 'Сводка' })
    const text = (summary.textContent ?? '').replace(/\u00a0/g, ' ')
    expect(text).toContain('не скачалась')
    expect(within(summary).getByTestId('stat-notDownloaded').textContent).toContain('2')
    expect(within(summary).getByTestId('stat-doubtful').textContent).toContain('1')
    expect(within(summary).getByTestId('stat-shared').textContent).toContain('207')
    expect(within(summary).getByTestId('stat-ignored').textContent).toContain('28')
    expect(within(summary).getByTestId('stat-model').textContent).toContain('99,7%')
    expect(text).toContain('308 из 309, 1 по шаблону')
  })

  it('lists not downloaded pages with HTTP code or "сервер недоступен"', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(full)
    mount()
    const section = (await screen.findByRole('region', { name: 'Страницы, которые не удалось скачать' }))
    expect(within(section).getByText('Экспресс-курсы')).toBeTruthy()
    expect(within(section).getByText('/express_professions')).toBeTruthy()
    expect(within(section).getByText('код HTTP 500')).toBeTruthy()
    expect(within(section).getByText('сервер недоступен')).toBeTruthy()
    expect(within(section).getByRole('link', { name: /Экспресс-курсы/ }).getAttribute('href')).toBe('https://synergy.ru/express_professions')
  })

  it('lists doubtful pages with all reasons', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(full)
    mount()
    const section = await screen.findByRole('region', { name: 'Страницы под сомнением' })
    expect(within(section).getByText('Второе высшее')).toBeTruthy()
    expect(within(section).getByText('текст сократился в 21 раз')).toBeTruthy()
    expect(within(section).getByText('нет заголовка')).toBeTruthy()
  })

  it('shows the shared-elements and descriptions blocks', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(full)
    mount()
    const shared = await screen.findByRole('region', { name: 'Общие элементы страниц' })
    expect(shared.textContent).toContain('207 — появилось 99, исчезло 108')
    expect((shared.textContent ?? '').replace(/\u00a0/g, ' ')).toContain('28 060')
    const desc = screen.getByRole('region', { name: 'Откуда взяты описания' })
    expect(desc.textContent).toContain('модель · 308')
    expect(desc.textContent).toContain('шаблон · 1')
    expect(desc.textContent).toContain('не сформировано · 0')
    expect(desc.textContent).toContain('Доля шаблонных: 0,3%')
  })

  it('says "Таких страниц нет" for empty lists', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(reliabilityFixture({ notDownloaded: [], doubtful: [] }))
    mount()
    await screen.findByRole('group', { name: 'Сводка' })
    expect(screen.getAllByText('Таких страниц нет')).toHaveLength(2)
  })

  it('handles zero descriptions without dividing by zero', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(reliabilityFixture())
    mount()
    const summary = await screen.findByRole('group', { name: 'Сводка' })
    expect(within(summary).getByTestId('stat-model').textContent).toContain('—')
  })

  it('shows the error state with retry', async () => {
    vi.mocked(api.getReliability).mockRejectedValueOnce(new ApiError('forbidden', 'x', 403, null)).mockResolvedValue(full)
    mount()
    expect(await screen.findByText('Не удалось загрузить отчёт')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByRole('group', { name: 'Сводка' })).toBeTruthy()
  })
})

describe('ReliabilityTab: connection lost and untitled pages', () => {
  it('error with data shows the banner above the content; retry refetches', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(full)
    const { client } = mount()
    await screen.findByRole('group', { name: 'Сводка' })
    vi.mocked(api.getReliability).mockRejectedValueOnce(new ApiError('not_found', 'нет связи', 404, null))
    await act(async () => {
      await client.invalidateQueries()
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Сводка' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('reportOffline hides the tab banner', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(full)
    const { client } = mount(true)
    await screen.findByRole('group', { name: 'Сводка' })
    vi.mocked(api.getReliability).mockRejectedValueOnce(new ApiError('not_found', 'нет связи', 404, null))
    await act(async () => {
      await client.invalidateQueries()
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByRole('group', { name: 'Сводка' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a page without a title shows the path once', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(
      reliabilityFixture({ notDownloaded: [{ url: 'https://synergy.ru/zz/q', title: null, result: 'unreachable', httpStatus: null }] })
    )
    mount()
    await screen.findByRole('group', { name: 'Сводка' })
    expect(screen.getAllByText('/zz/q')).toHaveLength(1)
  })

  it('treats an empty title as missing', async () => {
    vi.mocked(api.getReliability).mockResolvedValue(
      reliabilityFixture({ notDownloaded: [{ url: 'https://synergy.ru/zz/q', title: '', result: 'unreachable', httpStatus: null }] })
    )
    mount()
    await screen.findByRole('group', { name: 'Сводка' })
    expect(screen.getAllByText('/zz/q')).toHaveLength(1)
  })
})

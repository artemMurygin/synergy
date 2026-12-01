import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import * as api from '../model/site-monitor.api'
import { removedPagesFixture } from '../model/site-monitor.fixtures'
import { RemovedTab } from './RemovedTab'

vi.mock('../model/site-monitor.api')

function Loc() {
  const l = useLocation()
  return <output data-testid="loc">{l.pathname + l.search}</output>
}

function mount(entry = '/site-monitor/2026-11-26?tab=removed', reportOffline = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        {children}
        <Loc />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const view = render(<RemovedTab date="2026-11-26" reportOffline={reportOffline} />, { wrapper })
  return { ...view, client }
}

const data = removedPagesFixture({
  items: [
    { url: 'https://synergy.ru/a/1', title: 'Первая', section: '/a', reason: 'http_404' },
    { url: 'https://synergy.ru/a/2', title: 'Вторая', section: '/a', reason: 'removed_from_sitemap' },
    { url: 'https://synergy.ru/b/1', title: 'Третья', section: '/b', reason: 'removed_from_sitemap' }
  ],
  sections: [
    { section: '/a', count: 2 },
    { section: '/b', count: 1 }
  ],
  reasons: [
    { reason: 'removed_from_sitemap', count: 2 },
    { reason: 'http_404', count: 1 }
  ]
})

beforeEach(() => vi.resetAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const narrow = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))

describe('RemovedTab', () => {
  it('groups pages by section and shows the reason as text', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(data)
    mount()
    expect(await screen.findByText('/a')).toBeTruthy()
    expect(screen.getByText('/b')).toBeTruthy()
    expect(screen.getByText('отвечает 404')).toBeTruthy()
    expect(screen.getAllByText('убрана из sitemap')).toHaveLength(2)
    expect(screen.getByRole('link', { name: /Первая/ }).getAttribute('target')).toBe('_blank')
  })

  it('renders the reason filter with counts: "все" and the reasons of the day', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(data)
    mount()
    await screen.findByText('/a')
    const group = screen.getByRole('radiogroup', { name: 'Причина' })
    expect(group.textContent).toContain('все 3')
    expect(group.textContent).toContain('убрана из sitemap 2')
    expect(group.textContent).toContain('отвечает 404 1')
    expect((screen.getByRole('radio', { name: /все/ }) as HTMLInputElement).checked).toBe(true)
  })

  it('writes the picked reason to the address and requests with it', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(data)
    mount()
    await screen.findByText('/a')
    await userEvent.click(screen.getByRole('radio', { name: /отвечает 404/ }))
    expect(screen.getByTestId('loc').textContent).toContain('reason=http_404')
    expect(api.getPagesRemoved).toHaveBeenLastCalledWith('2026-11-26', { section: null, q: '', reason: 'http_404' })
    await userEvent.click(screen.getByRole('radio', { name: /все/ }))
    expect(screen.getByTestId('loc').textContent).not.toContain('reason=')
  })

  it('folds long groups', async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      url: `https://synergy.ru/a/${String(i)}`,
      title: `Стр ${String(i)}`,
      section: '/a',
      reason: 'http_410'
    }))
    vi.mocked(api.getPagesRemoved).mockResolvedValue(removedPagesFixture({ items, sections: [{ section: '/a', count: 5 }] }))
    mount()
    await screen.findByText('Стр 0')
    await userEvent.click(screen.getByRole('button', { name: 'Показать ещё 2 страницы' }))
    expect(screen.getByText('Стр 4')).toBeTruthy()
  })

  it('shows empty and filtered states', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(removedPagesFixture({ items: [], sections: [], reasons: [] }))
    const first = mount()
    expect(await screen.findByText('Удалённых страниц нет')).toBeTruthy()
    first.unmount()
    mount('/site-monitor/2026-11-26?tab=removed&reason=http_404')
    expect(await screen.findByText('Под выбранные фильтры ничего не попало')).toBeTruthy()
  })
})

describe('RemovedTab: connection lost', () => {
  it('error with data shows the banner above the content; retry refetches', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(data)
    const { client } = mount()
    await screen.findByText('Первая')
    vi.mocked(api.getPagesRemoved).mockRejectedValueOnce(new ApiError('not_found', 'нет связи', 404, null))
    await act(async () => {
      await client.invalidateQueries()
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Первая')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('reportOffline hides the tab banner', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(data)
    const { client } = mount('/site-monitor/2026-11-26?tab=removed', true)
    await screen.findByText('Первая')
    vi.mocked(api.getPagesRemoved).mockRejectedValueOnce(new ApiError('not_found', 'нет связи', 404, null))
    await act(async () => {
      await client.invalidateQueries()
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByText('Первая')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('page without a title shows the path once', async () => {
    vi.mocked(api.getPagesRemoved).mockResolvedValue(
      removedPagesFixture({ items: [{ url: 'https://synergy.ru/a/9', title: null, section: '/a', reason: 'http_404' }], sections: [{ section: '/a', count: 1 }], reasons: [{ reason: 'http_404', count: 1 }] })
    )
    mount()
    const link = await screen.findByRole('link')
    expect(link.textContent).toBe('/a/9')
    expect(screen.getAllByText('/a/9')).toHaveLength(1)
  })
})

describe('RemovedTab: narrow screen', () => {
  it('has the reason in the sheet and applies it with «Показать»', async () => {
    narrow()
    vi.mocked(api.getPagesRemoved).mockResolvedValue(data)
    mount()
    expect(await screen.findByText('Первая')).toBeTruthy()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Фильтры' }))
    await userEvent.click(screen.getByRole('radio', { name: /404|не найден/i }))
    expect(screen.getByTestId('loc').textContent).not.toContain('reason=')
    await userEvent.click(screen.getByRole('button', { name: 'Показать' }))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toContain('reason=http_404'))
  })
})

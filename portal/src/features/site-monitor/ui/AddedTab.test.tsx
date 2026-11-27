import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import * as api from '../model/site-monitor.api'
import { addedPagesFixture } from '../model/site-monitor.fixtures'
import { AddedTab } from './AddedTab'

vi.mock('../model/site-monitor.api')

const page = (section: string, n: number) => ({
  url: `https://synergy.ru${section}/p${String(n)}`,
  title: `Страница ${section} ${String(n)}`,
  section,
  lastmod: null,
  preview: null
})

function Loc() {
  const l = useLocation()
  return <output data-testid="loc">{l.pathname + l.search}</output>
}

function mount(entry = '/site-monitor/2026-11-26?tab=added') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        {children}
        <Loc />
      </MemoryRouter>
    </QueryClientProvider>
  )
  return render(<AddedTab date="2026-11-26" />, { wrapper })
}

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

describe('AddedTab', () => {
  it('groups pages by section with counts and links to synergy.ru in a new tab', async () => {
    vi.mocked(api.getPagesAdded).mockResolvedValue(
      addedPagesFixture({
        items: [page('/a', 1), page('/a', 2), page('/b', 1)],
        sections: [
          { section: '/a', count: 2 },
          { section: '/b', count: 1 }
        ]
      })
    )
    mount()
    expect(await screen.findByText('/a')).toBeTruthy()
    expect(screen.getByText('/b')).toBeTruthy()
    const link = screen.getByRole('link', { name: /Страница \/a 1/ })
    expect(link.getAttribute('href')).toBe('https://synergy.ru/a/p1')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(screen.getByText('/a/p1')).toBeTruthy()
    expect(screen.getByTestId('group-count-/a').textContent).toBe('2')
  })

  it('folds a long group and expands it by "Показать ещё N страниц"', async () => {
    const items = Array.from({ length: 5 }, (_, i) => page('/a', i + 1))
    vi.mocked(api.getPagesAdded).mockResolvedValue(addedPagesFixture({ items, sections: [{ section: '/a', count: 5 }] }))
    mount()
    await screen.findByText('Страница /a 1')
    expect(screen.queryByText('Страница /a 4')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Показать ещё 2 страницы' }))
    expect(screen.getByText('Страница /a 5')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Показать ещё/ })).toBeNull()
  })

  it('passes section and q from the address to the request', async () => {
    vi.mocked(api.getPagesAdded).mockResolvedValue(addedPagesFixture())
    mount('/site-monitor/2026-11-26?tab=added&section=/programs&q=вивт')
    await screen.findByText('Новая программа')
    expect(api.getPagesAdded).toHaveBeenCalledWith('2026-11-26', { section: '/programs', q: 'вивт' })
  })

  it('shows the empty state when there are no pages and no filters', async () => {
    vi.mocked(api.getPagesAdded).mockResolvedValue(addedPagesFixture({ items: [], sections: [] }))
    mount()
    expect(await screen.findByText('Новых страниц нет')).toBeTruthy()
  })

  it('shows the filtered state and resets filters', async () => {
    vi.mocked(api.getPagesAdded).mockResolvedValue(addedPagesFixture({ items: [], sections: [] }))
    mount('/site-monitor/2026-11-26?tab=added&section=/x')
    expect(await screen.findByText('Под выбранные фильтры ничего не попало')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }))
    expect(screen.getByTestId('loc').textContent).not.toContain('section=')
  })

  it('shows the error state with retry', async () => {
    vi.mocked(api.getPagesAdded).mockRejectedValueOnce(new ApiError('forbidden', 'x', 403, null)).mockResolvedValue(addedPagesFixture())
    mount()
    expect(await screen.findByText('Не удалось загрузить отчёт')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('Новая программа')).toBeTruthy()
  })
})

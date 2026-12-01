import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RequirePermission, useSessionStore } from '@/features/auth'
import type { Profile } from '@/lib/schemas'
import * as api from './model/site-monitor.api'
import {
  cardListItemFixture,
  cardsPageFixture,
  changeCardFixture,
  removedPagesFixture,
  reportOverviewFixture,
  runsPageFixture
} from './model/site-monitor.fixtures'
import { SITE_MONITOR_PERMISSION, SiteMonitorNoAccess, SiteMonitorReport } from './index'

vi.mock('./model/site-monitor.api')

const base: Profile = { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null }
const withRight: Profile = { ...base, permissions: [{ permission: 'site_monitor.read' }] }

const DAY = '2026-11-26'

function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
function Page() {
  return <SiteMonitorReport date={useParams().date ?? null} />
}

function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route element={<RequirePermission permission={SITE_MONITOR_PERMISSION} fallback={<SiteMonitorNoAccess />} />}>
            <Route path="/site-monitor" element={<Page />} />
            <Route path="/site-monitor/:date" element={<Page />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const where = () => screen.getByTestId('where').textContent ?? ''

const substantiveCard = cardListItemFixture({ id: 'c1', title: 'Новый курс по маркетингу', tag: 'новый контент', shotsCount: 1 })
const technicalCard = cardListItemFixture({ id: 'c2', title: 'Технический блок', tag: 'техническое' })

beforeEach(() => {
  vi.resetAllMocks()
  useSessionStore.setState(useSessionStore.getInitialState())
  vi.mocked(api.getRuns).mockResolvedValue(runsPageFixture())
  vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture({ date: DAY }))
  vi.mocked(api.getCards).mockImplementation((_date, filters) => {
    const items = filters.substantive ? [substantiveCard] : [substantiveCard, technicalCard]
    return Promise.resolve(cardsPageFixture({ items, total: items.length, totalAll: 2 }))
  })
  vi.mocked(api.getCard).mockResolvedValue(
    changeCardFixture({ id: 'c1', title: substantiveCard.title, tag: 'новый контент', blocks: [{ ...changeCardFixture().blocks[0]!, shots: { old: { unavailable: 'expired' }, new: null } }] })
  )
  vi.mocked(api.getPagesRemoved).mockResolvedValue(removedPagesFixture())
})
afterEach(cleanup)

describe('site-monitor flow', () => {
  it('employee with the permission: latest day, filters, card with shots, removed reasons, link restores the screen', async () => {
    useSessionStore.getState().signIn('t', withRight)
    mount('/site-monitor')

    // redirect to the latest day
    await waitFor(() => expect(where()).toBe(`/site-monitor/${DAY}`))
    expect(api.getReport).toHaveBeenCalledWith('latest')

    // substantive filter
    expect(await screen.findByText('Технический блок')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'только содержательные' }))
    await waitFor(() => expect(where()).toContain('substantive=1'))
    await waitFor(() => expect(screen.queryByText('Технический блок')).toBeNull())

    // search (>= 2 chars, debounced)
    await userEvent.type(screen.getByLabelText('Поиск по карточкам'), 'курс')
    await waitFor(() => expect(where()).toContain('q=%D0%BA%D1%83%D1%80%D1%81'), { timeout: 2000 })
    expect(api.getCards).toHaveBeenLastCalledWith(DAY, expect.objectContaining({ substantive: true, q: 'курс' }))

    // expand the card: snapshots with the unavailable reason
    await userEvent.click(await screen.findByRole('button', { name: /Что изменилось/ }))
    expect(await screen.findByText('Было')).toBeTruthy()
    expect(screen.getByText('удалён по сроку хранения (90 дней)')).toBeTruthy()
    expect(api.getCard).toHaveBeenCalledWith(DAY, 'c1')

    // removed tab with reason
    await userEvent.click(screen.getByRole('tab', { name: /Удалённые/ }))
    await waitFor(() => expect(where()).toContain('tab=removed'))
    expect(await screen.findByText('отвечает 404')).toBeTruthy()
  })

  it('a link with filters restores the screen state', async () => {
    useSessionStore.getState().signIn('t', withRight)
    mount(`/site-monitor/${DAY}?substantive=1&q=%D0%BA%D1%83%D1%80%D1%81`)
    expect(await screen.findByText('Новый курс по маркетингу')).toBeTruthy()
    expect(api.getCards).toHaveBeenCalledWith(DAY, expect.objectContaining({ substantive: true, q: 'курс' }))
    expect((screen.getByLabelText('Поиск по карточкам') as HTMLInputElement).value).toBe('курс')
    expect(screen.queryByText('Технический блок')).toBeNull()
  })

  it('a link to the removed tab with a reason restores it', async () => {
    useSessionStore.getState().signIn('t', withRight)
    mount(`/site-monitor/${DAY}?tab=removed&reason=http_404`)
    expect(await screen.findByText('отвечает 404')).toBeTruthy()
    expect(api.getPagesRemoved).toHaveBeenCalledWith(DAY, expect.objectContaining({ reason: 'http_404' }))
  })

  it('without the permission: NoAccess and no /site-monitor requests', async () => {
    useSessionStore.getState().signIn('t', base)
    mount('/site-monitor')
    expect(await screen.findByText('Нет доступа к отчётам монитора сайта')).toBeTruthy()
    for (const fn of [api.getRuns, api.getReport, api.getCards, api.getCard, api.getPagesAdded, api.getPagesRemoved, api.getReliability]) {
      expect(fn).not.toHaveBeenCalled()
    }
  })
})

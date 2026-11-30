import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import * as api from '../model/site-monitor.api'
import { SITE_MONITOR_FORBIDDEN } from '../model/site-monitor.errors'
import { reportOverviewFixture, runsPageFixture } from '../model/site-monitor.fixtures'
import { SITE_MONITOR_KEY } from '../model/site-monitor.queries'
import { SITE_MONITOR_PERMISSION, SiteMonitorReport } from '../index'

vi.mock('../model/site-monitor.api')
vi.mock('./ChangedTab', () => ({ ChangedTab: ({ reportOffline }: { reportOffline: boolean }) => <p data-offline={String(reportOffline)}>tab-changed</p> }))
vi.mock('./AddedTab', () => ({ AddedTab: ({ reportOffline }: { reportOffline: boolean }) => <p data-offline={String(reportOffline)}>tab-added</p> }))
vi.mock('./RemovedTab', () => ({ RemovedTab: ({ reportOffline }: { reportOffline: boolean }) => <p data-offline={String(reportOffline)}>tab-removed</p> }))
vi.mock('./ReliabilityTab', () => ({ ReliabilityTab: ({ reportOffline }: { reportOffline: boolean }) => <p data-offline={String(reportOffline)}>tab-reliability</p> }))

afterEach(cleanup)
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getRuns).mockResolvedValue(
    runsPageFixture({ items: ['2026-11-26', '2026-11-24'].map((date) => ({ ...runsPageFixture().items[0]!, date })) })
  )
})

const notFound = () => new ApiError('not_found', 'нет', 404, 'SITE_MONITOR_RUN_NOT_FOUND')

function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
function Route_() {
  return <SiteMonitorReport date={useParams().date ?? null} />
}

function setup(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/site-monitor" element={<Route_ />} />
          <Route path="/site-monitor/:date" element={<Route_ />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  return client
}

const where = () => screen.getByTestId('where').textContent

describe('SiteMonitorReport', () => {
  it('exports the permission name', () => {
    expect(SITE_MONITOR_PERMISSION).toBe('site_monitor.read')
  })

  it('without a date asks for the latest report and replaces the address with its day', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture({ date: '2026-11-26' }))
    setup('/site-monitor?tab=added')
    await waitFor(() => expect(where()).toBe('/site-monitor/2026-11-26?tab=added'))
    expect(api.getReport).toHaveBeenCalledWith('latest')
  })

  it('an invalid date shows not-found without a request', () => {
    setup('/site-monitor/2026-13-45')
    expect(screen.getByText('Отчёт не найден')).toBeTruthy()
    expect(screen.queryByText(/ещё не сформирован/)).toBeNull()
    expect(api.getReport).not.toHaveBeenCalled()
  })

  it('404 shows not-found with a link to the latest report', async () => {
    vi.mocked(api.getReport).mockImplementation((date) =>
      date === 'latest' ? Promise.resolve(reportOverviewFixture({ date: '2026-11-26' })) : Promise.reject(notFound())
    )
    setup('/site-monitor/2026-11-25')
    const link = await screen.findByRole('link', { name: 'К последнему отчёту' })
    expect(link.getAttribute('href')).toBe('/site-monitor/2026-11-26')
  })

  it('no reports at all shows no-runs', async () => {
    vi.mocked(api.getReport).mockRejectedValue(notFound())
    setup('/site-monitor')
    expect(await screen.findByText('Отчётов пока нет')).toBeTruthy()
  })

  it('403 shows NoAccess', async () => {
    vi.mocked(api.getReport).mockRejectedValue(new ApiError('forbidden', 'нет', 403, SITE_MONITOR_FORBIDDEN))
    setup('/site-monitor/2026-11-26')
    expect(await screen.findByText('Нет доступа к отчётам монитора сайта')).toBeTruthy()
  })

  it('403 of any site-monitor request switches to NoAccess', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    const client = setup('/site-monitor/2026-11-26')
    await screen.findByText('tab-changed')
    const query = client.getQueryCache().build(client, { queryKey: [...SITE_MONITOR_KEY, 'cards', 'x'], queryFn: () => Promise.reject(new ApiError('forbidden', 'нет', 403)) })
    await act(async () => {
      await query.fetch().catch(() => undefined)
    })
    expect(await screen.findByText('Нет доступа к отчётам монитора сайта')).toBeTruthy()
  })

  it('a repeated error with data on screen shows the connection banner', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    const client = setup('/site-monitor/2026-11-26')
    await screen.findByText('tab-changed')
    vi.mocked(api.getReport).mockRejectedValue(new ApiError('unavailable', 'нет связи'))
    await act(async () => {
      await client.invalidateQueries({ queryKey: [...SITE_MONITOR_KEY, 'report'] })
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByText('tab-changed').getAttribute('data-offline')).toBe('true')
  })

  it('the tab is told the report is online while it loads fine', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    setup('/site-monitor/2026-11-26')
    expect((await screen.findByText('tab-changed')).getAttribute('data-offline')).toBe('false')
  })

  it('mounts the tab from the address', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    setup('/site-monitor/2026-11-26?tab=reliability')
    expect(await screen.findByText('tab-reliability')).toBeTruthy()
    expect(screen.queryByText('tab-changed')).toBeNull()
  })

  it('picking a day pushes its address without filters', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    setup('/site-monitor/2026-11-26?tab=added&q=abc')
    const prev = await screen.findByRole('button', { name: 'Предыдущий день' })
    await waitFor(() => expect((prev as HTMLButtonElement).disabled).toBe(false))
    await userEvent.click(prev)
    expect(where()).toBe('/site-monitor/2026-11-24')
  })
})

describe('SiteMonitorReport: full-screen card on a narrow screen', () => {
  const narrow = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
  afterEach(() => vi.unstubAllGlobals())

  it('hides the header, tabs and title when card is in the address', async () => {
    narrow()
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    setup('/site-monitor/2026-11-26?card=c1')
    expect(await screen.findByText('tab-changed')).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('keeps the header and tabs without card and on a wide screen', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    setup('/site-monitor/2026-11-26?card=c1')
    expect(await screen.findByText('tab-changed')).toBeTruthy()
    expect(screen.getByRole('tablist')).toBeTruthy()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { returnToFrom } from '@/features/auth'
import { useSessionStore } from '@/features/auth/model/session.store'
import * as api from '@/features/site-monitor/model/site-monitor.api'
import { reportOverviewFixture, runsPageFixture } from '@/features/site-monitor/model/site-monitor.fixtures'
import type { Profile } from '@/lib/schemas'
import { AppRoutes } from '@/router'

vi.mock('@/features/site-monitor/model/site-monitor.api')
vi.mock('@/features/site-monitor/ui/ChangedTab', () => ({ ChangedTab: () => <p>tab-changed</p> }))
vi.mock('@/features/site-monitor/ui/AddedTab', () => ({ AddedTab: () => <p>tab-added</p> }))
vi.mock('@/features/shell', () => ({
  AppLayout: ({ body }: { body: React.ReactNode }) => <main>{body}</main>,
  NavMenu: () => null,
  useSidebarCollapsed: () => [false, () => undefined]
}))
vi.mock('@/pages/LoginPage', () => ({
  LoginPage: () => <p data-testid="login">{returnToFrom(useLocation().state)}</p>
}))

const base: Profile = { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null }

beforeEach(() => {
  vi.resetAllMocks()
  useSessionStore.setState(useSessionStore.getInitialState())
  vi.mocked(api.getRuns).mockResolvedValue(runsPageFixture())
  vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
})
afterEach(cleanup)

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('SiteMonitorPage routes', () => {
  it('a signed-out visitor goes to login and returns to the address with search', () => {
    useSessionStore.setState({ status: 'signedOut', profile: null, accessToken: null })
    renderAt('/site-monitor/2026-11-26?tab=added&q=abc')
    expect(screen.getByTestId('login').textContent).toBe('/site-monitor/2026-11-26?tab=added&q=abc')
  })

  it('without site_monitor.read shows NoAccess and requests nothing', () => {
    useSessionStore.getState().signIn('t', base)
    renderAt('/site-monitor/2026-11-26')
    expect(screen.getByText('Нет доступа к отчётам монитора сайта')).toBeTruthy()
    expect(api.getReport).not.toHaveBeenCalled()
  })

  it('with the permission renders the report of the day from /site-monitor/:date', async () => {
    useSessionStore.getState().signIn('t', { ...base, permissions: [{ permission: 'site_monitor.read' }] })
    renderAt('/site-monitor/2026-11-26?tab=added')
    expect(await screen.findByText('tab-added')).toBeTruthy()
    expect(api.getReport).toHaveBeenCalledWith('2026-11-26')
  })

  it('/site-monitor opens the latest report', async () => {
    useSessionStore.getState().signIn('t', { ...base, permissions: [{ permission: 'site_monitor.read' }] })
    renderAt('/site-monitor')
    expect(await screen.findByText('tab-changed')).toBeTruthy()
    expect(api.getReport).toHaveBeenCalledWith('latest')
  })
})

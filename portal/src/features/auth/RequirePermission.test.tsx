import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile } from '@/lib/schemas'
import { RequirePermission } from './RequirePermission'
import { useSessionStore } from './model/session.store'

const employee: Profile = { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null }
const withRight: Profile = { ...employee, permissions: [{ permission: 'site_monitor.read' }] }

const pageFetch = vi.fn()
function Page() {
  useEffect(() => {
    pageFetch()
  }, [])
  return <p>report-page</p>
}

function renderRoute() {
  return render(
    <MemoryRouter initialEntries={['/site-monitor']}>
      <Routes>
        <Route element={<RequirePermission permission="site_monitor.read" fallback={<p>no-access</p>} />}>
          <Route path="/site-monitor" element={<Page />} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  pageFetch.mockClear()
})
afterEach(cleanup)

describe('RequirePermission', () => {
  it('renders the outlet for a user with the permission', () => {
    useSessionStore.getState().signIn('t', withRight)
    renderRoute()
    expect(screen.getByText('report-page')).toBeTruthy()
    expect(screen.queryByText('no-access')).toBeNull()
  })

  it('renders the fallback without the permission and never mounts the page', () => {
    useSessionStore.getState().signIn('t', employee)
    renderRoute()
    expect(screen.getByText('no-access')).toBeTruthy()
    expect(screen.queryByText('report-page')).toBeNull()
    expect(pageFetch).not.toHaveBeenCalled()
  })

  it('renders nothing before the session is signed in', () => {
    renderRoute()
    expect(screen.queryByText('report-page')).toBeNull()
    expect(screen.queryByText('no-access')).toBeNull()
    expect(pageFetch).not.toHaveBeenCalled()
  })

  it('renders children when used as a wrapper, and not them without the permission', () => {
    useSessionStore.getState().signIn('t', withRight)
    const view = render(
      <MemoryRouter>
        <RequirePermission permission="site_monitor.read" fallback={<p>no-access</p>}>
          <p>wrapped</p>
        </RequirePermission>
      </MemoryRouter>
    )
    expect(screen.getByText('wrapped')).toBeTruthy()
    view.unmount()
    useSessionStore.getState().signIn('t', employee)
    render(
      <MemoryRouter>
        <RequirePermission permission="site_monitor.read" fallback={<p>no-access</p>}>
          <p>wrapped</p>
        </RequirePermission>
      </MemoryRouter>
    )
    expect(screen.queryByText('wrapped')).toBeNull()
    expect(screen.getByText('no-access')).toBeTruthy()
  })
})

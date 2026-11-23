import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { employeeQuery, EMPLOYEES_KEY } from './employees.queries'
import { employeeFixture } from './employees.fixtures'
import { openPasswordResetRequestsCountQuery, openPasswordResetRequestsQuery, PASSWORD_RESET_REQUESTS_KEY } from './password-reset.queries'
import { useRejectPasswordResetRequest } from './use-reject-password-reset-request'
import { useResetPassword } from './use-reset-password'
import { useDismissEmployee } from './use-dismiss-employee'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'adm', mustChangePassword: false, roles: ['admin'], fullName: 'adm', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

const item = (id: string, employeeId = 'e1') => ({
  id,
  employee: { id: employeeId, login: 'ivanov', fullName: 'Иванов Иван', department: null },
  comment: null,
  createdAt: '2026-11-06T10:00:00.000Z',
  lastRequestedAt: '2026-11-06T10:00:00.000Z'
})
const pageOf = (items: ReturnType<typeof item>[], limit = 100) => ({ items, total: items.length, limit, page: 0 })

describe('queries', () => {
  it('the list refetches on window focus and its key is under PASSWORD_RESET_REQUESTS_KEY', () => {
    const q = openPasswordResetRequestsQuery({ employeeId: 'e1' })
    expect(q.refetchOnWindowFocus).toBe(true)
    expect(q.queryKey.slice(0, PASSWORD_RESET_REQUESTS_KEY.length)).toEqual([...PASSWORD_RESET_REQUESTS_KEY])
    expect(openPasswordResetRequestsQuery({ employeeId: 'e2' }).queryKey).not.toEqual(q.queryKey)
    expect(openPasswordResetRequestsQuery({ page: 1 }).queryKey).not.toEqual(openPasswordResetRequestsQuery({}).queryKey)
  })

  it('the list loads open requests with the maximum page size', async () => {
    const { calls } = stubFetch(() => json(pageOf([item('r1')])))
    const data = await createTestClient().fetchQuery(openPasswordResetRequestsQuery({ employeeId: 'e1' }))
    const params = new URLSearchParams(calls[0]?.search)
    expect(data.items).toHaveLength(1)
    expect(params.get('employeeId')).toBe('e1')
    expect(params.get('limit')).toBe('100')
  })

  it('the count asks for one item and selects the total', async () => {
    const { calls } = stubFetch(() => json({ items: [item('r1')], total: 7, limit: 1, page: 0 }))
    const q = openPasswordResetRequestsCountQuery()
    expect(q.queryKey[0]).toBe(PASSWORD_RESET_REQUESTS_KEY[0])
    const client = createTestClient()
    const page = await client.fetchQuery(q)
    expect(new URLSearchParams(calls[0]?.search).get('limit')).toBe('1')
    expect(q.select?.(page)).toBe(7)
    expect(q.queryKey).not.toEqual(openPasswordResetRequestsQuery({}).queryKey)
  })
})

describe('useRejectPasswordResetRequest', () => {
  it('after success the list and the counter reload', async () => {
    stubFetch(() => json({ ...item('r1'), status: 'rejected', closedAt: '2026-11-07T10:00:00.000Z' }))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useRejectPasswordResetRequest(), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync('r1')
    })
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: PASSWORD_RESET_REQUESTS_KEY }))
  })

  it('a 409 PASSWORD_RESET_REQUEST_CLOSED also reloads the list', async () => {
    stubFetch(() => json({ message: 'closed', code: 'PASSWORD_RESET_REQUEST_CLOSED' }, 409))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useRejectPasswordResetRequest(), { wrapper: queryWrapper(client) })
    act(() => result.current.mutate('r1'))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ code: 'PASSWORD_RESET_REQUEST_CLOSED' })
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: PASSWORD_RESET_REQUESTS_KEY }))
  })

  it('refetches an active counter and list', async () => {
    let total = 2
    stubFetch((call) => {
      if (call.method === 'POST') return json({ ...item('r1'), status: 'rejected', closedAt: '2026-11-07T10:00:00.000Z' })
      return json(pageOf(Array.from({ length: total }, (_, i) => item(`r${i}`)), Number(new URLSearchParams(call.search).get('limit'))))
    })
    const client = createTestClient()
    const count = renderHook(() => useQueryCount(client), { wrapper: queryWrapper(client) })
    await waitFor(() => expect(count.result.current).toBe(2))
    const { result } = renderHook(() => useRejectPasswordResetRequest(), { wrapper: queryWrapper(client) })
    total = 1
    await act(async () => {
      await result.current.mutateAsync('r1')
    })
    await waitFor(() => expect(count.result.current).toBe(1))
  })
})

import { useQuery } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
function useQueryCount(_client: QueryClient) {
  return useQuery(openPasswordResetRequestsCountQuery()).data
}

describe('useResetPassword', () => {
  it('returns the employee and the password, reloads requests and the card, keeps the password out of the cache', async () => {
    stubFetch(() => json({ employee: employeeFixture, temporaryPassword: 'Tmp-pass-9' }))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result, unmount } = renderHook(() => useResetPassword('e1'), { wrapper: queryWrapper(client) })
    let answer: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined
    await act(async () => {
      answer = await result.current.mutateAsync()
    })
    expect(answer?.temporaryPassword).toBe('Tmp-pass-9')
    expect(answer?.employee.login).toBe('ivanov')
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey)
    expect(keys).toContainEqual(PASSWORD_RESET_REQUESTS_KEY)
    expect(keys).toContainEqual(EMPLOYEES_KEY)
    expect(keys).toContainEqual(employeeQuery('e1').queryKey)
    expect(client.getMutationCache().getAll()[0]?.options.gcTime).toBe(0)
    expect(JSON.stringify(client.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('Tmp-pass-9')
    unmount()
    await waitFor(() => expect(JSON.stringify(client.getMutationCache().getAll().map((m) => m.state.data))).not.toContain('Tmp-pass-9'))
  })

  it('a 409 EMPLOYEE_DISMISSED reloads the card and the list of requests', async () => {
    stubFetch(() => json({ message: 'dismissed', code: 'EMPLOYEE_DISMISSED' }, 409))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useResetPassword('e1'), { wrapper: queryWrapper(client) })
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isError).toBe(true))
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey)
    expect(keys).toContainEqual(employeeQuery('e1').queryKey)
    expect(keys).toContainEqual(PASSWORD_RESET_REQUESTS_KEY)
  })
})

describe('useDismissEmployee and password reset requests', () => {
  it('reloads the requests: the dismissal cancels the open one', async () => {
    stubFetch(() => json({ ...employeeFixture, isActive: false }))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDismissEmployee('e1'), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync()
    })
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey)
    expect(keys).toContainEqual(PASSWORD_RESET_REQUESTS_KEY)
    expect(keys).toContainEqual(employeeQuery('e1').queryKey)
  })

  it('refetches an active counter after the dismissal', async () => {
    let total = 1
    stubFetch((call) => {
      if (call.method === 'POST') return json({ ...employeeFixture, isActive: false })
      return json(pageOf(Array.from({ length: total }, (_, i) => item(`r${i}`)), Number(new URLSearchParams(call.search).get('limit'))))
    })
    const client = createTestClient()
    const count = renderHook(() => useQueryCount(client), { wrapper: queryWrapper(client) })
    await waitFor(() => expect(count.result.current).toBe(1))
    const { result } = renderHook(() => useDismissEmployee('e1'), { wrapper: queryWrapper(client) })
    total = 0
    await act(async () => {
      await result.current.mutateAsync()
    })
    await waitFor(() => expect(count.result.current).toBe(0))
  })
})

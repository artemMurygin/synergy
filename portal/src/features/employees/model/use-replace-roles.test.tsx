import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { employeeFixture } from './employees.fixtures'
import { employeeQuery, EMPLOYEES_KEY } from './employees.queries'
import { useReplaceRoles } from './use-replace-roles'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'adm', mustChangePassword: false, roles: ['admin'], fullName: 'adm', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

const ROLE_IDS = ['00000000-0000-4000-8000-000000000001', 'role-analyst']

describe('useReplaceRoles', () => {
  it('PUTs the role ids and refreshes the list and the card', async () => {
    const { calls } = stubFetch(() => json({ ...employeeFixture, roles: [{ id: ROLE_IDS[1], name: 'Аналитик' }] }))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useReplaceRoles('e1'), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync(ROLE_IDS)
    })
    expect(calls[0]).toMatchObject({ method: 'PUT', path: '/admin/employees/e1/roles', body: { roleIds: ROLE_IDS } })
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey)
    expect(keys).toContainEqual(EMPLOYEES_KEY)
    expect(keys).toContainEqual(employeeQuery('e1').queryKey)
  })

  it.each(['LAST_ADMIN', 'ADMIN_SELF_REMOVAL_FORBIDDEN'])('on 409 %s refreshes the card and exposes the code', async (code) => {
    stubFetch(() => json({ message: 'no', code }, 409))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useReplaceRoles('e1'), { wrapper: queryWrapper(client) })
    act(() => result.current.mutate(ROLE_IDS))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ kind: 'conflict', code })
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(employeeQuery('e1').queryKey)
  })
})

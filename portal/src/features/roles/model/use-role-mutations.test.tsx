import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { managerRoleFixture } from './roles.fixtures'
import { rolesListQuery } from './roles.queries'
import { useCreateRole } from './use-create-role'
import { useDeleteRole } from './use-delete-role'
import { useUpdateRole } from './use-update-role'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'a1', login: 'admin', mustChangePassword: false, roles: ['admin'], fullName: 'admin', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

function setup() {
  const client = createTestClient()
  client.setQueryData(rolesListQuery().queryKey, [])
  return { client, spy: vi.spyOn(client, 'invalidateQueries') }
}
const invalidatedRoles = (spy: ReturnType<typeof setup>['spy']) => spy.mock.calls.some(([f]) => f?.queryKey?.[0] === 'roles')

describe('role mutations', () => {
  it('useCreateRole posts and invalidates the list', async () => {
    const { client, spy } = setup()
    const { calls } = stubFetch(() => json(managerRoleFixture, 201))
    const { result } = renderHook(() => useCreateRole(), { wrapper: queryWrapper(client) })
    await act(() => result.current.mutateAsync({ name: 'Р', description: '', grants: [] }))
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/admin/roles' })
    expect(invalidatedRoles(spy)).toBe(true)
  })

  it('useUpdateRole patches by id and invalidates the list', async () => {
    const { client, spy } = setup()
    const { calls } = stubFetch(() => json(managerRoleFixture))
    const { result } = renderHook(() => useUpdateRole(), { wrapper: queryWrapper(client) })
    await act(() => result.current.mutateAsync({ id: 'r1', input: { name: 'Р', description: '', grants: [] } }))
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/admin/roles/r1' })
    expect(invalidatedRoles(spy)).toBe(true)
  })

  it('useDeleteRole invalidates on success', async () => {
    const { client, spy } = setup()
    stubFetch(() => new Response(null, { status: 204 }))
    const { result } = renderHook(() => useDeleteRole(), { wrapper: queryWrapper(client) })
    await act(() => result.current.mutateAsync('r1'))
    expect(invalidatedRoles(spy)).toBe(true)
  })

  it('useDeleteRole invalidates on a 409 too and exposes the code', async () => {
    const { client, spy } = setup()
    stubFetch(() => json({ message: 'in use: 2', code: 'ROLE_IN_USE' }, 409))
    const { result } = renderHook(() => useDeleteRole(), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync('r1').catch(() => undefined)
    })
    await waitFor(() => expect(result.current.error?.code).toBe('ROLE_IN_USE'))
    expect(invalidatedRoles(spy)).toBe(true)
  })

  it('useDeleteRole does not invalidate on other errors', async () => {
    const { client, spy } = setup()
    stubFetch(() => json({ message: 'nf', code: 'ROLE_NOT_FOUND' }, 404))
    const { result } = renderHook(() => useDeleteRole(), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync('r1').catch(() => undefined)
    })
    expect(invalidatedRoles(spy)).toBe(false)
  })
})

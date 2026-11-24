import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { json, stubFetch } from '@/test/helpers'
import { createRole, deleteRole, getRole, listPermissions, listRoles, updateRole } from './roles.api'
import { adminRoleFixture, managerRoleFixture, permissionsCatalogFixture } from './roles.fixtures'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'a1', login: 'admin', mustChangePassword: false, roles: ['admin'], fullName: 'admin', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

describe('roles.api', () => {
  it('listRoles reads a plain array with grants and counts', async () => {
    const { calls } = stubFetch(() => json([adminRoleFixture, managerRoleFixture]))
    const roles = await listRoles()
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/admin/roles' })
    expect(roles[0]?.system).toBe(true)
    expect(roles[1]?.grants).toEqual([{ permission: 'tasks.read', scope: 'subordinates' }, { permission: 'tasks.create', scope: undefined }])
  })

  it('listRoles rejects an answer of the wrong shape', async () => {
    stubFetch(() => json([{ id: 'x', name: 'без прав' }]))
    await expect(listRoles()).rejects.toMatchObject({ kind: 'unexpected' })
  })

  it('rejects an unknown permission in grants', async () => {
    stubFetch(() => json([{ ...managerRoleFixture, grants: [{ permission: 'tasks.fly', scope: 'all' }] }]))
    await expect(listRoles()).rejects.toMatchObject({ kind: 'unexpected' })
  })

  it('getRole reads one role by id', async () => {
    const { calls } = stubFetch(() => json(managerRoleFixture))
    expect((await getRole('r-manager')).name).toBe('Руководитель отдела')
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/admin/roles/r-manager' })
  })

  it('listPermissions reads the catalog', async () => {
    const { calls } = stubFetch(() => json(permissionsCatalogFixture))
    const catalog = await listPermissions()
    expect(calls[0]).toMatchObject({ path: '/admin/permissions' })
    expect(catalog.find((c) => c.permission === 'tasks.create')?.scoped).toBe(false)
  })

  it('createRole posts name, description and grants', async () => {
    const { calls } = stubFetch(() => json(managerRoleFixture, 201))
    const input = { name: 'Руководитель отдела', description: '', grants: [{ permission: 'tasks.read' as const, scope: 'subordinates' as const }] }
    await createRole(input)
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/admin/roles', body: input })
  })

  it('updateRole patches the whole set of grants', async () => {
    const { calls } = stubFetch(() => json(managerRoleFixture))
    await updateRole('r-manager', { name: 'Р', description: 'd', grants: [] })
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/admin/roles/r-manager', body: { name: 'Р', description: 'd', grants: [] } })
  })

  it('deleteRole sends DELETE and accepts an empty answer', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }))
    await expect(deleteRole('r-manager')).resolves.toBeUndefined()
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/admin/roles/r-manager' })
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, stubFetch } from '@/test/helpers'
import { permissionsCatalogQuery, roleQuery, rolesListQuery } from './roles.queries'
import { managerRoleFixture, permissionsCatalogFixture } from './roles.fixtures'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'a1', login: 'admin', mustChangePassword: false, roles: ['admin'], fullName: 'admin', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

describe('roles queries', () => {
  it('rolesListQuery loads the list under the roles key', async () => {
    stubFetch(() => json([managerRoleFixture]))
    expect(await createTestClient().fetchQuery(rolesListQuery())).toHaveLength(1)
    expect(rolesListQuery().queryKey[0]).toBe('roles')
  })

  it('roleQuery keys differ by id and load one role', async () => {
    expect(roleQuery('a').queryKey).not.toEqual(roleQuery('b').queryKey)
    expect(roleQuery('a').queryKey[0]).toBe('roles')
    stubFetch(() => json(managerRoleFixture))
    expect((await createTestClient().fetchQuery(roleQuery('r-manager'))).id).toBe('r-manager')
  })

  it('permissionsCatalogQuery loads the catalog', async () => {
    stubFetch(() => json(permissionsCatalogFixture))
    expect(await createTestClient().fetchQuery(permissionsCatalogQuery())).toHaveLength(7)
  })
})

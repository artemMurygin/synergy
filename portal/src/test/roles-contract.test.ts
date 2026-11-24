import { describe, expect, it } from 'vitest'
import { employeeSchema } from '@/features/employees/model/employees.schema'
import { permissionsCatalogSchema, roleSchema, rolesAnswerSchema } from '@/features/roles/model/roles.schema'
import { profileSchema } from '@/lib/schemas'
import employeeResponses from './contract/employee-roles-manager-response.json'
import me from './contract/me-response.json'
import permissionsCatalog from './contract/permissions-catalog-response.json'
import rolesResponses from './contract/roles-responses.json'

// The fixtures come from the real backend (roles-and-access-control).
describe('roles and access backend contract', () => {
  it('/auth/me is parsed by profileSchema with grants', () => {
    const parsed = profileSchema.safeParse(me)
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true)
    expect(parsed.data?.permissions).toEqual(me.permissions)
  })

  it('a permission unknown to this build does not break /auth/me', () => {
    const parsed = profileSchema.safeParse({
      ...me,
      permissions: [...me.permissions, { permission: 'reports.read', scope: 'all' }]
    })
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true)
    expect(parsed.data?.permissions).toEqual(me.permissions)
  })

  it('role list and answers are parsed by the roles schema', () => {
    expect(rolesAnswerSchema.safeParse(rolesResponses.list).success).toBe(true)
    expect(roleSchema.safeParse(rolesResponses.created).success).toBe(true)
    expect(roleSchema.safeParse(rolesResponses.updated).success).toBe(true)
  })

  it('permissions catalog is parsed', () => {
    const parsed = permissionsCatalogSchema.safeParse(permissionsCatalog)
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true)
  })

  it.each([
    ['withRolesAndManager', employeeResponses.withRolesAndManager],
    ['withoutRolesAndManager', employeeResponses.withoutRolesAndManager]
  ])('employee %s is parsed with {id,name} roles and manager', (_name, response) => {
    const parsed = employeeSchema.safeParse(response)
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true)
    expect(parsed.data?.roles).toEqual(response.roles)
    expect(parsed.data?.managerId).toBe(response.managerId)
    expect(parsed.data?.manager).toEqual(response.manager)
  })
})

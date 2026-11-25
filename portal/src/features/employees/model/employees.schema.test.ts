import { describe, expect, it } from 'vitest'
import { employeeSchema } from './employees.schema'
import { employeeFixture } from './employees.fixtures'

describe('employeeSchema', () => {
  it('keeps roles as {id, name} and the read-only manager', () => {
    const parsed = employeeSchema.parse({ ...employeeFixture, manager: { id: 'm1', fullName: 'Петров Пётр' } })
    expect(parsed.roles).toEqual([{ id: 'role-dev', name: 'Разработчик' }])
    expect(parsed.manager).toEqual({ id: 'm1', fullName: 'Петров Пётр' })
  })

  it('does not carry managerId any more: the head comes from the departments', () => {
    const parsed = employeeSchema.parse({ ...employeeFixture, managerId: 'm1' })
    expect('managerId' in parsed).toBe(false)
  })

  it('rejects roles that are plain strings', () => {
    expect(employeeSchema.safeParse({ ...employeeFixture, roles: ['admin'] }).success).toBe(false)
  })
})

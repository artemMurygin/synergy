import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { json, stubFetch } from '@/test/helpers'
import { employeeFixture } from './employees.fixtures'
import { listOpenPasswordResetRequests, PASSWORD_RESET_REQUESTS_PAGE_SIZE, rejectPasswordResetRequest, resetEmployeePassword } from './password-reset.api'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'adm', mustChangePassword: false, roles: ['admin'], fullName: 'adm', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

const item = {
  id: 'r1',
  employee: { id: 'e1', login: 'ivanov', fullName: 'Иванов Иван', department: null },
  comment: null,
  createdAt: '2026-11-06T10:00:00.000Z',
  lastRequestedAt: '2026-11-06T10:00:00.000Z'
}

describe('password-reset.api', () => {
  it('lists open requests with the maximum page size by default', async () => {
    const { calls } = stubFetch(() => json({ items: [item], total: 1, limit: 100, page: 0 }))
    const result = await listOpenPasswordResetRequests()
    const params = new URLSearchParams(calls[0]?.search)
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/admin/password-reset-requests' })
    expect(PASSWORD_RESET_REQUESTS_PAGE_SIZE).toBe(100)
    expect(params.get('limit')).toBe('100')
    expect(params.has('employeeId')).toBe(false)
    expect(result.items[0]?.employee.login).toBe('ivanov')
  })

  it('sends employeeId, page and limit', async () => {
    const { calls } = stubFetch(() => json({ items: [], total: 0, limit: 1, page: 2 }))
    await listOpenPasswordResetRequests({ employeeId: 'e1', page: 2, limit: 1 })
    const params = new URLSearchParams(calls[0]?.search)
    expect(params.get('employeeId')).toBe('e1')
    expect(params.get('page')).toBe('2')
    expect(params.get('limit')).toBe('1')
  })

  it('rejects a request by POST and parses the closed request', async () => {
    const { calls } = stubFetch(() => json({ ...item, status: 'rejected', closedAt: '2026-11-07T10:00:00.000Z' }))
    const result = await rejectPasswordResetRequest('r1')
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/admin/password-reset-requests/r1/reject' })
    expect(result.status).toBe('rejected')
  })

  it('a rejection answer with any status but rejected does not match the schema', async () => {
    stubFetch(() => json({ ...item, status: 'completed', closedAt: '2026-11-07T10:00:00.000Z' }))
    await expect(rejectPasswordResetRequest('r1')).rejects.toBeDefined()
  })

  it('resets a password by POST and parses the employee with the temporary password', async () => {
    const { calls } = stubFetch(() => json({ employee: employeeFixture, temporaryPassword: 'Tmp-1' }))
    const result = await resetEmployeePassword('e1')
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/admin/employees/e1/reset-password' })
    expect(result.temporaryPassword).toBe('Tmp-1')
  })

  it('rejects an answer that does not match the schema', async () => {
    stubFetch(() => json({ employee: employeeFixture }))
    await expect(resetEmployeePassword('e1')).rejects.toBeDefined()
  })
})

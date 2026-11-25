import { describe, expect, it } from 'vitest'
import { acceptedSchema } from '@/features/auth/model/password-reset.api'
import {
  passwordResetRequestSchema,
  passwordResetRequestsPageSchema,
  rejectedPasswordResetRequestSchema,
  resetPasswordResultSchema
} from '@/features/employees/model/password-reset.schema'
import responses from './contract/password-reset-responses.json'

// The fixture is verified against the real backend (group 4).
describe('password reset backend contract', () => {
  it('accepted is parsed by the auth schema', () => {
    expect(acceptedSchema.parse(responses.accepted)).toEqual(responses.accepted)
  })

  it.each([
    ['list', passwordResetRequestsPageSchema, responses.list],
    ['emptyList', passwordResetRequestsPageSchema, responses.emptyList],
    ['rejected', rejectedPasswordResetRequestSchema, responses.rejected],
    ['reset', resetPasswordResultSchema, responses.reset]
  ] as const)('%s is parsed by the portal schema', (_name, schema, response) => {
    const parsed = schema.safeParse(response)
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true)
    // the backend still sends managerId; the portal ignores it (the head comes from the departments)
    expect(parsed.data).toEqual(JSON.parse(JSON.stringify(response, (key, value: unknown) => (key === 'managerId' ? undefined : value))))
  })

  it('an item keeps null comment and null department', () => {
    const second = passwordResetRequestsPageSchema.parse(responses.list).items[1]
    expect(second?.comment).toBeNull()
    expect(second?.employee.department).toBeNull()
    expect(passwordResetRequestSchema.safeParse({ ...responses.list.items[0], comment: undefined }).success).toBe(false)
  })
})

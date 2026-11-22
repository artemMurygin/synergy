import { z } from 'zod'
import { pageSchema } from '@/lib/schemas'
import { employeeSchema } from './employees.schema'

/** An open request to reset an employee's password. */
export const passwordResetRequestSchema = z.object({
  id: z.string(),
  employee: z.object({
    id: z.string(),
    login: z.string(),
    fullName: z.string(),
    department: z.object({ id: z.string(), name: z.string() }).nullable()
  }),
  comment: z.string().nullable(),
  createdAt: z.string(),
  lastRequestedAt: z.string()
})
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>

export const passwordResetRequestsPageSchema = pageSchema(passwordResetRequestSchema)
export type PasswordResetRequestsPage = z.infer<typeof passwordResetRequestsPageSchema>

/** The answer of a rejection: the request with its closing status. */
export const rejectedPasswordResetRequestSchema = passwordResetRequestSchema.extend({
  status: z.literal('rejected'),
  closedAt: z.string().nullable()
})

/** The one-time answer of a reset: the temporary password never comes again. */
export const resetPasswordResultSchema = z.object({
  employee: employeeSchema,
  temporaryPassword: z.string().min(1)
})
export type ResetPasswordResult = z.infer<typeof resetPasswordResultSchema>

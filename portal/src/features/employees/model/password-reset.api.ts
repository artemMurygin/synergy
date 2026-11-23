import { authorizedRequest } from '@/features/auth'
import {
  passwordResetRequestsPageSchema,
  rejectedPasswordResetRequestSchema,
  resetPasswordResultSchema,
  type PasswordResetRequestsPage,
  type ResetPasswordResult
} from './password-reset.schema'
import type { z } from 'zod'

/** The API maximum: the block shows every open request without pagination. */
export const PASSWORD_RESET_REQUESTS_PAGE_SIZE = 100

export interface ListPasswordResetRequestsParams {
  employeeId?: string | undefined
  page?: number | undefined
  limit?: number | undefined
}

export function listOpenPasswordResetRequests(params: ListPasswordResetRequestsParams = {}): Promise<PasswordResetRequestsPage> {
  return authorizedRequest('/admin/password-reset-requests', {
    query: {
      employeeId: params.employeeId,
      page: params.page ?? 0,
      limit: params.limit ?? PASSWORD_RESET_REQUESTS_PAGE_SIZE
    },
    schema: passwordResetRequestsPageSchema
  })
}

export function rejectPasswordResetRequest(id: string): Promise<z.infer<typeof rejectedPasswordResetRequestSchema>> {
  return authorizedRequest(`/admin/password-reset-requests/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    schema: rejectedPasswordResetRequestSchema
  })
}

export function resetEmployeePassword(employeeId: string): Promise<ResetPasswordResult> {
  return authorizedRequest(`/admin/employees/${encodeURIComponent(employeeId)}/reset-password`, {
    method: 'POST',
    schema: resetPasswordResultSchema
  })
}

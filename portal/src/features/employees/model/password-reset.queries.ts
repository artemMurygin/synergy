import { queryOptions } from '@tanstack/react-query'
import { listOpenPasswordResetRequests } from './password-reset.api'

export const PASSWORD_RESET_REQUESTS_KEY = ['password-reset-requests'] as const

/** Open requests (all of them, or of one employee); reloaded when the window regains focus. */
export function openPasswordResetRequestsQuery(params: { employeeId?: string | undefined; page?: number | undefined } = {}) {
  return queryOptions({
    queryKey: [...PASSWORD_RESET_REQUESTS_KEY, 'list', params.employeeId ?? 'all', params.page ?? 0],
    queryFn: () => listOpenPasswordResetRequests(params),
    refetchOnMount: 'always',
    refetchOnWindowFocus: true
  })
}

/** Number of open requests for the sidebar badge: one item is enough, only `total` is used. */
export function openPasswordResetRequestsCountQuery() {
  return queryOptions({
    queryKey: [...PASSWORD_RESET_REQUESTS_KEY, 'count'],
    queryFn: () => listOpenPasswordResetRequests({ limit: 1 }),
    select: (page) => page.total,
    refetchOnWindowFocus: true
  })
}

import { ApiError } from '@/lib/errors'

export const SITE_MONITOR_RUN_NOT_FOUND = 'SITE_MONITOR_RUN_NOT_FOUND'
export const SITE_MONITOR_CARD_NOT_FOUND = 'SITE_MONITOR_CARD_NOT_FOUND'
export const SITE_MONITOR_FORBIDDEN = 'SITE_MONITOR_FORBIDDEN'

export type NotFoundCode = typeof SITE_MONITOR_RUN_NOT_FOUND | typeof SITE_MONITOR_CARD_NOT_FOUND

/** Gives 403 and 404 answers a stable site-monitor code; every other error passes through unchanged. */
export function normalizeSiteMonitorError(error: unknown, notFoundCode: NotFoundCode): unknown {
  if (!(error instanceof ApiError)) return error
  if (error.status === 403 && error.code !== SITE_MONITOR_FORBIDDEN) {
    return new ApiError('forbidden', error.message, 403, SITE_MONITOR_FORBIDDEN)
  }
  if (error.status === 404 && error.code === null) {
    return new ApiError('not_found', error.message, 404, notFoundCode)
  }
  return error
}

export function isSiteMonitorForbidden(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.code === SITE_MONITOR_FORBIDDEN)
}

export function isSiteMonitorNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

/** 403 and 404 are final answers: retrying them only repeats the same refusal. */
export function shouldRetrySiteMonitor(failureCount: number, error: unknown): boolean {
  if (isSiteMonitorForbidden(error) || isSiteMonitorNotFound(error)) return false
  return failureCount < 2
}

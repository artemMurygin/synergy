export type ApiErrorKind =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'unavailable'
  | 'unexpected'

const KIND_BY_STATUS: Record<number, ApiErrorKind> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict'
}

/** The single error type of every portal API call; `kind` tells the UI which text to show. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** HTTP status; null when no response arrived (server unavailable). */
  readonly status: number | null
  /** The `code` field of the error body, null when absent. */
  readonly code: string | null
  /** The `fileId` field of a file error body (the file at fault), null when absent. */
  readonly fileId: string | null
  /** Whole seconds from the `Retry-After` header; null when absent or not an integer. */
  readonly retryAfterSeconds: number | null

  constructor(
    kind: ApiErrorKind,
    message: string,
    status: number | null = null,
    code: string | null = null,
    fileId: string | null = null,
    retryAfterSeconds: number | null = null
  ) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.code = code
    this.fileId = fileId
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export function unavailableError(): ApiError {
  return new ApiError('unavailable', 'Сервер недоступен. Проверьте соединение и повторите попытку.')
}

export function unexpectedResponseError(): ApiError {
  return new ApiError('unexpected', 'Сервер вернул ответ в неожиданном формате')
}

/** Builds an ApiError from an HTTP status and the raw (possibly JSON) body text; shared by fetch and XHR callers. */
export function apiErrorFrom(
  status: number,
  body: string | null | undefined,
  retryAfterSeconds: number | null = null
): ApiError {
  let message = `Сервер ответил ошибкой ${String(status)}`
  let code: string | null = null
  let fileId: string | null = null
  try {
    const parsed: unknown = JSON.parse(body ?? '')
    if (typeof parsed === 'object' && parsed !== null) {
      const raw = (parsed as { message?: unknown }).message
      if (typeof raw === 'string') message = raw
      else if (Array.isArray(raw) && raw.every((m) => typeof m === 'string')) message = raw.join('; ')
      const rawCode = (parsed as { code?: unknown }).code
      if (typeof rawCode === 'string') code = rawCode
      const rawFileId = (parsed as { fileId?: unknown }).fileId
      if (typeof rawFileId === 'string') fileId = rawFileId
    }
  } catch {
    // the body is empty or not JSON; the status line stays
  }
  return new ApiError(KIND_BY_STATUS[status] ?? 'unexpected', message, status, code, fileId, retryAfterSeconds)
}

function parseRetryAfter(value: string | null): number | null {
  const trimmed = value?.trim() ?? ''
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null
}

/** Converts a non-2xx response into an ApiError. */
export async function toApiError(response: Response): Promise<ApiError> {
  let text = ''
  try {
    text = await response.text()
  } catch {
    // an unreadable body leaves the status line
  }
  return apiErrorFrom(response.status, text, parseRetryAfter(response.headers.get('Retry-After')))
}

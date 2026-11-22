import type { z } from 'zod'
import { apiErrorFrom, toApiError, unavailableError, unexpectedResponseError } from './errors'

export interface ApiClientOptions {
  baseUrl: string
  getAccessToken: () => string | null
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | boolean | undefined>
  /** Validates the JSON body of the answer; without it the answer body is ignored. */
  schema?: z.ZodType<T>
}

export interface UploadOptions<T> {
  schema: z.ZodType<T>
  /** Called with the sent share of the body, 0..1. */
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

function abortError(): Error {
  const error = new Error('Загрузка отменена')
  error.name = 'AbortError'
  return error
}

export function createApiClient({ baseUrl, getAccessToken }: ApiClientOptions) {
  const base = baseUrl.replace(/\/+$/, '')

  async function request<T = undefined>(path: string, options: RequestOptions<T> = {}): Promise<T> {
    const { method = 'GET', body, query, schema } = options
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) params.set(key, String(value))
    }
    const qs = params.toString()
    const headers = new Headers()
    const token = getAccessToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (body !== undefined) headers.set('Content-Type', 'application/json')

    let response: Response
    try {
      response = await fetch(`${base}${path}${qs ? `?${qs}` : ''}`, {
        method,
        headers,
        credentials: 'include',
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    } catch {
      throw unavailableError()
    }
    if (!response.ok) throw await toApiError(response)
    if (!schema) return undefined as T
    let json: unknown
    try {
      json = await response.json()
    } catch {
      throw unexpectedResponseError()
    }
    const parsed = schema.safeParse(json)
    if (!parsed.success) throw unexpectedResponseError()
    return parsed.data
  }

  /** Absolute address of an API path (for download links). */
  function apiUrl(path: string): string {
    return `${base}${path}`
  }

  /** Multipart upload over XMLHttpRequest, which (unlike fetch) reports upload progress. */
  function upload<T>(path: string, form: FormData, options: UploadOptions<T>): Promise<T> {
    const { schema, onProgress, signal } = options
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        reject(abortError())
        return
      }
      const xhr = new XMLHttpRequest()
      const onAbort = () => xhr.abort()
      const cleanup = () => signal?.removeEventListener('abort', onAbort)
      xhr.open('POST', apiUrl(path))
      const token = getAccessToken()
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      xhr.withCredentials = true
      xhr.upload.onprogress = (event) => {
        if (onProgress && event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
      }
      xhr.onload = () => {
        cleanup()
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(apiErrorFrom(xhr.status, xhr.responseText))
          return
        }
        let json: unknown
        try {
          json = JSON.parse(xhr.responseText)
        } catch {
          reject(unexpectedResponseError())
          return
        }
        const parsed = schema.safeParse(json)
        if (parsed.success) resolve(parsed.data)
        else reject(unexpectedResponseError())
      }
      xhr.onerror = () => {
        cleanup()
        reject(unavailableError())
      }
      xhr.onabort = () => {
        cleanup()
        reject(abortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      xhr.send(form)
    })
  }

  return { request, upload, apiUrl }
}

export type ApiClient = ReturnType<typeof createApiClient>

let accessTokenProvider: () => string | null = () => null

/** The auth feature registers where the in-memory access token lives. */
export function setAccessTokenProvider(provider: () => string | null): void {
  accessTokenProvider = provider
}

/** The portal-wide client; the address comes from VITE_API_URL. */
export const apiClient: ApiClient = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? 'http://localhost:3000',
  getAccessToken: () => accessTokenProvider()
})

/** Absolute address of an API path on the portal-wide client. */
export function apiUrl(path: string): string {
  return apiClient.apiUrl(path)
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createApiClient } from './api-client'
import { ApiError } from './errors'

function stubFetch(response: Response | Error) {
  const fn = vi.fn((_url: string, _init?: RequestInit) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response.clone())
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api client', () => {
  const schema = z.object({ id: z.string() })

  it('calls baseUrl + path with credentials include', async () => {
    const fn = stubFetch(ok({ id: 'a' }))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    await client.request('/portal/agents', { schema })
    const [url, init] = fn.mock.calls[0]!
    expect(url).toBe('http://api.test/portal/agents')
    expect(init?.credentials).toBe('include')
  })

  it('strips a trailing slash from the base address', async () => {
    const fn = stubFetch(ok({ id: 'a' }))
    const client = createApiClient({ baseUrl: 'http://api.test/', getAccessToken: () => null })
    await client.request('/x', { schema })
    expect(fn.mock.calls[0]![0]).toBe('http://api.test/x')
  })

  it('sends Authorization Bearer when a token exists and none otherwise', async () => {
    const fn = stubFetch(ok({ id: 'a' }))
    let token: string | null = 'tok'
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => token })
    await client.request('/x', { schema })
    expect(new Headers(fn.mock.calls[0]![1]?.headers).get('Authorization')).toBe('Bearer tok')
    token = null
    await client.request('/x', { schema })
    expect(new Headers(fn.mock.calls[1]![1]?.headers).has('Authorization')).toBe(false)
  })

  it('sends a JSON body with method and content type', async () => {
    const fn = stubFetch(ok({ id: 'a' }, 201))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    await client.request('/portal/requests', { method: 'POST', body: { title: 'T' }, schema })
    const init = fn.mock.calls[0]![1]!
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"title":"T"}')
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json')
  })

  it('appends query parameters and skips undefined ones', async () => {
    const fn = stubFetch(ok({ id: 'a' }))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    await client.request('/portal/skills', { query: { status: 'planned', page: 1, limit: undefined }, schema })
    expect(fn.mock.calls[0]![0]).toBe('http://api.test/portal/skills?status=planned&page=1')
  })

  it('returns undefined for 204 without a schema', async () => {
    stubFetch(new Response(null, { status: 204 }))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    await expect(client.request('/auth/logout', { method: 'POST' })).resolves.toBeUndefined()
  })

  it('throws a typed ApiError for non-2xx', async () => {
    stubFetch(ok({ message: 'нет' }, 404))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    const error = await client.request('/x', { schema }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).kind).toBe('not_found')
  })

  it('throws unavailable when the network fails', async () => {
    stubFetch(new TypeError('Failed to fetch'))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    const error = await client.request('/x', { schema }).catch((e: unknown) => e)
    expect((error as ApiError).kind).toBe('unavailable')
  })

  it('throws unexpected when the body does not match the schema', async () => {
    stubFetch(ok({ id: 5 }))
    const client = createApiClient({ baseUrl: 'http://api.test', getAccessToken: () => null })
    const error = await client.request('/x', { schema }).catch((e: unknown) => e)
    expect((error as ApiError).kind).toBe('unexpected')
  })
})

class FakeXhr {
  static last: FakeXhr
  method = ''
  url = ''
  headers: Record<string, string> = {}
  withCredentials = false
  status = 0
  responseText = ''
  sent: unknown = null
  aborted = false
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor() {
    FakeXhr.last = this
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(body: unknown) {
    this.sent = body
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  respond(status: number, body: string) {
    this.status = status
    this.responseText = body
    this.onload?.()
  }
}

describe('api client upload', () => {
  const schema = z.object({ id: z.string() })
  const form = () => {
    const f = new FormData()
    f.append('file', new Blob(['x']), 'a.txt')
    return f
  }
  const setup = (token: string | null = 'tok') => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    return createApiClient({ baseUrl: 'http://api.test/', getAccessToken: () => token })
  }

  it('posts the form to baseUrl + path with Bearer and credentials, without Content-Type', () => {
    const client = setup()
    const f = form()
    void client.upload('/files', f, { schema }).catch(() => undefined)
    const xhr = FakeXhr.last
    expect(xhr.method).toBe('POST')
    expect(xhr.url).toBe('http://api.test/files')
    expect(xhr.headers).toEqual({ Authorization: 'Bearer tok' })
    expect(xhr.withCredentials).toBe(true)
    expect(xhr.sent).toBe(f)
  })

  it('omits Authorization without a token', () => {
    const client = setup(null)
    void client.upload('/files', form(), { schema }).catch(() => undefined)
    expect(FakeXhr.last.headers).toEqual({})
  })

  it('reports progress as a fraction', async () => {
    const client = setup()
    const onProgress = vi.fn()
    const promise = client.upload('/files', form(), { schema, onProgress })
    FakeXhr.last.upload.onprogress?.({ lengthComputable: true, loaded: 45, total: 100 })
    FakeXhr.last.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 })
    FakeXhr.last.respond(201, JSON.stringify({ id: 'a' }))
    await promise
    expect(onProgress.mock.calls).toEqual([[0.45], [1]])
  })

  it('parses a 2xx answer with the schema', async () => {
    const client = setup()
    const promise = client.upload('/files', form(), { schema })
    FakeXhr.last.respond(201, JSON.stringify({ id: 'a' }))
    await expect(promise).resolves.toEqual({ id: 'a' })
  })

  it('rejects with unexpected on a schema mismatch', async () => {
    const client = setup()
    const promise = client.upload('/files', form(), { schema })
    FakeXhr.last.respond(201, JSON.stringify({ nope: 1 }))
    await expect(promise).rejects.toMatchObject({ kind: 'unexpected' })
  })

  it.each([413, 415])('rejects with ApiError carrying status %i', async (status) => {
    const client = setup()
    const promise = client.upload('/files', form(), { schema })
    FakeXhr.last.respond(status, JSON.stringify({ message: 'no', code: 'X' }))
    const error = await promise.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status, code: 'X', message: 'no' })
  })

  it('maps a network failure to unavailable', async () => {
    const client = setup()
    const promise = client.upload('/files', form(), { schema })
    FakeXhr.last.onerror?.()
    await expect(promise).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('aborts the request and rejects with AbortError on signal.abort()', async () => {
    const client = setup()
    const controller = new AbortController()
    const promise = client.upload('/files', form(), { schema, signal: controller.signal })
    controller.abort()
    expect(FakeXhr.last.aborted).toBe(true)
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rejects at once when the signal is already aborted', async () => {
    const client = setup()
    const controller = new AbortController()
    controller.abort()
    await expect(client.upload('/files', form(), { schema, signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError'
    })
  })

  it('apiUrl builds an absolute address from the base', () => {
    const client = setup()
    expect(client.apiUrl('/files/1/content?token=t')).toBe('http://api.test/files/1/content?token=t')
  })
})

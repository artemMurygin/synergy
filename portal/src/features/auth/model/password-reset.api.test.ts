import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthError } from '../auth.api'
import { requestPasswordReset } from './password-reset.api'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

afterEach(() => {
  vi.unstubAllGlobals()
})

function stub(response: () => Response | Promise<Response>) {
  const fn = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(response()))
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('requestPasswordReset', () => {
  it('posts login and comment to the public endpoint without a token', async () => {
    const fn = stub(() => json({ status: 'accepted' }, 202))
    await expect(requestPasswordReset({ login: 'ivan', comment: 'забыл' })).resolves.toEqual({ status: 'accepted' })
    const [url, init] = fn.mock.calls[0]!
    expect(new URL(url).pathname).toBe('/auth/password-reset-requests')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ login: 'ivan', comment: 'забыл' })
    expect(new Headers(init.headers).has('Authorization')).toBe(false)
  })

  it.each([undefined, '', '   '])('omits an empty comment %j', async (comment) => {
    const fn = stub(() => json({ status: 'accepted' }, 202))
    await requestPasswordReset({ login: 'ivan', comment })
    expect(JSON.parse(fn.mock.calls[0]![1].body as string)).toEqual({ login: 'ivan' })
  })

  it('maps 429 to RATE_LIMITED with seconds', async () => {
    stub(() => json({ message: 'slow' }, 429, { 'Retry-After': '270' }))
    const error = await requestPasswordReset({ login: 'ivan' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AuthError)
    expect(error).toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 270 })
  })

  it('maps a network failure to UNAVAILABLE', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('network'))))
    await expect(requestPasswordReset({ login: 'ivan' })).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  })

  it('maps other failures and a malformed answer to UNEXPECTED', async () => {
    stub(() => json({ message: 'bad' }, 400))
    await expect(requestPasswordReset({ login: 'ivan' })).rejects.toMatchObject({ code: 'UNEXPECTED' })
    stub(() => json({ nope: true }, 202))
    await expect(requestPasswordReset({ login: 'ivan' })).rejects.toMatchObject({ code: 'UNEXPECTED' })
  })
})

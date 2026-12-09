/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/require-await -- test doubles: mocks and fake transports are typed loosely on purpose */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ServerHealthClient } from './server-health-client'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const response = (status: number) => ({ ok: status >= 200 && status < 300, status }) as Response

describe('ServerHealthClient', () => {
  it('requests GET <url>/health and reports ok for 2xx', async () => {
    const fetchFn = vi.fn().mockResolvedValue(response(200))
    const result = await new ServerHealthClient(fetchFn).check('https://srv.example')
    expect(result).toEqual({ ok: true })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0]![0]).toBe('https://srv.example/health')
    expect(fetchFn.mock.calls[0]![1]).toMatchObject({ method: 'GET' })
  })

  it('reports SERVER_ERROR with status for 503', async () => {
    const fetchFn = vi.fn().mockResolvedValue(response(503))
    await expect(new ServerHealthClient(fetchFn).check('https://srv.example')).resolves.toEqual({
      ok: false,
      code: 'SERVER_ERROR',
      status: 503
    })
  })

  it('reports UNREACHABLE on network error', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    await expect(new ServerHealthClient(fetchFn).check('https://srv.example')).resolves.toEqual({
      ok: false,
      code: 'UNREACHABLE'
    })
  })

  it('reports UNREACHABLE when the request does not finish within 5 seconds', async () => {
    const fetchFn = vi.fn((_url: string, init?: { signal?: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { reject(new DOMException('timeout', 'TimeoutError')) })
      })
    )
    const pending = new ServerHealthClient(fetchFn).check('https://srv.example')
    await vi.advanceTimersByTimeAsync(5000)
    await expect(pending).resolves.toEqual({ ok: false, code: 'UNREACHABLE' })
  })
})

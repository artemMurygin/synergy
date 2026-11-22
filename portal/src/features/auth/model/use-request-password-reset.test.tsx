import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useRequestPasswordReset } from './use-request-password-reset'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useRequestPasswordReset', () => {
  it('resolves with accepted', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ status: 'accepted' }, 202))))
    const { result } = renderHook(() => useRequestPasswordReset(), { wrapper })
    act(() => result.current.mutate({ login: 'ivan' }))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ status: 'accepted' })
  })

  it('exposes RATE_LIMITED with seconds', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ message: 'slow' }, 429, { 'Retry-After': '60' }))))
    const { result } = renderHook(() => useRequestPasswordReset(), { wrapper })
    act(() => result.current.mutate({ login: 'ivan', comment: 'x' }))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 60 })
  })
})

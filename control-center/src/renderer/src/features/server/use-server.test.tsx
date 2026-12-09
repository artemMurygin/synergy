import { QueryClient } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createWrapper } from '../auth/auth-test-utils'
import { installServerBridgeMock } from './server-test-utils'
import { serverQueryOptions } from './server.api'
import { useServer } from './use-server'

describe('serverQueryOptions', () => {
  it('uses the [server] key and getServer', async () => {
    const mock = installServerBridgeMock('http://a')
    const options = serverQueryOptions()
    expect(options.queryKey).toEqual(['server'])
    await expect((options.queryFn as () => Promise<unknown>)()).resolves.toEqual({ url: 'http://a', isDefault: true })
    expect(mock.getServer).toHaveBeenCalled()
  })
})

describe('useServer', () => {
  it('exposes the current server', async () => {
    installServerBridgeMock('http://a', false)
    const { result } = renderHook(() => useServer(), { wrapper: createWrapper() })
    await waitFor(() => { expect(result.current.server).toEqual({ url: 'http://a', isDefault: false }) })
  })

  it('change success invalidates [server]', async () => {
    const mock = installServerBridgeMock('http://a')
    mock.changeServer.mockResolvedValue({ ok: true, url: 'http://b', changed: true })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useServer(), { wrapper: createWrapper(client) })
    await waitFor(() => { expect(result.current.server?.url).toBe('http://a') })
    mock.getServer.mockResolvedValue({ url: 'http://b', isDefault: false })
    let res
    await act(async () => { res = await result.current.change('http://b') })
    expect(res).toEqual({ ok: true, url: 'http://b', changed: true })
    expect(mock.changeServer).toHaveBeenCalledWith('http://b')
    await waitFor(() => { expect(result.current.server?.url).toBe('http://b') })
    expect(result.current.errorCode).toBeUndefined()
  })

  it('change failure exposes the error code and status and does not refetch', async () => {
    const mock = installServerBridgeMock('http://a')
    mock.changeServer.mockResolvedValue({ ok: false, code: 'SERVER_ERROR', status: 503 })
    const { result } = renderHook(() => useServer(), { wrapper: createWrapper() })
    await waitFor(() => { expect(result.current.server).toBeDefined() })
    await act(async () => { await result.current.change('http://b') })
    expect(result.current.errorCode).toBe('SERVER_ERROR')
    expect(result.current.errorStatus).toBe(503)
    expect(mock.getServer).toHaveBeenCalledTimes(1)
    act(() => { result.current.clearError() })
    expect(result.current.errorCode).toBeUndefined()
  })

  it('reset calls the bridge and invalidates [server]', async () => {
    const mock = installServerBridgeMock('http://a', false)
    mock.resetServer.mockResolvedValue({ ok: true, url: 'https://def', changed: true })
    const { result } = renderHook(() => useServer(), { wrapper: createWrapper() })
    await waitFor(() => { expect(result.current.server).toBeDefined() })
    mock.getServer.mockResolvedValue({ url: 'https://def', isDefault: true })
    await act(async () => { await result.current.reset() })
    expect(mock.resetServer).toHaveBeenCalled()
    await waitFor(() => { expect(result.current.server?.isDefault).toBe(true) })
  })
})

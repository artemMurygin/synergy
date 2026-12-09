import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { installUpdateBridgeMock } from './update-test-utils'
import { useUpdateState } from './use-update-state'

afterEach(cleanup)

describe('useUpdateState', () => {
  it('starts as idle and reads getState on mount', async () => {
    installUpdateBridgeMock({ status: 'available', version: '0.1.7', currentVersion: '0.1.6' })
    const { result } = renderHook(() => useUpdateState())
    expect(result.current).toEqual({ status: 'idle' })
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'available', version: '0.1.7', currentVersion: '0.1.6' })
    })
  })

  it('updates on onStateChanged', async () => {
    const mock = installUpdateBridgeMock()
    const { result } = renderHook(() => useUpdateState())
    await waitFor(() => { expect(mock.bridge.getState).toHaveBeenCalled() })
    act(() => {
      mock.emit({ status: 'downloading', version: '0.1.7', percent: 34, transferred: 29, total: 85 })
    })
    expect(result.current).toMatchObject({ status: 'downloading', percent: 34 })
  })

  it('does not overwrite a pushed state with a late getState result', async () => {
    const mock = installUpdateBridgeMock()
    let resolve: (s: never) => void = () => undefined
    mock.bridge.getState.mockReturnValue(new Promise((r) => { resolve = r as (s: never) => void }))
    const { result } = renderHook(() => useUpdateState())
    act(() => { mock.emit({ status: 'failed', version: '0.1.7' }) })
    await act(async () => { resolve({ status: 'idle' } as never); await Promise.resolve() })
    expect(result.current).toEqual({ status: 'failed', version: '0.1.7' })
  })

  it('unsubscribes on unmount', async () => {
    const mock = installUpdateBridgeMock()
    const { unmount } = renderHook(() => useUpdateState())
    expect(mock.listenerCount()).toBe(1)
    unmount()
    expect(mock.listenerCount()).toBe(0)
  })
})

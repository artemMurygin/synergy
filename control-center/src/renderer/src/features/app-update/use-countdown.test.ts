import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCountdown } from './use-countdown'

const NOW = new Date('2026-12-09T10:00:00.000Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useCountdown', () => {
  it('returns whole seconds until restartAt', () => {
    const { result } = renderHook(() => useCountdown(NOW + 5000))
    expect(result.current).toBe(5)
  })

  it('rounds partial seconds up', () => {
    const { result } = renderHook(() => useCountdown(NOW + 4200))
    expect(result.current).toBe(5)
  })

  it('ticks once per second', () => {
    const { result } = renderHook(() => useCountdown(NOW + 5000))
    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current).toBe(4)
    act(() => { vi.advanceTimersByTime(2000) })
    expect(result.current).toBe(2)
  })

  it('never goes below 0', () => {
    const { result } = renderHook(() => useCountdown(NOW + 2000))
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(result.current).toBe(0)
  })

  it('is 0 when restartAt is already in the past', () => {
    const { result } = renderHook(() => useCountdown(NOW - 3000))
    expect(result.current).toBe(0)
  })

  it('stops ticking on unmount', () => {
    const { unmount } = renderHook(() => useCountdown(NOW + 5000))
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

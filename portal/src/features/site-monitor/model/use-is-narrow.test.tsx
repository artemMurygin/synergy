import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useIsNarrow } from './use-is-narrow'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function stubMatchMedia(initial: boolean) {
  let matches = initial
  const listeners = new Set<() => void>()
  const query = vi.fn((q: string) => ({
    media: q,
    get matches() {
      return matches
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn)
  }))
  vi.stubGlobal('matchMedia', query)
  return {
    query,
    listeners,
    set(next: boolean) {
      matches = next
      listeners.forEach((fn) => fn())
    }
  }
}

describe('useIsNarrow', () => {
  it('is false without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(renderHook(() => useIsNarrow()).result.current).toBe(false)
  })

  it('asks for the 639.98px media query and returns its state', () => {
    const mm = stubMatchMedia(true)
    expect(renderHook(() => useIsNarrow()).result.current).toBe(true)
    expect(mm.query).toHaveBeenCalledWith('(max-width: 639.98px)')
  })

  it('follows changes and unsubscribes on unmount', () => {
    const mm = stubMatchMedia(false)
    const { result, unmount } = renderHook(() => useIsNarrow())
    expect(result.current).toBe(false)
    act(() => mm.set(true))
    expect(result.current).toBe(true)
    unmount()
    expect(mm.listeners.size).toBe(0)
  })
})

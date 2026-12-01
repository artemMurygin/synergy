import { act, render, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { CatalogOffersProvider, useCatalogOffers } from './use-catalog-offers'
import { CatalogOffersError, type CatalogOffers, type CatalogOffersPort } from './types'

function offersOf(sourceId: string): CatalogOffers {
  return { sourceId, kind: 'program', title: sourceId, priceRange: null, offers: [], documents: [] }
}

type Call = { id: string; signal: AbortSignal; resolve: (o: CatalogOffers) => void; reject: (e: unknown) => void }

function makePort() {
  const calls: Call[] = []
  const port: CatalogOffersPort = {
    load: (id, { signal }) =>
      new Promise<CatalogOffers>((resolve, reject) => {
        calls.push({ id, signal, resolve, reject })
      }),
  }
  return { port, calls }
}

function wrapperFor(port: CatalogOffersPort) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <CatalogOffersProvider port={port}>{children}</CatalogOffersProvider>
  }
}

describe('useCatalogOffers', () => {
  it('is idle and does not request until enabled', () => {
    const { port, calls } = makePort()
    const { result } = renderHook(() => useCatalogOffers('ПРГ-0160', false), { wrapper: wrapperFor(port) })
    expect(result.current.status).toBe('idle')
    expect(calls).toHaveLength(0)
  })

  it('loads on enable and becomes ready', async () => {
    const { port, calls } = makePort()
    const { result } = renderHook(() => useCatalogOffers('ПРГ-0160', true), { wrapper: wrapperFor(port) })
    expect(result.current.status).toBe('loading')
    await act(async () => {
      calls[0]?.resolve(offersOf('ПРГ-0160'))
      await Promise.resolve()
    })
    expect(result.current.status).toBe('ready')
    expect(result.current.offers?.sourceId).toBe('ПРГ-0160')
  })

  it('serves the memory without a second request on reopen', async () => {
    const { port, calls } = makePort()
    const { result, rerender } = renderHook(({ on }) => useCatalogOffers('ПРГ-0160', on), {
      wrapper: wrapperFor(port),
      initialProps: { on: true },
    })
    await act(async () => {
      calls[0]?.resolve(offersOf('ПРГ-0160'))
      await Promise.resolve()
    })
    rerender({ on: false })
    expect(result.current.status).toBe('ready')
    rerender({ on: true })
    expect(result.current.status).toBe('ready')
    expect(calls).toHaveLength(1)
  })

  it('shares one request for the same id between consumers', async () => {
    const { port, calls } = makePort()
    const seen: string[] = []
    function Probe() {
      seen.push(useCatalogOffers('ПРГ-0160', true).status)
      return null
    }
    render(
      <CatalogOffersProvider port={port}>
        <Probe />
        <Probe />
      </CatalogOffersProvider>,
    )
    expect(calls).toHaveLength(1)
    await act(async () => {
      calls[0]?.resolve(offersOf('ПРГ-0160'))
      await Promise.resolve()
    })
    expect(seen.at(-1)).toBe('ready')
  })

  it('does not remember an error and retries', async () => {
    const { port, calls } = makePort()
    const { result } = renderHook(() => useCatalogOffers('ПРГ-0160', true), { wrapper: wrapperFor(port) })
    await act(async () => {
      calls[0]?.reject(new CatalogOffersError('boom'))
      await Promise.resolve()
    })
    expect(result.current.status).toBe('error')
    act(() => {
      result.current.retry()
    })
    await waitFor(() => {
      expect(calls).toHaveLength(2)
    })
    expect(result.current.status).toBe('loading')
    await act(async () => {
      calls[1]?.resolve(offersOf('ПРГ-0160'))
      await Promise.resolve()
    })
    expect(result.current.status).toBe('ready')
  })

  it('aborts the request when the consumer goes away', () => {
    const { port, calls } = makePort()
    const { unmount } = renderHook(() => useCatalogOffers('ПРГ-0160', true), { wrapper: wrapperFor(port) })
    expect(calls[0]?.signal.aborted).toBe(false)
    unmount()
    expect(calls[0]?.signal.aborted).toBe(true)
  })

  it('does not abort while another consumer still waits', () => {
    const { port, calls } = makePort()
    function Probe() {
      useCatalogOffers('ПРГ-0160', true)
      return null
    }
    const first = render(
      <CatalogOffersProvider port={port}>
        <Probe />
        <Probe />
      </CatalogOffersProvider>,
    )
    expect(calls).toHaveLength(1)
    first.rerender(
      <CatalogOffersProvider port={port}>
        <Probe />
      </CatalogOffersProvider>,
    )
    expect(calls[0]?.signal.aborted).toBe(false)
  })

  it('requests again after an abort', async () => {
    const { port, calls } = makePort()
    const { unmount } = renderHook(() => useCatalogOffers('ПРГ-0160', true), { wrapper: wrapperFor(port) })
    unmount()
    const again = renderHook(() => useCatalogOffers('ПРГ-0160', true), { wrapper: wrapperFor(port) })
    expect(calls).toHaveLength(2)
    await act(async () => {
      calls[1]?.resolve(offersOf('ПРГ-0160'))
      await Promise.resolve()
    })
    expect(again.result.current.status).toBe('ready')
  })

  it('is idle without a provider or id', () => {
    const noProvider = renderHook(() => useCatalogOffers('ПРГ-0160', true))
    expect(noProvider.result.current.status).toBe('idle')
    const { port, calls } = makePort()
    const noId = renderHook(() => useCatalogOffers(null, true), { wrapper: wrapperFor(port) })
    expect(noId.result.current.status).toBe('idle')
    expect(calls).toHaveLength(0)
  })

  it('ignores an abort error of a request the consumer cancelled', async () => {
    const { port, calls } = makePort()
    const spy = vi.fn()
    const { unmount } = renderHook(
      () => {
        const r = useCatalogOffers('ПРГ-0160', true)
        spy(r.status)
        return r
      },
      { wrapper: wrapperFor(port) },
    )
    unmount()
    await act(async () => {
      calls[0]?.reject(new DOMException('Aborted', 'AbortError'))
      await Promise.resolve()
    })
    expect(spy).not.toHaveBeenCalledWith('error')
  })
})

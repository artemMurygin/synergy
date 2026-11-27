import { QueryClient } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryWrapper } from '@/test/helpers'
import * as api from './site-monitor.api'
import { changeCardFixture } from './site-monitor.fixtures'
import type { BlockShot, ChangeCard } from './site-monitor.schema'
import { cardQuery } from './site-monitor.queries'
import { useFreshShot, type ShotRef } from './use-fresh-shot'

vi.mock('./site-monitor.api')

const NOW = new Date('2026-11-26T12:00:00.000Z')
const DATE = '2026-11-26'
const REF: ShotRef = { blockKey: 'changed:0', side: 'new' }
const iso = (offsetSeconds: number) => new Date(NOW.getTime() + offsetSeconds * 1000).toISOString()

function cardWithShot(shot: BlockShot): ChangeCard {
  const card = changeCardFixture()
  return { ...card, blocks: card.blocks.map((b) => ({ ...b, shots: { old: null, new: shot } })) }
}

function setup(cached: ChangeCard) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(cardQuery(DATE, 'card-1').queryKey, cached)
  const view = renderHook(() => useFreshShot(DATE, 'card-1'), { wrapper: queryWrapper(client) })
  return { client, ...view }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('useFreshShot.ensureFresh', () => {
  it('keeps a shot that has more than 60 s left and does not reload the card', async () => {
    const shot = { url: '/site-monitor/shots/a', expiresAt: iso(120) }
    const { result } = setup(cardWithShot(shot))
    await expect(result.current.ensureFresh(shot, REF)).resolves.toEqual(shot)
    expect(api.getCard).not.toHaveBeenCalled()
  })

  it('reloads the card when less than 60 s are left and returns the shot from the fresh card', async () => {
    const stale = { url: '/site-monitor/shots/a', expiresAt: iso(30) }
    const fresh = { url: '/site-monitor/shots/b', expiresAt: iso(3600) }
    vi.mocked(api.getCard).mockResolvedValue(cardWithShot(fresh))
    const { result, client } = setup(cardWithShot(stale))
    await expect(result.current.ensureFresh(stale, REF)).resolves.toEqual(fresh)
    expect(api.getCard).toHaveBeenCalledTimes(1)
    expect(api.getCard).toHaveBeenCalledWith(DATE, 'card-1')
    expect((client.getQueryData(cardQuery(DATE, 'card-1').queryKey) as ChangeCard).blocks[0]?.shots.new).toEqual(fresh)
  })

  it('returns unavailable and null shots untouched', async () => {
    const { result } = setup(changeCardFixture())
    await expect(result.current.ensureFresh(null, REF)).resolves.toBeNull()
    await expect(result.current.ensureFresh({ unavailable: 'expired' }, REF)).resolves.toEqual({ unavailable: 'expired' })
    expect(api.getCard).not.toHaveBeenCalled()
  })

  it('falls back to the given shot when the block is gone from the fresh card', async () => {
    const stale = { url: '/site-monitor/shots/a', expiresAt: iso(10) }
    vi.mocked(api.getCard).mockResolvedValue(changeCardFixture({ blocks: [] }))
    const { result } = setup(cardWithShot(stale))
    await expect(result.current.ensureFresh(stale, REF)).resolves.toEqual(stale)
  })
})

describe('useFreshShot.refresh', () => {
  it('reloads the card once, a second failure in a row does nothing', async () => {
    vi.mocked(api.getCard).mockResolvedValue(cardWithShot({ url: '/site-monitor/shots/b', expiresAt: iso(3600) }))
    const { result } = setup(cardWithShot({ url: '/site-monitor/shots/a', expiresAt: iso(3600) }))
    await expect(result.current.refresh()).resolves.toBe(true)
    await expect(result.current.refresh()).resolves.toBe(false)
    expect(api.getCard).toHaveBeenCalledTimes(1)
  })

  it('allows a new retry after an image loaded', async () => {
    vi.mocked(api.getCard).mockResolvedValue(cardWithShot({ url: '/site-monitor/shots/b', expiresAt: iso(3600) }))
    const { result } = setup(cardWithShot({ url: '/site-monitor/shots/a', expiresAt: iso(3600) }))
    await result.current.refresh()
    result.current.markLoaded()
    await expect(result.current.refresh()).resolves.toBe(true)
    expect(api.getCard).toHaveBeenCalledTimes(2)
  })
})

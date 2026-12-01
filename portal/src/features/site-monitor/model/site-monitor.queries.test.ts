import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import * as api from './site-monitor.api'
import { SITE_MONITOR_CARD_NOT_FOUND } from './site-monitor.errors'
import { cardsPageFixture, changeCardFixture, reportOverviewFixture, runsPageFixture } from './site-monitor.fixtures'
import {
  cardQuery,
  cardsInfiniteQuery,
  pagesAddedQuery,
  pagesRemovedQuery,
  reliabilityQuery,
  reportQuery,
  runsInfiniteQuery
} from './site-monitor.queries'

vi.mock('./site-monitor.api')

const MIN = 60_000
const next = (query: ReturnType<typeof cardsInfiniteQuery>, last: ReturnType<typeof cardsPageFixture>) =>
  query.getNextPageParam(last, [last], 1, [1])

beforeEach(() => vi.resetAllMocks())

describe('runsInfiniteQuery', () => {
  it('first page has no cursor, next page uses nextBefore, end gives undefined', async () => {
    vi.mocked(api.getRuns).mockResolvedValue(runsPageFixture({ nextBefore: '2026-11-20' }))
    const q = runsInfiniteQuery()
    const client = new QueryClient()
    const data = await client.fetchInfiniteQuery(q)
    expect(api.getRuns).toHaveBeenCalledWith(expect.objectContaining({ before: null }))
    expect(data.pages).toHaveLength(1)
    expect(q.getNextPageParam(runsPageFixture({ nextBefore: '2026-11-20' }), [], null, [])).toBe('2026-11-20')
    expect(q.getNextPageParam(runsPageFixture({ nextBefore: null }), [], null, [])).toBeUndefined()
    expect(q.staleTime).toBe(5 * MIN)
  })
})

describe('reportQuery', () => {
  it('key includes the date, latest is allowed, staleTime 5 min', async () => {
    vi.mocked(api.getReport).mockResolvedValue(reportOverviewFixture())
    expect(reportQuery('2026-11-26').queryKey).not.toEqual(reportQuery('latest').queryKey)
    expect(reportQuery('latest').staleTime).toBe(5 * MIN)
    await new QueryClient().fetchQuery(reportQuery('latest'))
    expect(api.getReport).toHaveBeenCalledWith('latest')
  })
})

describe('cardsInfiniteQuery', () => {
  const filters = { tags: ['новый контент'], substantive: true, section: '/about', q: 'цена' }

  it('key includes date and filters', () => {
    const a = cardsInfiniteQuery('2026-11-26', filters).queryKey
    expect(a).not.toEqual(cardsInfiniteQuery('2026-11-25', filters).queryKey)
    expect(a).not.toEqual(cardsInfiniteQuery('2026-11-26', { ...filters, q: 'other' }).queryKey)
    expect(a).not.toEqual(cardsInfiniteQuery('2026-11-26', { ...filters, tags: [] }).queryKey)
  })

  it('requests page 1 with pageSize 50 and the filters', async () => {
    vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture())
    await new QueryClient().fetchInfiniteQuery(cardsInfiniteQuery('2026-11-26', filters))
    expect(api.getCards).toHaveBeenCalledWith('2026-11-26', { ...filters, page: 1, pageSize: 50 })
  })

  it('next page exists while page*pageSize < total', () => {
    const q = cardsInfiniteQuery('2026-11-26', {})
    expect(next(q, cardsPageFixture({ page: 1, pageSize: 50, total: 120 }))).toBe(2)
    expect(next(q, cardsPageFixture({ page: 2, pageSize: 50, total: 120 }))).toBe(3)
    expect(next(q, cardsPageFixture({ page: 3, pageSize: 50, total: 120 }))).toBeUndefined()
    expect(next(q, cardsPageFixture({ page: 1, pageSize: 50, total: 50 }))).toBeUndefined()
    expect(q.staleTime).toBe(5 * MIN)
  })
})

describe('cardQuery', () => {
  it('staleTime is 50 minutes and key includes date and card', () => {
    const q = cardQuery('2026-11-26', 'card-1')
    expect(q.staleTime).toBe(50 * MIN)
    expect(q.queryKey).not.toEqual(cardQuery('2026-11-26', 'card-2').queryKey)
    expect(q.queryKey).not.toEqual(cardQuery('2026-11-25', 'card-1').queryKey)
  })

  it('loads the card by date and id', async () => {
    vi.mocked(api.getCard).mockResolvedValue(changeCardFixture())
    await new QueryClient().fetchQuery(cardQuery('2026-11-26', 'card-1'))
    expect(api.getCard).toHaveBeenCalledWith('2026-11-26', 'card-1')
  })

  it('does not retry 404 and 403, retries others up to twice', () => {
    const retry = cardQuery('d', 'c').retry as (count: number, error: unknown) => boolean
    expect(retry(0, new ApiError('not_found', 'x', 404, SITE_MONITOR_CARD_NOT_FOUND))).toBe(false)
    expect(retry(0, new ApiError('forbidden', 'x', 403, null))).toBe(false)
    expect(retry(0, new ApiError('unavailable', 'x', null, null))).toBe(true)
    expect(retry(2, new ApiError('unavailable', 'x', null, null))).toBe(false)
  })
})

describe('added, removed, reliability queries', () => {
  it('keys include date and filters, staleTime 5 min, no retry on 404', () => {
    const added = pagesAddedQuery('2026-11-26', { section: '/a', q: 'x' })
    expect(added.queryKey).not.toEqual(pagesAddedQuery('2026-11-26', { section: '/b', q: 'x' }).queryKey)
    expect(added.queryKey).not.toEqual(pagesAddedQuery('2026-11-25', { section: '/a', q: 'x' }).queryKey)
    const removed = pagesRemovedQuery('2026-11-26', { reason: 'http_404' })
    expect(removed.queryKey).not.toEqual(pagesRemovedQuery('2026-11-26', { reason: 'http_410' }).queryKey)
    const rel = reliabilityQuery('2026-11-26')
    for (const q of [added, removed, rel]) {
      expect(q.staleTime).toBe(5 * MIN)
      const retry = q.retry as (count: number, error: unknown) => boolean
      expect(retry(0, new ApiError('not_found', 'x', 404, null))).toBe(false)
    }
  })

  it('call the api with date and filters', async () => {
    vi.mocked(api.getPagesAdded).mockResolvedValue({ items: [], sections: [] })
    vi.mocked(api.getPagesRemoved).mockResolvedValue({ items: [], sections: [], reasons: [] })
    vi.mocked(api.getReliability).mockResolvedValue({
      notDownloaded: [],
      doubtful: [],
      sharedFiltered: { appeared: 0, disappeared: 0, pagesTotal: 0 },
      ignoredByRules: 0,
      descriptions: { model: 0, template: 0, none: 0 }
    })
    const client = new QueryClient()
    await client.fetchQuery(pagesAddedQuery('d', { section: '/a' }))
    await client.fetchQuery(pagesRemovedQuery('d', { reason: 'http_404' }))
    await client.fetchQuery(reliabilityQuery('d'))
    expect(api.getPagesAdded).toHaveBeenCalledWith('d', { section: '/a' })
    expect(api.getPagesRemoved).toHaveBeenCalledWith('d', { reason: 'http_404' })
    expect(api.getReliability).toHaveBeenCalledWith('d')
  })
})

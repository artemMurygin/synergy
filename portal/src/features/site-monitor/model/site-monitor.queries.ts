import { infiniteQueryOptions, keepPreviousData, queryOptions } from '@tanstack/react-query'
import {
  getCard,
  getCards,
  getPagesAdded,
  getPagesRemoved,
  getReliability,
  getReport,
  getRuns,
  type AddedFilters,
  type CardsFilters,
  type RemovedFilters
} from './site-monitor.api'
import { shouldRetrySiteMonitor } from './site-monitor.errors'

export const SITE_MONITOR_KEY = ['site-monitor'] as const

export const CARDS_PAGE_SIZE = 50
const MINUTE = 60_000
const LIST_STALE_TIME = 5 * MINUTE
/** Signed shot links live an hour, so a card stays fresh a little shorter. */
const CARD_STALE_TIME = 50 * MINUTE

const common = { retry: shouldRetrySiteMonitor } as const

export type CardsQueryFilters = Omit<CardsFilters, 'page' | 'pageSize'>

export function runsInfiniteQuery() {
  return infiniteQueryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'runs'],
    queryFn: ({ pageParam }) => getRuns({ before: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    staleTime: LIST_STALE_TIME,
    ...common
  })
}

export function reportQuery(date: string | 'latest') {
  return queryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'report', date],
    queryFn: () => getReport(date),
    staleTime: LIST_STALE_TIME,
    ...common
  })
}

export function cardsInfiniteQuery(date: string, filters: CardsQueryFilters) {
  return infiniteQueryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'cards', date, filters],
    queryFn: ({ pageParam }) => getCards(date, { ...filters, page: pageParam, pageSize: CARDS_PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    staleTime: LIST_STALE_TIME,
    ...common
  })
}

export function cardQuery(date: string, cardId: string) {
  return queryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'card', date, cardId],
    queryFn: () => getCard(date, cardId),
    staleTime: CARD_STALE_TIME,
    ...common
  })
}

export function pagesAddedQuery(date: string, filters: AddedFilters) {
  return queryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'pages-added', date, filters],
    queryFn: () => getPagesAdded(date, filters),
    placeholderData: keepPreviousData,
    staleTime: LIST_STALE_TIME,
    ...common
  })
}

export function pagesRemovedQuery(date: string, filters: RemovedFilters) {
  return queryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'pages-removed', date, filters],
    queryFn: () => getPagesRemoved(date, filters),
    placeholderData: keepPreviousData,
    staleTime: LIST_STALE_TIME,
    ...common
  })
}

export function reliabilityQuery(date: string) {
  return queryOptions({
    queryKey: [...SITE_MONITOR_KEY, 'reliability', date],
    queryFn: () => getReliability(date),
    staleTime: LIST_STALE_TIME,
    ...common
  })
}

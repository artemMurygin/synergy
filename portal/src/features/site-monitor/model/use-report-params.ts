import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { reportTabSchema, type ReportParams, type ReportTab } from './site-monitor.schema'

export const MIN_QUERY_LENGTH = 2
const DEFAULT_TAB: ReportTab = 'changed'

const nonEmpty = z.string().min(1)
const searchTextSchema = z.string().min(MIN_QUERY_LENGTH)

function parse(search: URLSearchParams): ReportParams {
  const tab = reportTabSchema.safeParse(search.get('tab'))
  return {
    tab: tab.success ? tab.data : DEFAULT_TAB,
    tags: search.getAll('tags').filter((tag) => nonEmpty.safeParse(tag).success),
    substantive: search.get('substantive') === '1',
    section: nonEmpty.nullable().catch(null).parse(search.get('section')),
    q: searchTextSchema.catch('').parse(search.get('q') ?? ''),
    reason: nonEmpty.nullable().catch(null).parse(search.get('reason')),
    card: nonEmpty.nullable().catch(null).parse(search.get('card'))
  }
}

function write(params: ReportParams, base: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(base)
  for (const key of ['tab', 'tags', 'substantive', 'section', 'q', 'reason', 'card']) next.delete(key)
  if (params.tab !== DEFAULT_TAB) next.set('tab', params.tab)
  for (const tag of params.tags) if (tag) next.append('tags', tag)
  if (params.substantive) next.set('substantive', '1')
  if (params.section) next.set('section', params.section)
  if (params.q.length >= MIN_QUERY_LENGTH) next.set('q', params.q)
  if (params.reason) next.set('reason', params.reason)
  if (params.card) next.set('card', params.card)
  return next
}

export type ReportParamsPatch = Partial<Omit<ReportParams, 'tab'>>

export interface UseReportParams {
  params: ReportParams
  /** Filter change: replaces the history entry and closes the open card unless `card` is part of the patch. */
  setParams: (patch: ReportParamsPatch) => void
  resetFilters: () => void
  /** Tab change: a new history entry; filters of the other tab are dropped. */
  setTab: (tab: ReportTab) => void
}

/** The report state (tab, filters, open card) lives in the address; unknown values are dropped on read. */
export function useReportParams(): UseReportParams {
  const [search, setSearch] = useSearchParams()
  const searchString = search.toString()
  const params = useMemo(() => parse(new URLSearchParams(searchString)), [searchString])

  const setParams = useCallback(
    (patch: ReportParamsPatch) => {
      const current = parse(new URLSearchParams(searchString))
      const merged: ReportParams = { ...current, card: null, ...patch }
      setSearch(write(merged, new URLSearchParams(searchString)), { replace: true })
    },
    [searchString, setSearch]
  )

  const reset = useCallback(
    (tab: ReportTab, replace: boolean) => {
      const empty: ReportParams = { tab, tags: [], substantive: false, section: null, q: '', reason: null, card: null }
      setSearch(write(empty, new URLSearchParams(searchString)), { replace })
    },
    [searchString, setSearch]
  )

  const resetFilters = useCallback(() => reset(parse(new URLSearchParams(searchString)).tab, true), [reset, searchString])
  const setTab = useCallback((tab: ReportTab) => reset(tab, false), [reset])

  return { params, setParams, resetFilters, setTab }
}

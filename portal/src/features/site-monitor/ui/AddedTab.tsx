import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { ADDED_CAPTION, ADDED_EMPTY_TITLE, filterSearchLabel, filterSectionLabel } from '../model/site-monitor.labels'
import { pagesAddedQuery } from '../model/site-monitor.queries'
import { useIsNarrow } from '../model/use-is-narrow'
import { useReportParams } from '../model/use-report-params'
import { PageMobileFilters } from './MobileFilters'
import { ConnectionBanner } from './ConnectionBanner'
import { PageFilters } from './PageFilters'
import { PageGroupList } from './PageGroupList'
import { ReportState } from './ReportState'

/** The "Новые" tab (frames Jtmo0, CxM0D): pages that were not in the previous snapshot, grouped by section. */
export function AddedTab({ date, reportOffline }: { date: string; reportOffline: boolean }) {
  const { params, setParams, resetFilters } = useReportParams()
  const narrow = useIsNarrow()
  const filters = useMemo(() => ({ section: params.section, q: params.q }), [params.section, params.q])
  const query = useQuery(pagesAddedQuery(date, filters))

  if (query.isError && !query.data) return <ReportState kind="error" onRetry={() => void query.refetch()} />
  if (!query.data) return <ReportState kind="loading" />

  const { items, sections } = query.data
  const filtered = params.section !== null || params.q !== ''
  const active = [...(params.section ? [filterSectionLabel(params.section)] : []), ...(params.q ? [filterSearchLabel(params.q)] : [])]

  return (
    <div className="flex flex-col gap-5">
      {query.isError && !reportOffline && <ConnectionBanner loadedAt={new Date(query.dataUpdatedAt)} onRetry={() => void query.refetch()} />}
      <p className="text-sm leading-normal text-ink-60">{ADDED_CAPTION}</p>
      {narrow ? (
        <PageMobileFilters sections={sections} section={params.section} q={params.q} searchLabel="Поиск по страницам" onChange={setParams} />
      ) : (
        <PageFilters sections={sections} section={params.section} q={params.q} onChange={setParams} />
      )}
      {items.length === 0 ? (
        <ReportState kind={filtered ? 'filtered' : 'empty'} date={date} title={ADDED_EMPTY_TITLE} filters={active} onReset={resetFilters} />
      ) : (
        <PageGroupList items={items} variant="added" />
      )}
    </div>
  )
}

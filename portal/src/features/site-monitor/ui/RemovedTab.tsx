import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { ChipRadioGroup } from '@/components/ui/chip-radio-group'
import { cn } from '@/lib/utils'
import {
  REASON_ALL_LABEL,
  REASON_FILTER_LABEL,
  REMOVED_CAPTION,
  REMOVED_EMPTY_TITLE,
  filterReasonLabel,
  filterSearchLabel,
  filterSectionLabel,
  formatNumber,
  removalReasonLabel
} from '../model/site-monitor.labels'
import { pagesRemovedQuery } from '../model/site-monitor.queries'
import { useIsNarrow } from '../model/use-is-narrow'
import { useReportParams } from '../model/use-report-params'
import { PageMobileFilters } from './MobileFilters'
import { ConnectionBanner } from './ConnectionBanner'
import { PageFilters } from './PageFilters'
import { PageGroupList } from './PageGroupList'
import { ReportState } from './ReportState'

const isHttpReason = (reason: string): boolean => reason.startsWith('http_')

/** The "Удалённые" tab (frame slwQt): grouped like the new ones, with the reason as text and a reason filter. */
export function RemovedTab({ date, reportOffline }: { date: string; reportOffline: boolean }) {
  const { params, setParams, resetFilters } = useReportParams()
  const narrow = useIsNarrow()
  const filters = useMemo(() => ({ section: params.section, q: params.q, reason: params.reason }), [params.section, params.q, params.reason])
  const query = useQuery(pagesRemovedQuery(date, filters))

  if (query.isError && !query.data) return <ReportState kind="error" onRetry={() => void query.refetch()} />
  if (!query.data) return <ReportState kind="loading" />

  const { items, sections, reasons } = query.data
  const filtered = params.section !== null || params.q !== '' || params.reason !== null
  const active = [
    ...(params.reason ? [filterReasonLabel(params.reason)] : []),
    ...(params.section ? [filterSectionLabel(params.section)] : []),
    ...(params.q ? [filterSearchLabel(params.q)] : [])
  ]
  const total = reasons.reduce((sum, r) => sum + r.count, 0)
  const options = [
    { value: '', label: `${REASON_ALL_LABEL} ${formatNumber(total)}` },
    ...reasons.map((r) => ({ value: r.reason, label: `${removalReasonLabel(r.reason)} ${formatNumber(r.count)}` }))
  ]

  return (
    <div className="flex flex-col gap-5">
      {query.isError && !reportOffline && <ConnectionBanner loadedAt={new Date(query.dataUpdatedAt)} onRetry={() => void query.refetch()} />}
      <p className="text-sm leading-normal text-ink-60">{REMOVED_CAPTION}</p>
      {narrow ? (
        <PageMobileFilters
          sections={sections}
          section={params.section}
          q={params.q}
          searchLabel="Поиск по страницам"
          reason={{ value: params.reason, options }}
          onChange={setParams}
        />
      ) : (
              <PageFilters sections={sections} section={params.section} q={params.q} onChange={setParams}>
          {reasons.length > 0 && (
            <ChipRadioGroup
              name="removal-reason"
              label={REASON_FILTER_LABEL}
              options={options}
              value={params.reason ?? ''}
              onChange={(value) => setParams({ reason: value === '' ? null : value })}
              className="flex-wrap"
            />
          )}
        </PageFilters>
      )}
      {items.length === 0 ? (
        <ReportState kind={filtered ? 'filtered' : 'empty'} date={date} title={REMOVED_EMPTY_TITLE} filters={active} onReset={resetFilters} />
      ) : (
        <PageGroupList
          items={items}
          variant="removed"
          renderTrailing={(item) => (
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs leading-3.5 font-semibold',
                isHttpReason(item.reason) ? 'bg-brand-red-soft text-brand-red' : 'bg-warning-soft text-warning'
              )}
            >
              <span aria-hidden="true" className="size-[7px] rounded-full bg-current" />
              {removalReasonLabel(item.reason)}
            </span>
          )}
        />
      )}
    </div>
  )
}

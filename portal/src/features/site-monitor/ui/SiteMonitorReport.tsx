import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { isSiteMonitorForbidden, isSiteMonitorNotFound } from '../model/site-monitor.errors'
import { reportQuery, SITE_MONITOR_KEY } from '../model/site-monitor.queries'
import type { ReportTab } from '../model/site-monitor.schema'
import { useIsNarrow } from '../model/use-is-narrow'
import { useReportParams } from '../model/use-report-params'
import { AddedTab } from './AddedTab'
import { ChangeCardDetails } from './ChangeCardDetails'
import { ChangedTab } from './ChangedTab'
import { ConnectionBanner } from './ConnectionBanner'
import { DayPicker } from './DayPicker'
import { NoAccess } from './NoAccess'
import { ReliabilityTab } from './ReliabilityTab'
import { RemovedTab } from './RemovedTab'
import { ReportHeader } from './ReportHeader'
import { ReportState } from './ReportState'
import { ReportTabs } from './ReportTabs'

export interface SiteMonitorReportProps {
  /** report day `YYYY-MM-DD` from the address; null means "the latest report" */
  date: string | null
}

const DATE_FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/

function isValidDate(value: string): boolean {
  const match = DATE_FORMAT.exec(value)
  if (!match) return false
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const parsed = new Date(Date.UTC(y, m - 1, d))
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d
}

const TAB_HEADS: Record<ReportTab, { title: string; caption: string }> = {
  changed: {
    title: 'Изменённые страницы',
    caption: 'Сначала содержательные правки, затем исправления ссылок и технические. Внутри — по числу страниц и объёму изменения.'
  },
  added: { title: 'Новые страницы', caption: 'Страницы, которых не было в прошлом снимке.' },
  removed: { title: 'Удалённые страницы', caption: 'Страницы, которые были в прошлом снимке, а в новом исчезли.' },
  reliability: { title: 'Надёжность проверки', caption: 'Страницы, которые не удалось проверить, и спорные случаи.' }
}

/** Any 403 from a site-monitor request means the access was taken away: the whole section turns into NoAccess. */
function useForbiddenFromAnyRequest(): boolean {
  const client = useQueryClient()
  const [forbidden, setForbidden] = useState(false)
  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return
        if (event.query.queryKey[0] !== SITE_MONITOR_KEY[0]) return
        if (isSiteMonitorForbidden(event.action.error)) setForbidden(true)
      }),
    [client]
  )
  return forbidden
}

/** Mediator of the report screen: resolves the day, the access and the load states, then mounts the tab. */
export function SiteMonitorReport({ date }: SiteMonitorReportProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const { params, setTab } = useReportParams()
  const narrow = useIsNarrow()
  const valid = date === null || isValidDate(date)
  const report = useQuery({ ...reportQuery(date ?? 'latest'), enabled: valid })
  const missing = date !== null && report.isError && isSiteMonitorNotFound(report.error)
  const latest = useQuery({ ...reportQuery('latest'), enabled: missing })
  const forbiddenElsewhere = useForbiddenFromAnyRequest()

  const resolvedDate = date === null ? report.data?.date : undefined
  useEffect(() => {
    if (resolvedDate) navigate(`/site-monitor/${resolvedDate}${location.search}`, { replace: true })
  }, [resolvedDate, navigate, location.search])

  if (forbiddenElsewhere || (report.isError && isSiteMonitorForbidden(report.error))) return <NoAccess />
  if (!valid) return <ReportState kind="not-found" />

  if (report.isError && !report.data) {
    if (date === null) {
      return isSiteMonitorNotFound(report.error) ? (
        <ReportState kind="no-runs" />
      ) : (
        <ReportState kind="error" onRetry={() => void report.refetch()} />
      )
    }
    if (isSiteMonitorNotFound(report.error)) {
      if (latest.isPending) return <ReportState kind="loading" />
      if (latest.isError && isSiteMonitorForbidden(latest.error)) return <NoAccess />
      if (latest.isError && isSiteMonitorNotFound(latest.error)) return <ReportState kind="no-runs" />
      return <ReportState kind="not-found" date={date} latestDate={latest.data?.date} />
    }
    return <ReportState kind="error" onRetry={() => void report.refetch()} />
  }

  const overview = report.data
  if (!overview || date === null) return <ReportState kind="loading" />

  const head = TAB_HEADS[params.tab]
  /* a phone shows the opened card on the whole screen instead of the header, tabs and list (Qimj8) */
  const cardView = narrow && params.tab === 'changed' && params.card !== null
  return (
    <div className="flex flex-col gap-5 max-sm:gap-3">
      {report.isError && <ConnectionBanner loadedAt={new Date(report.dataUpdatedAt)} onRetry={() => void report.refetch()} />}
      {!cardView && (
        <>
          <ReportHeader overview={overview} slots={{ dayPicker: <DayPicker date={date} onSelect={(day) => navigate(`/site-monitor/${day}`)} /> }} />
          <ReportTabs overview={overview} tab={params.tab} onTab={setTab} />
          <div className="flex flex-col gap-1.5 max-sm:gap-0">
            <h1 className="max-sm:sr-only font-display text-[26px] font-bold leading-[33px] tracking-[-0.6px] text-ink lg:text-[32px] lg:leading-[41px]">{head.title}</h1>
            <p className="hidden text-[13px] leading-4 text-ink-60 sm:block lg:text-sm">{head.caption}</p>
          </div>
        </>
      )}
      {params.tab === 'changed' && (
        <ChangedTab
          date={date}
          overview={overview}
          reportOffline={report.isError}
          slots={{
            details: (cardId) => <ChangeCardDetails date={date} cardId={cardId} />,
            state: ({ kind, date: day, filters, onReset, onRetry }) => (
              <ReportState kind={kind} date={day} title="Изменений нет" filters={filters} onReset={onReset} onRetry={onRetry} />
            )
          }}
        />
      )}
      {params.tab === 'added' && <AddedTab date={date} reportOffline={report.isError} />}
      {params.tab === 'removed' && <RemovedTab date={date} reportOffline={report.isError} />}
      {params.tab === 'reliability' && <ReliabilityTab date={date} reportOffline={report.isError} />}
    </div>
  )
}

import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  DESCRIPTIONS_TITLE,
  DESCRIPTION_LEGEND,
  DOUBTFUL_HINT,
  DOUBTFUL_TITLE,
  NOT_DOWNLOADED_HINT,
  NOT_DOWNLOADED_TITLE,
  NO_PAGES_LABEL,
  RELIABILITY_CAPTION,
  SHARED_TITLE,
  STAT_LABELS,
  descriptionsHint,
  descriptionsNote,
  formatNumber,
  formatPercent,
  ignoredHint,
  notDownloadedResultLabel,
  sharedBody
} from '../model/site-monitor.labels'
import { reliabilityQuery } from '../model/site-monitor.queries'
import { ConnectionBanner } from './ConnectionBanner'
import { AlertTriangle, ExternalLink } from './icons'
import { pagePath, pageTitle } from './PageGroupList'
import { ReportState } from './ReportState'

function Stat({ id, value, label, note, tone }: { id: string; value: string; label: string; note: string; tone: string }) {
  return (
    <div data-testid={`stat-${id}`} className="flex flex-1 flex-col gap-1 self-start rounded-lg bg-surface p-[18px]">
      <span className={cn('font-display text-3xl leading-none font-medium', tone)}>{value}</span>
      <span className="text-sm leading-4 font-semibold text-ink">{label}</span>
      <span className="text-xs leading-[17px] text-ink-60">{note}</span>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col rounded-lg bg-surface px-5 pt-4 pb-2">
      <h3 className="text-base font-bold text-ink">{title}</h3>
      <p className="text-[13px] leading-[15px] text-ink-60">{hint}</p>
      <div className="mt-2 flex flex-col">{children}</div>
    </section>
  )
}

function PageRow({ url, title, tone, children }: { url: string; title: string | null; tone: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <span className={cn('shrink-0', tone)}><AlertTriangle size={18} /></span>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] leading-[18px] font-semibold text-info group-hover:underline">{pageTitle(title) ?? pagePath(url)}</span>
          {pageTitle(title) !== null && <span className="truncate text-xs leading-[15px] text-ink-60">{pagePath(url)}</span>}
        </span>
        <span className="shrink-0 text-ink-40"><ExternalLink /></span>
      </a>
      <div className="flex shrink-0 flex-wrap justify-end gap-1.5">{children}</div>
    </div>
  )
}

function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs leading-3.5 font-semibold', tone)}>
      <span aria-hidden="true" className="size-[7px] rounded-full bg-current" />
      {children}
    </span>
  )
}

/** The "Надёжность" tab (frame aK5ho): what could distort the comparison. */
export function ReliabilityTab({ date, reportOffline }: { date: string; reportOffline: boolean }) {
  const query = useQuery(reliabilityQuery(date))

  if (query.isError && !query.data) return <ReportState kind="error" onRetry={() => void query.refetch()} />
  if (!query.data) return <ReportState kind="loading" />

  const { notDownloaded, doubtful, sharedFiltered, ignoredByRules, descriptions } = query.data
  const sharedTotal = sharedFiltered.appeared + sharedFiltered.disappeared
  const described = descriptions.model + descriptions.template + descriptions.none
  const share = (count: number) => (described === 0 ? 0 : (count / described) * 100)

  return (
    <div className="flex flex-col gap-5">
      {query.isError && !reportOffline && <ConnectionBanner loadedAt={new Date(query.dataUpdatedAt)} onRetry={() => void query.refetch()} />}
      <p className="text-sm leading-normal text-ink-60">{RELIABILITY_CAPTION}</p>
      <div role="group" aria-label="Сводка" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap [&>*]:min-w-0">
        <Stat id="notDownloaded" value={formatNumber(notDownloaded.length)} tone="text-brand-red" {...STAT_LABELS.notDownloaded} />
        <Stat id="doubtful" value={formatNumber(doubtful.length)} tone="text-warning" {...STAT_LABELS.doubtful} />
        <Stat id="shared" value={formatNumber(sharedTotal)} tone="text-ink" {...STAT_LABELS.shared} />
        <Stat id="ignored" value={formatNumber(ignoredByRules)} tone="text-ink" {...STAT_LABELS.ignored} />
        <Stat
          id="model"
          value={described === 0 ? '—' : formatPercent(share(descriptions.model))}
          tone="text-success"
          label={STAT_LABELS.model.label}
          note={descriptionsNote(descriptions.model, described, descriptions.template)}
        />
      </div>

      <Section title={NOT_DOWNLOADED_TITLE} hint={NOT_DOWNLOADED_HINT}>
        {notDownloaded.length === 0 ? (
          <p className="py-2.5 text-sm text-ink-60">{NO_PAGES_LABEL}</p>
        ) : (
          notDownloaded.map((page) => (
            <PageRow key={page.url} url={page.url} title={page.title} tone="text-brand-red">
              <Pill tone="bg-brand-red-soft text-brand-red">{notDownloadedResultLabel(page.httpStatus)}</Pill>
            </PageRow>
          ))
        )}
      </Section>

      <Section title={DOUBTFUL_TITLE} hint={DOUBTFUL_HINT}>
        {doubtful.length === 0 ? (
          <p className="py-2.5 text-sm text-ink-60">{NO_PAGES_LABEL}</p>
        ) : (
          doubtful.map((page) => (
            <PageRow key={page.url} url={page.url} title={page.title} tone="text-warning">
              {page.reasons.map((reason) => (
                <Pill key={reason.code} tone="bg-warning-soft text-warning">{reason.text}</Pill>
              ))}
            </PageRow>
          ))
        )}
      </Section>

      <div className="flex flex-col items-stretch gap-4 md:flex-row md:items-start">
        <section aria-label={SHARED_TITLE} className="flex flex-1 flex-col gap-3 rounded-lg bg-surface p-5">
          <h3 className="text-base font-bold text-ink">{SHARED_TITLE}</h3>
          <p className="text-sm leading-normal text-ink-80">{sharedBody(sharedFiltered.appeared, sharedFiltered.disappeared)}</p>
          <p className="text-xs leading-normal text-ink-60">{ignoredHint(ignoredByRules)}</p>
        </section>
        <section aria-label={DESCRIPTIONS_TITLE} className="flex flex-1 flex-col gap-3 rounded-lg bg-surface p-5">
          <h3 className="text-base font-bold text-ink">{DESCRIPTIONS_TITLE}</h3>
          <div className="flex h-2.5 overflow-hidden rounded-pill bg-surface-sunken" aria-hidden="true">
            <div className="bg-info" style={{ width: `${String(share(descriptions.model))}%` }} />
            <div className="bg-warning" style={{ width: `${String(share(descriptions.template))}%` }} />
          </div>
          <ul className="flex flex-wrap gap-x-[18px] gap-y-1 text-xs leading-3.5 text-ink-80">
            {(['model', 'template', 'none'] as const).map((key) => (
              <li key={key} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn('size-2.5 rounded-[3px]', key === 'model' ? 'bg-info' : key === 'template' ? 'bg-warning' : 'bg-surface-sunken')}
                />
                {`${DESCRIPTION_LEGEND[key]} · ${formatNumber(descriptions[key])}`}
              </li>
            ))}
          </ul>
          <p className="text-xs leading-normal text-ink-60">{descriptionsHint(formatPercent(share(descriptions.template)))}</p>
        </section>
      </div>
    </div>
  )
}

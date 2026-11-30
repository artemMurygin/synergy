import type { ReactNode } from 'react'
import { formatReportDate, formatReportDayMonth, pagesCheckedLabel } from '../model/site-monitor.labels'
import type { ReportOverview } from '../model/site-monitor.schema'

export interface ReportHeaderProps {
  overview: ReportOverview
  slots?: { dayPicker?: ReactNode }
}

/** Report Bar (KoAhc): kicker and summary on the left, the day switcher on the right. On the phone (oQ8fR) only the switcher, full width. */
export function ReportHeader({ overview, slots }: ReportHeaderProps) {
  const summary = [
    pagesCheckedLabel(overview.pagesChecked),
    overview.oldDate ? `сравнение со снимком ${formatReportDayMonth(overview.oldDate)}` : null,
    'одинаковые правки собраны в карточки'
  ].filter(Boolean)
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pb-0 sm:border-b sm:border-border sm:pb-4">
      <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
        <p className="text-[13px] font-bold text-ink-60">Что изменилось на synergy.ru</p>
        <p className="text-xs text-ink-60">{summary.join(' · ')}</p>
      </div>
      {slots?.dayPicker ?? <span className="max-sm:w-full max-sm:text-center text-sm font-semibold text-ink">{formatReportDate(overview.date)}</span>}
    </header>
  )
}

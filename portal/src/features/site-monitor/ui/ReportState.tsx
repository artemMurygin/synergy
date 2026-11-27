import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { formatReportDate } from '../model/site-monitor.labels'
import { AlertTriangle, FileClock, FilterX, Inbox } from './icons'

export type ReportStateKind = 'loading' | 'not-found' | 'no-runs' | 'error' | 'empty' | 'filtered'

export interface ReportStateProps {
  kind: ReportStateKind
  /** report day `YYYY-MM-DD` */
  date?: string
  latestDate?: string
  /** title of an empty tab */
  title?: string
  /** human-readable list of active filters */
  filters?: readonly string[]
  onRetry?: () => void
  onReset?: () => void
}

function Panel({ icon, tone, title, children }: { icon: ReactNode; tone: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface px-8 py-10 text-center">
      <div className={`flex size-14 items-center justify-center rounded-pill ${tone}`}>{icon}</div>
      <h2 className="w-full font-display text-xl font-semibold text-ink">{title}</h2>
      {children}
    </div>
  )
}

const text = 'w-full text-sm leading-normal text-ink-60'

/** Report states (U3NoiW): loading, no report for the day, no runs, load error, empty tab, filters hid everything. */
export function ReportState({ kind, date, latestDate, title, filters, onRetry, onReset }: ReportStateProps) {
  const day = date ? formatReportDate(date) : ''
  switch (kind) {
    case 'loading':
      return (
        <div role="status" aria-busy="true" aria-label="Загрузка отчёта" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[88px] animate-pulse rounded-md bg-surface-sunken" />
          ))}
        </div>
      )
    case 'not-found':
      return (
        <Panel icon={<FileClock />} tone="bg-info-soft text-info" title={date ? `Отчёт за ${day} ещё не сформирован` : 'Отчёт не найден'}>
          <p className={text}>
            {date
              ? 'Прогон этого дня ещё идёт или остановился до шага «Отчёт». Сравнение появится, когда шаг выполнится.'
              : 'В адресе указана неверная дата. Откройте последний отчёт или выберите день в календаре.'}
          </p>
          <Button asChild className="mt-2 h-11">
            <Link to={latestDate ? `/site-monitor/${latestDate}` : '/site-monitor'}>К последнему отчёту</Link>
          </Button>
        </Panel>
      )
    case 'no-runs':
      return (
        <Panel icon={<Inbox />} tone="bg-surface-sunken text-ink-60" title="Отчётов пока нет">
          <p className={text}>Отчёт появится после первого ежедневного прогона.</p>
        </Panel>
      )
    case 'error':
      return (
        <Panel icon={<AlertTriangle />} tone="bg-warning-soft text-warning" title="Не удалось загрузить отчёт">
          <p className={text}>Данные отчёта не получены. Попробуйте ещё раз.</p>
          <Button className="mt-2 h-11" onClick={onRetry}>Повторить</Button>
        </Panel>
      )
    case 'empty':
      return (
        <Panel icon={<Inbox />} tone="bg-success-soft text-success" title={title ?? 'Здесь пусто'}>
          <p className={text}>За {day} в этой вкладке ничего нет.</p>
        </Panel>
      )
    case 'filtered':
      return (
        <Panel icon={<FilterX />} tone="bg-surface-sunken text-ink-60" title="Под выбранные фильтры ничего не попало">
          {filters && filters.length > 0 && <p className={text}>{filters.join('. ')}.</p>}
          <Button variant="outline" className="mt-2 h-11" onClick={onReset}>Сбросить фильтры</Button>
        </Panel>
      )
  }
}

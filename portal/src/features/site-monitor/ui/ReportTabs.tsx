import { Tabs, type TabItem } from '@/components/ui/tabs'
import type { ReportOverview } from '../model/site-monitor.schema'
import { useIsNarrow } from '../model/use-is-narrow'

export type ReportTab = 'changed' | 'added' | 'removed' | 'reliability'

export interface ReportTabsProps {
  overview: ReportOverview
  tab: ReportTab
  onTab: (tab: ReportTab) => void
}

/** Report Tabs (KoAhc): the four report tabs with counts; reliability is a warning when it has issues. */
export function ReportTabs({ overview, tab, onTab }: ReportTabsProps) {
  const { tabs } = overview
  const narrow = useIsNarrow()
  const items: TabItem<ReportTab>[] = [
    { value: 'changed', label: 'Изменённые', badge: tabs.changed.pages },
    { value: 'added', label: 'Новые', badge: tabs.added },
    { value: 'removed', label: 'Удалённые', badge: tabs.removed },
    { value: 'reliability', label: 'Надёжность', badge: tabs.reliability, tone: tabs.reliability > 0 ? 'warning' : 'default' }
  ]
  return <Tabs items={items} value={tab} onChange={onTab} ariaLabel="Разделы отчёта" variant={narrow ? 'pills' : 'underline'} />
}

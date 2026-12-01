import { useParams } from 'react-router'
import { SiteMonitorReport } from '@/features/site-monitor'

/** `/site-monitor` (latest report) and `/site-monitor/:date`; the state beyond the day lives in the query string. */
export function SiteMonitorPage() {
  const { date } = useParams()
  return <SiteMonitorReport date={date ?? null} />
}

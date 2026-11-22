import type { FrequencyPeriod } from './schemas'

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

const PERIOD_SHORT: Record<FrequencyPeriod, string> = { day: 'в день', week: 'в нед.', month: 'в мес.' }

export function formatFrequency(frequency: { count: number; period: FrequencyPeriod }): string {
  return `${String(frequency.count)} ${PERIOD_SHORT[frequency.period]}`
}

/** «16 ч»; «—» while the developer has not given an estimate (requests accepted before estimates existed). */
export function formatEffortHours(hours: number | null): string {
  return hours === null ? '—' : `${String(hours)} ч`
}

/** «15:42» — local time of day. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

/** «14 ноября, 15:42» — local time, no year. */
export function formatDateTime(iso: string): string {
  const day = new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  return `${day}, ${formatTime(iso)}`
}

/** «14 ноября в 15:42» — local time, no year. */
export function formatDateAtTime(iso: string): string {
  const day = new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  return `${day} в ${formatTime(iso)}`
}

/** «184 КБ», «2,1 МБ» — file size for the UI. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} Б`
  const kb = bytes / 1024
  if (kb < 1024) return `${String(Math.max(1, Math.round(kb)))} КБ`
  const mb = kb / 1024
  const text = mb >= 10 ? String(Math.round(mb)) : mb.toFixed(1).replace('.', ',').replace(/,0$/, '')
  return `${text} МБ`
}

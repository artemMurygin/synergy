export type CellFormat = 'text' | 'number' | 'rub' | 'percent'
export type Cell = string | number | null

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
/** Whole roubles without kopecks ("189 000 ₽", as in the design); kopecks appear only when the amount has them. */
const RUB = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

/** Formats a cell by the column format; text values are shown as is, empty values as a dash. */
export function formatCell(value: Cell | undefined, format: CellFormat): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  if (format === 'rub') return RUB.format(value)
  if (format === 'percent') return `${NUMBER.format(value)}\u00a0%`
  return NUMBER.format(value)
}

import type { SpecComponentProps } from 'generative-frame/spec/react'
import { cn } from '../../lib/cn'
import { HighlightedSpan } from '../HighlightedText'
import { TABLE_MAX_ROWS } from './catalog'

type Align = 'left' | 'right'
type Format = 'text' | 'number' | 'currency' | 'percent'
type Cell = string | number | null

export type TableColumn = { key: string; label: string; align: Align; format: Format }
export type TableData = { title?: string; columns: TableColumn[]; rows: Record<string, Cell>[] }

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const CURRENCY = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 })

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCell(value: unknown): value is Cell {
  return value === null || typeof value === 'string' || typeof value === 'number'
}

function toColumn(value: unknown): TableColumn | null {
  if (!isRecord(value) || typeof value.key !== 'string' || typeof value.label !== 'string') return null
  const format: Format =
    value.format === 'number' || value.format === 'currency' || value.format === 'percent' ? value.format : 'text'
  const align: Align = value.align === 'right' || (value.align !== 'left' && format !== 'text') ? 'right' : 'left'
  return { key: value.key, label: value.label, align, format }
}

function toRow(value: unknown): Record<string, Cell> {
  const row: Record<string, Cell> = {}
  if (isRecord(value)) {
    for (const [key, cell] of Object.entries(value)) {
      if (isCell(cell)) row[key] = cell
    }
  }
  return row
}

/** Narrows resolved element props into table data; returns null when there are no usable columns. */
export function toTableData(props: unknown): TableData | null {
  if (!isRecord(props) || !Array.isArray(props.columns)) return null
  const columns = props.columns.map(toColumn).filter((column): column is TableColumn => column !== null)
  if (columns.length === 0) return null
  const rows = Array.isArray(props.rows) ? props.rows.map(toRow) : []
  return { title: typeof props.title === 'string' && props.title !== '' ? props.title : undefined, columns, rows }
}

/** Formats a cell by the column format; text values are shown as is, empty values as a dash. */
export function formatCell(value: Cell | undefined, format: Format): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  if (format === 'currency') return CURRENCY.format(value)
  if (format === 'percent') return `${NUMBER.format(value)}\u00a0%`
  return NUMBER.format(value)
}

/** Table widget of the spec catalog: a card inside the answer bubble, scrolls horizontally on narrow screens. */
export function TableWidget({ props }: SpecComponentProps) {
  const data = toTableData(props)
  if (!data) return null
  const shown = data.rows.slice(0, TABLE_MAX_ROWS)
  const hidden = data.rows.length - shown.length
  return (
    <div className="w-full max-w-full overflow-hidden rounded-2xl border border-border bg-surface font-chat text-sm text-ink">
      {data.rows.length === 0 ? (
        <p className="px-[18px] py-3 text-ink-60">
          {data.title !== undefined && <span className="mr-2 font-medium text-ink"><HighlightedSpan text={data.title} />.</span>}
          Нет данных
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            {data.title !== undefined && (
              <caption className="px-[18px] py-3 text-left text-sm font-medium text-ink"><HighlightedSpan text={data.title} /></caption>
            )}
            <thead className="bg-surface-alt">
              <tr>
                {data.columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'px-3 py-2 font-medium whitespace-nowrap text-ink-80 first:pl-[18px] last:pr-[18px]',
                      column.align === 'right' ? 'text-right' : 'text-left',
                    )}
                  >
                    <HighlightedSpan text={column.label} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => (
                <tr key={index} className="border-t border-border">
                  {data.columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn(
                        'px-3 py-2 first:pl-[18px] last:pr-[18px]',
                        column.align === 'right' ? 'text-right tabular-nums' : 'text-left',
                      )}
                    >
                      <HighlightedSpan text={formatCell(row[column.key], column.format)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hidden > 0 && (
        <p className="border-t border-border px-[18px] py-2 text-xs text-ink-60">
          Скрыто строк: {hidden} (показаны первые {TABLE_MAX_ROWS})
        </p>
      )}
    </div>
  )
}

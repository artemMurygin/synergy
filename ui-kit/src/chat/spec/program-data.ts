import type { Cell, CellFormat } from './cell-format'

/** Rows visible in the program table before the spoiler. */
export const DEFAULT_VISIBLE_ROWS = 3
const MAX_VISIBLE_ROWS = 20

type Align = 'left' | 'right'

export type ProgramColumn = { key: string; label: string; align: Align; format: CellFormat }
export type ProgramRow = { title: string; id: string | undefined; values: Record<string, Cell> }
export type ProgramListData = {
  title: string | undefined
  columns: ProgramColumn[]
  rows: ProgramRow[]
  /** Rows the agent sent, before unusable ones were dropped: told apart from a list that is really empty. */
  suppliedRows: number
  visibleRows: number
}
export type ProgramField = { label: string; value: Cell; format: CellFormat }
export type ProgramSection = { title: string; fields: ProgramField[] }
export type ProgramCardData = {
  title: string
  subtitle: string | undefined
  fields: ProgramField[]
  sections: ProgramSection[]
  /** Fields the agent sent (main and in sections) before unusable ones were dropped. */
  suppliedFields: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCell(value: unknown): value is Cell {
  return value === null || typeof value === 'string' || typeof value === 'number'
}

function toFormat(value: unknown): CellFormat {
  return value === 'number' || value === 'rub' || value === 'percent' ? value : 'text'
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function toColumn(value: unknown): ProgramColumn | null {
  if (!isRecord(value) || typeof value.key !== 'string' || typeof value.label !== 'string') return null
  const format = toFormat(value.format)
  const align: Align = value.align === 'right' || (value.align !== 'left' && format !== 'text') ? 'right' : 'left'
  return { key: value.key, label: value.label, align, format }
}

function toRow(value: unknown): ProgramRow | null {
  if (!isRecord(value) || typeof value.title !== 'string') return null
  const values: Record<string, Cell> = {}
  if (isRecord(value.values)) {
    for (const [key, cell] of Object.entries(value.values)) {
      if (isCell(cell)) values[key] = cell
    }
  }
  return { title: value.title, id: typeof value.id === 'string' ? value.id : undefined, values }
}

function toVisibleRows(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_VISIBLE_ROWS
    ? value
    : DEFAULT_VISIBLE_ROWS
}

/** Narrows resolved props of ProgramList; returns null when there are no usable columns. */
export function toProgramListData(props: unknown): ProgramListData | null {
  if (!isRecord(props) || !Array.isArray(props.columns)) return null
  const columns = props.columns.map(toColumn).filter((column): column is ProgramColumn => column !== null)
  if (columns.length === 0) return null
  const supplied: unknown[] = Array.isArray(props.rows) ? props.rows : []
  const rows = supplied.map(toRow).filter((row): row is ProgramRow => row !== null)
  return {
    title: nonEmpty(props.title),
    columns,
    rows,
    suppliedRows: supplied.length,
    visibleRows: toVisibleRows(props.visibleRows),
  }
}

function countList(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}

function toField(value: unknown): ProgramField | null {
  if (!isRecord(value) || typeof value.label !== 'string' || !isCell(value.value)) return null
  return { label: value.label, value: value.value, format: toFormat(value.format) }
}

function toFields(value: unknown): ProgramField[] {
  return Array.isArray(value) ? value.map(toField).filter((field): field is ProgramField => field !== null) : []
}

function toSection(value: unknown): ProgramSection | null {
  if (!isRecord(value) || typeof value.title !== 'string') return null
  return { title: value.title, fields: toFields(value.fields) }
}

/** Narrows resolved props of ProgramCard; returns null without a title. */
export function toProgramCardData(props: unknown): ProgramCardData | null {
  if (!isRecord(props) || typeof props.title !== 'string') return null
  const suppliedSections: unknown[] = Array.isArray(props.sections) ? props.sections : []
  const sections = suppliedSections.map(toSection).filter((section): section is ProgramSection => section !== null)
  const suppliedFields =
    countList(props.fields) + suppliedSections.reduce<number>((sum, section) => sum + countList(isRecord(section) ? section.fields : undefined), 0)
  return {
    title: props.title,
    subtitle: nonEmpty(props.subtitle),
    fields: toFields(props.fields),
    sections,
    suppliedFields,
  }
}

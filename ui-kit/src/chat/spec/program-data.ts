import type { Cell, CellFormat } from './cell-format'

/** Rows visible in the program table before the spoiler. */
export const DEFAULT_VISIBLE_ROWS = 3
const MAX_VISIBLE_ROWS = 20

type Align = 'left' | 'right'

export type ProgramColumn = { key: string; label: string; align: Align; format: CellFormat }
export type ProgramRow = { title: string; id: string | undefined; group?: string | undefined; values: Record<string, Cell> }
export type ProgramGroup = { label: string | undefined; rows: ProgramRow[] }
export type ProgramListData = {
  title: string | undefined
  columns: ProgramColumn[]
  rows: ProgramRow[]
  /** Rows the agent sent, before unusable ones were dropped: told apart from a list that is really empty. */
  suppliedRows: number
  visibleRows: number
}
export type ProgramField = { label: string; value: Cell; format: CellFormat }
export type ProgramSection = { title: string; fields: ProgramField[]; text?: string | undefined }
export type ProgramCardData = {
  /** Record id sent by the agent; the card falls back to the subtitle. */
  id: string | undefined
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
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

const DASHES = new Set(['—', '–', '-'])

/** Empty cell: nothing, blank text, a lone dash or false (a flag that is off). */
export function isEmptyCell(value: Cell | undefined): boolean {
  if (value === undefined || value === null || value === false) return true
  if (typeof value !== 'string') return false
  const text = value.trim()
  return text === '' || DASHES.has(text)
}

function toFlag(value: Cell): Cell {
  if (typeof value !== 'string') return value
  const text = value.trim().toLowerCase()
  if (text === 'да') return true
  if (text === 'нет') return false
  return value
}

function toFormat(value: unknown): CellFormat {
  return value === 'number' || value === 'rub' || value === 'percent' || value === 'flag' ? value : 'text'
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
  return {
    title: value.title,
    id: typeof value.id === 'string' ? value.id : undefined,
    group: nonEmpty(typeof value.group === 'string' ? value.group.trim() : undefined),
    values,
  }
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
  const flagKeys = columns.filter((column) => column.format === 'flag').map((column) => column.key)
  const rows = supplied.map(toRow).filter((row): row is ProgramRow => row !== null)
  for (const row of rows) {
    for (const key of flagKeys) {
      const cell = row.values[key]
      if (cell !== undefined) row.values[key] = toFlag(cell)
    }
  }
  return {
    title: nonEmpty(props.title),
    columns,
    rows,
    suppliedRows: supplied.length,
    visibleRows: toVisibleRows(props.visibleRows),
  }
}

/** Groups rows by group in order of first appearance; rows without a group go to the last, unnamed group. */
export function groupRows(rows: readonly ProgramRow[]): ProgramGroup[] {
  const named = new Map<string, ProgramRow[]>()
  const ungrouped: ProgramRow[] = []
  for (const row of rows) {
    if (row.group === undefined) {
      ungrouped.push(row)
      continue
    }
    const list = named.get(row.group)
    if (list) list.push(row)
    else named.set(row.group, [row])
  }
  const groups: ProgramGroup[] = [...named].map(([label, list]) => ({ label, rows: list }))
  if (ungrouped.length > 0) groups.push({ label: undefined, rows: ungrouped })
  return groups
}

/** Columns with at least one non-empty value among the rows. */
export function visibleColumns(columns: readonly ProgramColumn[], rows: readonly ProgramRow[]): ProgramColumn[] {
  return columns.filter((column) => rows.some((row) => !isEmptyCell(row.values[column.key])))
}

/** Non-empty values of the row in column order, no limit. */
export function filledFields(columns: readonly ProgramColumn[], row: ProgramRow): ProgramField[] {
  const fields: ProgramField[] = []
  for (const column of columns) {
    const value = row.values[column.key]
    if (value !== undefined && !isEmptyCell(value)) fields.push({ label: column.label, value, format: column.format })
  }
  return fields
}

function countList(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}

function toField(value: unknown): ProgramField | null {
  if (!isRecord(value) || typeof value.label !== 'string' || !isCell(value.value)) return null
  const format = toFormat(value.format)
  return { label: value.label, value: format === 'flag' ? toFlag(value.value) : value.value, format }
}

/** Fields usable by shape, and how many of the supplied ones are not merely empty. */
function toFields(value: unknown): { fields: ProgramField[]; supplied: number } {
  const list: unknown[] = Array.isArray(value) ? value : []
  const shaped = list.map((item) => ({ item, field: toField(item) }))
  const fields = shaped.flatMap(({ field }) => (field && !isEmptyCell(field.value) ? [field] : []))
  const supplied = shaped.filter(({ field }) => !field || !isEmptyCell(field.value)).length
  return { fields, supplied }
}

function toSection(value: unknown): { section: ProgramSection | null; supplied: number } {
  if (!isRecord(value) || typeof value.title !== 'string') return { section: null, supplied: countList(isRecord(value) ? value.fields : undefined) }
  const { fields, supplied } = toFields(value.fields)
  const text = typeof value.text === 'string' && value.text.trim() !== '' ? value.text : undefined
  if (fields.length === 0 && text === undefined) return { section: null, supplied }
  return { section: { title: value.title, fields, text }, supplied }
}

/** Narrows resolved props of ProgramCard; returns null without a title. */
export function toProgramCardData(props: unknown): ProgramCardData | null {
  if (!isRecord(props) || typeof props.title !== 'string') return null
  const main = toFields(props.fields)
  const suppliedSections: unknown[] = Array.isArray(props.sections) ? props.sections : []
  const parsed = suppliedSections.map(toSection)
  return {
    id: nonEmpty(props.id),
    title: props.title,
    subtitle: nonEmpty(props.subtitle),
    fields: main.fields,
    sections: parsed.flatMap(({ section }) => (section ? [section] : [])),
    suppliedFields: main.supplied + parsed.reduce((sum, { supplied }) => sum + supplied, 0),
  }
}

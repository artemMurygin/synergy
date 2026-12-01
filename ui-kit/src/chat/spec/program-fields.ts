import { formatCell } from './cell-format'
import { isEmptyCell, type ProgramColumn, type ProgramField, type ProgramRow } from './program-data'

export type PriceParts = { amount: string; period: string | undefined }

/** Splits "180 000–460 000 ₽ в год" by the last "₽": the amount and the period; without "₽" the price stays whole. */
export function splitPrice(text: string): PriceParts {
  const cut = text.lastIndexOf('₽')
  if (cut < 0) return { amount: text.trim(), period: undefined }
  const period = text.slice(cut + 1).trim()
  return { amount: text.slice(0, cut + 1).trim(), period: period === '' ? undefined : period }
}

/** Key field with the column key: the row gives "durations" and "admission_bases" fixed columns. */
export type KeyField = ProgramField & { columnKey: string }

export type KeyFields = {
  /** Large price of the row (column `price`). */
  price: PriceParts | undefined
  /** Fields shown right on the row or the card. */
  key: KeyField[]
  /** Attributes that are on (government support): chips. */
  chips: ProgramField[]
  /** Line under the title: id, direction and its code. */
  meta: string
  /** Everything else: under "Ещё N полей". */
  more: ProgramField[]
}

const KEY_ORDER: readonly string[] = ['durations', 'admission_bases', 'course_info']
const CHIP_KEY = 'government_support'
const META_KEYS: readonly string[] = ['direction', 'direction_code']
const FALLBACK_KEY_COUNT = 3

function text(value: ProgramRow['values'][string] | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

function metaLine(row: ProgramRow): string {
  const direction = [text(row.values.direction), text(row.values.direction_code)].filter((part) => part !== '').join(' ')
  return [row.id ?? '', direction].filter((part) => part !== '').join(', ')
}

function toKeyField({ key, field }: { key: string; field: ProgramField }): KeyField {
  return { ...field, columnKey: key }
}

/**
 * Picks the roles of a row's fields by the column key (design D5): price, formats_short (else formats), durations,
 * admission_bases and course_info are key, government_support is a chip, direction and direction_code go under the title,
 * the rest goes under "Ещё N полей". Without any key column the first three filled fields are key.
 */
export function pickKeyFields(columns: readonly ProgramColumn[], row: ProgramRow): KeyFields {
  const byKey = new Map(columns.map((column) => [column.key, column]))
  const meta = metaLine(row)
  const priceColumn = byKey.get('price')
  const priceValue = row.values.price
  const price = priceColumn && !isEmptyCell(priceValue) ? splitPrice(formatCell(priceValue, priceColumn.format)) : undefined

  const formatsKey = byKey.has('formats_short') && !isEmptyCell(row.values.formats_short) ? 'formats_short' : 'formats'
  const keyKeys: readonly string[] = [formatsKey, ...KEY_ORDER]
  const hasKeyColumn = ['formats_short', 'formats', ...KEY_ORDER].some((key) => byKey.has(key))

  const chips: ProgramField[] = []
  const rest: { key: string; field: ProgramField }[] = []
  for (const column of columns) {
    const value = row.values[column.key]
    if (isEmptyCell(value) || column.key === 'price' || META_KEYS.includes(column.key)) continue
    const field: ProgramField = { label: column.label, value: value ?? null, format: column.format }
    if (column.key === CHIP_KEY && value === true) chips.push(field)
    else rest.push({ key: column.key, field })
  }

  if (!hasKeyColumn) {
    const key = rest.slice(0, FALLBACK_KEY_COUNT).map(toKeyField)
    return { price, key, chips, meta, more: rest.slice(FALLBACK_KEY_COUNT).map(({ field }) => field) }
  }
  const key = keyKeys.flatMap((name) => rest.filter((item) => item.key === name).map(toKeyField))
  const more = rest.filter(({ key: name }) => !keyKeys.includes(name)).map(({ field }) => field)
  return { price, key, chips, meta, more }
}

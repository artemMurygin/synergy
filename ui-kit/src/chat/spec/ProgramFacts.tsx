import { HighlightedSpan } from '../HighlightedText'
import { CellValue } from './CellValue'
import { FlagChip } from './FlagChip'
import type { PriceParts } from './program-fields'
import type { ProgramField } from './program-data'

/** Price block: the amount in bold, the period under it in grey. */
export function PriceBlock({ price, size }: { price: PriceParts; size: 'row' | 'card' }) {
  return (
    <div className={size === 'row' ? 'flex shrink-0 flex-col items-end gap-0.5 text-right' : 'flex flex-col gap-px'}>
      <span className={size === 'row' ? 'text-[15px] leading-5 font-semibold text-ink' : 'text-base leading-[22px] font-semibold text-ink'}>
        <HighlightedSpan text={price.amount} />
      </span>
      {price.period !== undefined && (
        <span className="text-xs leading-4 text-ink-60">
          <HighlightedSpan text={price.period} />
        </span>
      )}
    </div>
  )
}

/** Attributes that are on: government support and alike, as chips with the column label. */
export function ChipList({ fields }: { fields: readonly ProgramField[] }) {
  return fields.map((field, index) => <FlagChip key={index} label={field.label} />)
}

/** Key field as "label over value" (row) or "label: value" (card). */
export function Fact({ field, inline }: { field: ProgramField; inline: boolean }) {
  return (
    <div className={inline ? 'flex gap-2' : 'flex min-w-0 flex-col gap-0.5'}>
      <dt className={inline ? 'w-14 shrink-0 text-xs text-ink-60' : 'text-xs leading-4 text-ink-60'}>
        <HighlightedSpan text={field.label} />
      </dt>
      <dd className="min-w-0 flex-1 text-[13px] font-medium text-ink-80">
        <CellValue value={field.value} format={field.format} label={field.label} lines={2} />
      </dd>
    </div>
  )
}

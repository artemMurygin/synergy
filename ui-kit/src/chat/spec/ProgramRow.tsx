import { cn } from '../../lib/cn'
import { HighlightedSpan } from '../HighlightedText'
import { DetailsButton } from './DetailsButton'
import { MoreFields } from './MoreFields'
import { OfferButtons } from './OfferButtons'
import { ChipList, Fact, PriceBlock } from './ProgramFacts'
import type { ProgramColumn, ProgramRow as ProgramRowData } from './program-data'
import { pickKeyFields } from './program-fields'

/** Column widths of the key facts (design `QuywQ`): short facts are fixed, so they line up between the rows. */
const FACT_WIDTH: Readonly<Record<string, string>> = { durations: 'w-[170px]', admission_bases: 'w-[150px]' }

export type ProgramRowProps = { row: ProgramRowData; columns: ProgramColumn[] }

/**
 * One program on the wide screen (design `QuywQ`): title and meta line on the left, price on the right,
 * key facts, then offers, chips, "Ещё N полей" and "Подробнее".
 */
export function ProgramRow({ row, columns }: ProgramRowProps) {
  const { price, key, chips, meta, more } = pickKeyFields(columns, row)
  return (
    <div role="listitem" className="@container flex flex-col gap-3 bg-surface p-3.5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] leading-5 font-semibold break-words text-ink">
            <HighlightedSpan text={row.title} />
          </span>
          {meta !== '' && (
            <span className="text-xs leading-4 text-ink-60">
              <HighlightedSpan text={meta} />
            </span>
          )}
        </div>
        {price && <PriceBlock price={price} size="row" />}
      </div>
      {key.length > 0 && (
        <dl className="flex flex-wrap gap-x-4 gap-y-2">
          {key.map((field, index) => (
            <div key={index} className={cn('max-w-full min-w-0', FACT_WIDTH[field.columnKey] ?? 'flex-1 basis-[180px]')}>
              <Fact field={field} inline={false} />
            </div>
          ))}
        </dl>
      )}
      <MoreFields
        fields={more}
        before={
          <>
            <OfferButtons id={row.id} title={row.title} subtitle={meta === '' ? undefined : meta} />
            <ChipList fields={chips} />
            <span className="flex-1" />
          </>
        }
        after={<DetailsButton title={row.title} id={row.id} />}
      />
    </div>
  )
}

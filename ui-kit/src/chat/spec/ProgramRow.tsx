import { HighlightedSpan } from '../HighlightedText'
import { DetailsButton } from './DetailsButton'
import { MoreFields } from './MoreFields'
import { OfferButtons } from './OfferButtons'
import { ChipList, Fact, PriceBlock } from './ProgramFacts'
import type { ProgramColumn, ProgramRow as ProgramRowData } from './program-data'
import { pickKeyFields } from './program-fields'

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
            <div key={index} className="max-w-full min-w-0 shrink">
              <Fact field={field} inline={false} />
            </div>
          ))}
        </dl>
      )}
      <MoreFields
        fields={more}
        before={
          <>
            <OfferButtons id={row.id} title={row.title} />
            <ChipList fields={chips} />
            <span className="flex-1" />
          </>
        }
        after={<DetailsButton title={row.title} id={row.id} />}
      />
    </div>
  )
}

import { ChevronLeft, ChevronRight } from '../../icons'
import { Chip } from '../../primitives/Chip'
import { HighlightedSpan } from '../HighlightedText'
import { DetailsButton } from './DetailsButton'
import { MoreFields } from './MoreFields'
import { OfferButtons } from './OfferButtons'
import { ChipList, Fact, PriceBlock } from './ProgramFacts'
import type { ProgramColumn, ProgramRow } from './program-data'
import { pickKeyFields } from './program-fields'
import { useCarouselScroll } from './use-carousel-scroll'

type ProgramMiniCardProps = { row: ProgramRow; columns: ProgramColumn[] }

/**
 * Mini card of the carousel (v3, design `ljHZk`; 280 wide, height by content, equal along the strip): id and title,
 * price, "Цены"/"Документы", key facts, "Ещё N полей" and "Подробнее" pinned to the bottom.
 */
export function ProgramMiniCard({ row, columns }: ProgramMiniCardProps) {
  const { price, key, chips, meta, more } = pickKeyFields(columns, row)
  return (
    <div
      role="listitem"
      className="flex w-[280px] shrink-0 snap-start flex-col gap-3 rounded-md border border-border bg-surface px-3 pt-3.5 pb-3"
    >
      <div className="flex flex-col gap-0.5">
        {row.id !== undefined && (
          <span className="text-xs leading-4 text-ink-60">
            <HighlightedSpan text={row.id} />
          </span>
        )}
        <span className="line-clamp-2 text-[15px] leading-5 font-semibold text-ink">
          <HighlightedSpan text={row.title} />
        </span>
      </div>
      {price && <PriceBlock price={price} size="card" />}
      <div className="flex gap-2 empty:hidden">
        <OfferButtons id={row.id} title={row.title} subtitle={meta === '' ? undefined : meta} className="min-w-0 flex-1" />
      </div>
      {(key.length > 0 || chips.length > 0) && (
        <div className="flex flex-col gap-1.5">
          {key.length > 0 && (
            <dl className="flex flex-col gap-1.5">
              {key.map((field, index) => (
                <Fact key={index} field={field} inline />
              ))}
            </dl>
          )}
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <ChipList fields={chips} />
            </div>
          )}
        </div>
      )}
      <div className="mt-auto flex flex-col gap-3">
        <MoreFields fields={more} after={<><span className="flex-1" /><DetailsButton title={row.title} id={row.id} /></>} />
      </div>
    </div>
  )
}

type ProgramCarouselProps = { title?: string | undefined; ariaLabel?: string | undefined; columns: ProgramColumn[]; rows: ProgramRow[] }

/** `aria-disabled` rather than `disabled`: the pressed arrow keeps the keyboard focus when it reaches the edge. */
const arrowClass =
  'size-7 rounded-sm border-border-strong p-0 text-ink-80 hover:bg-surface-alt aria-disabled:pointer-events-none aria-disabled:opacity-40'

/** Carousel layout of the program list for narrow screens: all programs in a horizontal scroll-snap strip. */
export function ProgramCarousel({ title, ariaLabel, columns, rows }: ProgramCarouselProps) {
  const { index, total, canPrev, canNext, prev, next, setStrip } = useCarouselScroll(rows.length)
  const position = `${String(index + 1)} из ${String(total)}`
  return (
    <div
      role="group"
      aria-roledescription="карусель"
      aria-label={title ?? ariaLabel ?? 'Список программ'}
      className="flex w-full max-w-full min-w-0 flex-col gap-2.5 font-chat"
    >
      {title !== undefined && (
        <p className="text-[13px] leading-[1.35] font-semibold text-ink">
          <HighlightedSpan text={title} />
        </p>
      )}
      <div
        ref={setStrip}
        role="list"
        className="flex w-full max-w-full snap-x items-stretch snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {rows.map((row, index) => (
          <ProgramMiniCard key={index} row={row} columns={columns} />
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span aria-hidden="true" className="text-xs font-medium text-ink-60">
          {position}
        </span>
        <span role="status" className="sr-only">
          {position}
        </span>
        <div className="flex gap-1.5">
          <Chip aria-label="Назад" aria-disabled={!canPrev} onClick={prev} className={arrowClass}>
            <ChevronLeft size={16} />
          </Chip>
          <Chip aria-label="Вперёд" aria-disabled={!canNext} onClick={next} className={arrowClass}>
            <ChevronRight size={16} />
          </Chip>
        </div>
      </div>
    </div>
  )
}

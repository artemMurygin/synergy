import { Wallet } from '../../../icons'
import { OffersMessage } from './OffersMessage'
import type { CatalogOffers, CourseOffer, ProgramOffer } from './types'

const NBSP = ' '
const AMOUNT_COLUMN = 'w-[92px] shrink-0 text-right'

/** «460 000 ₽»; нет суммы — тире. */
export function formatRub(amount: number | null): string {
  if (amount === null) return '—'
  const grouped = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
  return `${grouped}${NBSP}₽`
}

type Row = { key: string; label: string; note?: string | undefined; amounts: Array<number | null> }
type Group = { name: string; rows: Row[] }

const UNKNOWN_FORMAT = 'Форма обучения не указана'
const COURSE_LABELS = { full: 'Полная цена', installment: 'В рассрочку', lump_sum: 'Единовременно' } as const
const GUARANTEE_NOTE = 'С гарантией трудоустройства'

function join(parts: Array<string | null | undefined>): string {
  return parts.filter((p): p is string => typeof p === 'string' && p !== '').join(', ')
}

function programGroups(offers: ProgramOffer[]): Group[] {
  const groups = new Map<string, Group>()
  offers.forEach((offer, offerIndex) => {
    const name = offer.studyFormat ?? UNKNOWN_FORMAT
    const group = groups.get(name) ?? { name, rows: [] }
    groups.set(name, group)
    offer.prices.forEach((price, priceIndex) => {
      const guarantee = price.kind === 'guarantee'
      group.rows.push({
        key: `${String(offerIndex)}-${String(priceIndex)}`,
        label: join([offer.admissionBase, offer.duration]) || 'Все варианты',
        note: guarantee ? GUARANTEE_NOTE : (offer.notes ?? undefined),
        amounts: [price.firstYear, price.nextYears],
      })
    })
  })
  return [...groups.values()].filter((g) => g.rows.length > 0)
}

function courseGroups(offers: CourseOffer[]): Group[] {
  return offers
    .map((offer, offerIndex) => {
      const hours = typeof offer.hours === 'number' ? `${String(offer.hours)} ч` : offer.hours
      return {
        name: join([offer.tariff, offer.studyFormat, hours, offer.duration]) || 'Курс',
        rows: offer.prices.map((price, priceIndex) => ({
          key: `${String(offerIndex)}-${String(priceIndex)}`,
          label: COURSE_LABELS[price.kind],
          note: offer.notes ?? undefined,
          amounts: [price.amount],
        })),
      }
    })
    .filter((g) => g.rows.length > 0)
}

/** Все цены записи, сгруппированные по форме обучения (программа) или варианту (курс). */
export function PriceList({ offers }: { offers: CatalogOffers }) {
  const program = offers.kind === 'program'
  const groups = offers.kind === 'program' ? programGroups(offers.offers) : courseGroups(offers.offers)
  if (groups.length === 0) {
    return <OffersMessage icon={Wallet} title="Цен в каталоге нет" note="Уточните стоимость в приёмной комиссии." />
  }
  return (
    <div className="flex flex-col gap-[18px]">
      {groups.map((group) => (
        <div key={group.name} role="group" aria-label={group.name} className="flex flex-col">
          <div className="flex items-end gap-3 pb-1.5">
            <p className="min-w-0 flex-1 text-[13px] leading-[1.35] font-semibold text-ink">{group.name}</p>
            {program ? (
              <>
                <span className={`${AMOUNT_COLUMN} text-xs leading-[1.35] text-ink-60`}>1-й год</span>
                <span className={`${AMOUNT_COLUMN} text-xs leading-[1.35] text-ink-60`}>далее, в год</span>
              </>
            ) : null}
          </div>
          <ul className="flex flex-col">
            {group.rows.map((row, index) => (
              <li key={row.key} className={`flex items-center gap-3 py-[9px] ${index > 0 ? 'border-t border-border' : ''}`}>
                <div className="flex min-w-0 flex-1 flex-col gap-px">
                  <span className="text-[13px] leading-[1.35] font-medium text-ink">{row.label}</span>
                  {row.note ? <span className="text-xs leading-[1.35] text-ink-60">{row.note}</span> : null}
                </div>
                {row.amounts.map((amount, i) => (
                  <span
                    key={i}
                    className={`${AMOUNT_COLUMN} text-[13px] leading-[1.35] ${i === 0 ? 'font-semibold text-ink' : 'font-medium text-ink-80'}`}
                  >
                    {formatRub(amount)}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

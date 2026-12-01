import type { SpecComponentProps } from 'generative-frame/spec/react'
import { HighlightedSpan } from '../HighlightedText'
import { BlockStub } from './block-stub'
import { CellValue } from './CellValue'
import { ClampText } from './ClampText'
import { QuickAccess } from './QuickAccess'
import { recordId } from './record-id'
import { Skeleton } from '../../primitives/Skeleton'
import { useCatalogOffers, useHasCatalogOffers } from './offers/use-catalog-offers'
import { toProgramCardData, type ProgramField, type ProgramSection } from './program-data'

function FieldList({ fields }: { fields: ProgramField[] }) {
  return (
    <dl className="flex flex-col gap-2">
      {fields.map((field, index) => (
        <div key={index} className="flex gap-3 text-[13px] leading-[1.4]">
          <dt className="w-[120px] shrink-0 text-ink-60 @[480px]:w-[168px]">
            <HighlightedSpan text={field.label} />
          </dt>
          <dd className="min-w-0 flex-1 font-medium break-words text-ink">
            <CellValue value={field.value} format={field.format} label={field.label} linkify />
          </dd>
        </div>
      ))}
    </dl>
  )
}

const DOCUMENTS_TITLE = 'документы'
const PRICE_TITLE = 'стоимость'

function titleIs(section: ProgramSection, name: string): boolean {
  return section.title.trim().toLowerCase() === name
}

function Section({ section }: { section: ProgramSection }) {
  return (
    <section role="group" aria-label={section.title} className="flex flex-col gap-2 border-t border-border pt-3.5">
      <h4 className="text-[13px] font-semibold break-words">
        <HighlightedSpan text={section.title} />
      </h4>
      {section.fields.length > 0 && <FieldList fields={section.fields} />}
      {section.text !== undefined && <ClampText text={section.text} lines={4} className="text-ink-80" linkify />}
    </section>
  )
}

function QuickAccessSkeleton() {
  return (
    <div role="status" aria-label="Загрузка" className="flex flex-col gap-3 pb-2">
      <Skeleton className="h-[55px] w-full rounded-md" />
      <Skeleton className="h-[59px] w-full rounded-md bg-surface-alt" />
    </div>
  )
}

type CardData = NonNullable<ReturnType<typeof toProgramCardData>>

function ProgramCardView({ data }: { data: CardData }) {
  const rid = recordId(data.id, data.subtitle)
  const hasProvider = useHasCatalogOffers()
  const state = useCatalogOffers(hasProvider ? rid : null, true)
  const loaded = state.status === 'ready'
  const loading = state.status === 'loading'
  // Once the catalog answered, its documents and price replace the agent sections of the same name.
  const sections = loaded
    ? data.sections.filter((s) => !titleIs(s, DOCUMENTS_TITLE) && !titleIs(s, PRICE_TITLE))
    : data.sections
  // Without catalog data the agent «Документы» section goes to the top, right under the title.
  const lifted = !loaded && !loading ? data.sections.find((s) => titleIs(s, DOCUMENTS_TITLE)) : undefined
  const rest = lifted ? sections.filter((s) => s !== lifted) : sections
  return (
    <div className="@container flex w-full max-w-full min-w-0 flex-col gap-3.5 rounded-md border border-border bg-surface p-4 font-chat text-ink">
      <div className="flex flex-col gap-1">
        <h3 className="text-lg leading-[1.25] font-semibold break-words">
          <HighlightedSpan text={data.title} />
        </h3>
        {data.subtitle !== undefined && (
          <p className="text-[13px] break-words text-ink-60">
            <HighlightedSpan text={data.subtitle} />
          </p>
        )}
      </div>
      {loading && <QuickAccessSkeleton />}
      {state.status === 'ready' && rid && (
        <QuickAccess offers={state.offers} id={rid} title={data.title} subtitle={data.subtitle} />
      )}
      {lifted && <Section section={lifted} />}
      {data.fields.length > 0 && <FieldList fields={data.fields} />}
      {rest.map((section, index) => (
        <Section key={index} section={section} />
      ))}
    </div>
  )
}

/** Program card of the catalog: title, subtitle, documents and price on top, "label: value" fields and sections; values wrap, never widen the chat. */
export function ProgramCard({ props }: SpecComponentProps) {
  const data = toProgramCardData(props)
  // No title, or every field the agent sent was unusable: show the stub instead of a card with a bare heading.
  if (!data || (data.suppliedFields > 0 && data.fields.length === 0 && data.sections.every((s) => s.fields.length === 0 && s.text === undefined))) {
    return <BlockStub reason="invalid-props" />
  }
  return <ProgramCardView data={data} />
}

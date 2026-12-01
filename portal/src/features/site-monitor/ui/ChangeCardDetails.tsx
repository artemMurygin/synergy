import { useQuery } from '@tanstack/react-query'
import { pageTitle } from '../model/page-groups'
import { isSiteMonitorNotFound } from '../model/site-monitor.errors'
import { CARD_ERROR_LABEL, CARD_LOADING_LABEL, CARD_NOT_FOUND_LABEL, SECTION_TITLES } from '../model/site-monitor.labels'
import { cardQuery } from '../model/site-monitor.queries'
import { BlockDiff } from './BlockDiff'
import { MetaTable } from './MetaTable'

export interface ChangeCardDetailsProps {
  date: string
  cardId: string
}

function Title({ children }: { children: string }) {
  return <h3 className="text-xs font-bold tracking-[0.03em] text-ink-60">{children}</h3>
}

function outsideText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/* The expanded part of a change card (frame F14GV; narrow screen WPaIO): pages, meta tags, blocks. */
export function ChangeCardDetails({ date, cardId }: ChangeCardDetailsProps) {
  const query = useQuery(cardQuery(date, cardId))

  if (query.isError && (!query.data || isSiteMonitorNotFound(query.error))) {
    return (
      <p role="status" className="py-3 text-sm text-ink-60">
        {isSiteMonitorNotFound(query.error) ? CARD_NOT_FOUND_LABEL : CARD_ERROR_LABEL}
      </p>
    )
  }
  if (!query.data) {
    return (
      <p role="status" className="py-3 text-sm text-ink-60">
        {CARD_LOADING_LABEL}
      </p>
    )
  }

  const card = query.data
  const outside = card.outside ? Object.entries(card.outside) : []

  return (
    <div className="flex flex-col gap-4">
      {card.pages.length > 0 ? (
        <section className="flex flex-col gap-2">
          <Title>{SECTION_TITLES.pages}</Title>
          <ul className="flex flex-col gap-1">
            {card.pages.map((page) => (
              <li key={page.url} className="min-w-0 text-xs">
                <a href={page.url} target="_blank" rel="noopener noreferrer" className="break-all text-info hover:underline">
                  {pageTitle(page.title) ?? page.url}
                </a>
                {pageTitle(page.title) !== null ? <span className="ml-2 break-all font-mono text-ink-60">{page.url.replace(/^https?:\/\//, '')}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {card.meta.length > 0 ? (
        <section className="flex flex-col gap-2">
          <Title>{SECTION_TITLES.meta}</Title>
          <MetaTable meta={card.meta} />
        </section>
      ) : null}
      {card.blocks.length > 0 ? (
        <section className="flex flex-col gap-2">
          <Title>{SECTION_TITLES.blocks}</Title>
          {card.blocks.map((block) => (
            <BlockDiff key={block.key} date={date} cardId={card.id} block={block} />
          ))}
        </section>
      ) : null}
      {outside.length > 0 ? (
        <section className="flex flex-col gap-2">
          <Title>{SECTION_TITLES.outside}</Title>
          <dl className="flex flex-col gap-1 text-sm text-ink-80">
            {outside.map(([key, value]) => (
              <div key={key} className="flex min-w-0 gap-2">
                <dt className="min-w-0 max-w-[45%] font-semibold [overflow-wrap:anywhere]">{key}:</dt>
                <dd className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span>{outsideText(value)}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  )
}

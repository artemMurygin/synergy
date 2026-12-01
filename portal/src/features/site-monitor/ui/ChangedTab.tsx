import { useInfiniteQuery } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { cardsInfiniteQuery, CARDS_PAGE_SIZE } from '../model/site-monitor.queries'
import { FILTER_SUBSTANTIVE_LABEL, filterSearchLabel, filterSectionLabel, filterTagLabel, showMoreCardsLabel } from '../model/site-monitor.labels'
import type { ReportOverview } from '../model/site-monitor.schema'
import { useIsNarrow } from '../model/use-is-narrow'
import { useReportParams } from '../model/use-report-params'
import { CardDialog } from './CardDialog'
import { ChangeCardItem } from './ChangeCardItem'
import { ConnectionBanner } from './ConnectionBanner'
import { ChangeFilters, hasActiveFilters, type ChangeFiltersPatch } from './ChangeFilters'
import { ChangedMobileFilters } from './MobileFilters'
import { MobileCard } from './MobileCard'

export interface ChangedTabStateProps {
  kind: 'empty' | 'filtered' | 'error'
  date: string
  filters?: readonly string[]
  onReset: () => void
  onRetry?: () => void
}

interface ChangedTabProps {
  date: string
  overview: ReportOverview
  /** the report request itself lost the connection: SiteMonitorReport already shows the banner */
  reportOffline: boolean
  slots: {
    /** the contents of the open card (ChangeCardDetails) */
    details: (cardId: string) => ReactNode
    /** the empty list (ReportState) */
    state: (props: ChangedTabStateProps) => ReactNode
  }
}

/** The "Изменённые" tab: filters, portions of 50 cards, the open card kept in the address. */
export function ChangedTab({ date, overview, reportOffline, slots }: ChangedTabProps) {
  const { params, setParams, closeCard, resetFilters } = useReportParams()
  const narrow = useIsNarrow()
  const filters = useMemo(
    () => ({ tags: params.tags, substantive: params.substantive, section: params.section ?? undefined, q: params.q }),
    [params.tags, params.substantive, params.section, params.q]
  )
  const query = useInfiniteQuery(cardsInfiniteQuery(date, filters))
  const onChange = useCallback((patch: ChangeFiltersPatch) => setParams(patch), [setParams])

  const cardView = narrow && params.card !== null
  const listScroll = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (typeof window.scrollTo !== 'function') return
    if (cardView) window.scrollTo(0, 0)
    else if (listScroll.current !== null) {
      window.scrollTo(0, listScroll.current)
      listScroll.current = null
    }
  }, [cardView])
  const openCard = (id: string) => {
    if (narrow) listScroll.current = window.scrollY
    setParams({ card: id })
  }

  const pages = query.data?.pages ?? []
  const cards = pages.flatMap((page) => page.items)
  const last = pages[pages.length - 1]
  const total = last?.total ?? 0
  const totalAll = last?.totalAll ?? overview.tabs.changed.cards
  const remaining = Math.max(0, total - cards.length)
  const filtered = hasActiveFilters(params)
  const active = [
    ...params.tags.map(filterTagLabel),
    ...(params.substantive ? [FILTER_SUBSTANTIVE_LABEL] : []),
    ...(params.section ? [filterSectionLabel(params.section)] : []),
    ...(params.q ? [filterSearchLabel(params.q)] : [])
  ]

  if (cardView && params.card !== null) {
    const index = cards.findIndex((card) => card.id === params.card)
    return (
      <MobileCard
        date={date}
        cardId={params.card}
        item={index >= 0 ? cards[index] : undefined}
        position={index >= 0 ? index + 1 : null}
        total={total}
        onBack={closeCard}
        details={slots.details(params.card)}
      />
    )
  }

  return (
    <div className={cn('flex flex-col', narrow ? 'gap-3' : 'gap-5')}>
      {narrow ? (
        <ChangedMobileFilters
          date={date}
          tags={overview.tags}
          sections={overview.sections}
          params={params}
          shown={total}
          total={totalAll}
          onChange={onChange}
          onReset={resetFilters}
        />
      ) : (
        <ChangeFilters
          tags={overview.tags}
          sections={overview.sections}
          params={params}
          shown={total}
          total={totalAll}
          onChange={onChange}
          onReset={resetFilters}
        />
      )}
      {query.isError && cards.length === 0 ? (
        slots.state({ kind: 'error', date, onReset: resetFilters, onRetry: () => void query.refetch() })
      ) : query.isPending ? (
        <p role="status" className="text-sm text-ink-60">
          Загрузка…
        </p>
      ) : cards.length === 0 ? (
        slots.state({ kind: filtered ? 'filtered' : 'empty', date, filters: active, onReset: resetFilters })
      ) : (
        <>
          {query.isError && !reportOffline && (
            <ConnectionBanner
              loadedAt={new Date(query.dataUpdatedAt)}
              onRetry={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}
            />
          )}
          {/* two columns when the content is wide enough */}
          <div className="@container">
            <div data-testid="cards-grid" className="grid grid-cols-1 gap-3 @4xl:grid-cols-2">
              {cards.map((item) => (
                <ChangeCardItem key={item.id} item={item} onOpen={() => openCard(item.id)} />
              ))}
            </div>
          </div>
          {query.hasNextPage && (
            <div className="flex justify-center py-1">
              <Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                {showMoreCardsLabel(Math.min(CARDS_PAGE_SIZE, remaining))}
              </Button>
            </div>
          )}
        </>
      )}
      {params.card !== null && (
        <CardDialog
          key={params.card}
          date={date}
          cardId={params.card}
          item={cards.find((card) => card.id === params.card)}
          onClose={closeCard}
          details={slots.details(params.card)}
        />
      )}
    </div>
  )
}

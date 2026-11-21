import { useMemo, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Pagination } from '@/components/ui/pagination'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  countSkillStatuses,
  filterSkillGroups,
  SkillPanel,
  SkillsByAgentTable,
  SkillsTable,
  SkillsToolbar,
  SkillSummaryTiles,
  useSkillPanelParam,
} from '@/features/skills'
import type { SkillStatus } from '@/lib/schemas'
import { useSkillCounts, useSkills, useSkillsByAgent } from './use-skills'
import { useViewParam } from './use-view-param'

const VIEW_OPTIONS = [
  { value: 'skills', label: 'По навыкам' },
  { value: 'agents', label: 'По агентам' },
] as const

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="text-sm text-ink-60">
      {children}
    </p>
  )
}

function ErrorBlock({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert title="Не удалось загрузить навыки">{message}</Alert>
      <Button variant="outline" onClick={onRetry}>
        Повторить
      </Button>
    </div>
  )
}

export function SkillsPage() {
  const [filter, setFilter] = useState<SkillStatus | undefined>()
  const [pageNo, setPageNo] = useState(0)
  const [search, setSearch] = useState('')
  const [product, setProduct] = useState<string | undefined>()
  const { view, setView } = useViewParam({ onChange: () => setPageNo(0) })
  const { hrefFor, linkState } = useSkillPanelParam()
  const agentsView = view === 'agents'
  const query = useSkills(filter, pageNo, !agentsView)
  const counts = useSkillCounts(!agentsView)
  const byAgent = useSkillsByAgent(agentsView)
  const data = query.data
  const allGroups = useMemo(() => byAgent.data?.groups ?? [], [byAgent.data])
  const groups = useMemo(
    () => filterSkillGroups(allGroups, { status: filter, productId: product, search }),
    [allGroups, filter, product, search],
  )
  const agentCounts = useMemo(() => {
    const c = countSkillStatuses(allGroups.flatMap((g) => g.skills))
    return { total: c.all, byStatus: c }
  }, [allGroups])
  const agentProducts = useMemo(
    () =>
      [...new Map(allGroups.flatMap((g) => g.products).map((p) => [p.id, p.name])).entries()].map(
        ([id, name]) => ({ id, name }),
      ),
    [allGroups],
  )
  const reset = () => {
    setFilter(undefined)
    setSearch('')
    setProduct(undefined)
    setPageNo(0)
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-[32px] font-bold leading-[41px] tracking-[-0.6px] text-ink">
            Навыки
          </h1>
          <p className="text-sm leading-4 text-ink-60">
            Двигайте статус навыка — привязанные заявки и их авторы обновятся сами.
          </p>
        </div>
        <div className="flex w-full flex-col gap-3 min-[640px]:w-auto min-[640px]:flex-row min-[640px]:items-center">
          <SegmentedControl
            aria-label="Вид списка навыков"
            options={VIEW_OPTIONS}
            value={view}
            onChange={setView}
            fullWidth
            className="min-[640px]:w-auto"
          />
          <label className="flex h-11 w-full items-center gap-2.5 rounded-md border border-border-strong bg-surface px-4 focus-within:ring-2 focus-within:ring-ring min-[640px]:w-[300px]">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-[18px] shrink-0 text-ink-40"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              aria-label="Поиск навыка или агента"
              placeholder="Поиск навыка или агента"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-0 flex-1 bg-transparent [&::-webkit-search-cancel-button]:hidden font-sans text-[15px] text-ink outline-none placeholder:text-ink-40"
            />
          </label>
        </div>
      </div>
      {agentsView ? (
        byAgent.isInitialLoad ? (
          <Message>Загружаем навыки…</Message>
        ) : byAgent.isError && !byAgent.data ? (
          <ErrorBlock message={byAgent.error.message} onRetry={() => void byAgent.refetch()} />
        ) : (
          <div className="flex flex-col gap-6">
            {!filter && !search.trim() && !product ? (
              <SkillSummaryTiles counts={agentCounts} />
            ) : null}
            <div className="relative overflow-hidden rounded-lg bg-surface after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:border after:border-border">
              <SkillsToolbar
                filter={filter}
                onFilterChange={setFilter}
                counts={agentCounts}
                product={product}
                onProductChange={setProduct}
                products={agentProducts}
              />
              {groups.length > 0 ? (
                <SkillsByAgentTable
                  groups={groups}
                  allGroups={allGroups}
                  skillHref={hrefFor}
                  linkState={linkState}
                />
              ) : (
                <div className="flex flex-col items-center gap-3 border-t border-border px-5 py-12">
                  <p className="font-display text-xl font-semibold leading-[26px] text-ink">
                    Ничего не нашлось
                  </p>
                  <p className="text-sm leading-4 text-ink-60">Нет навыков с такими фильтрами.</p>
                  <Button variant="outline" className="h-10" onClick={reset}>
                    Сбросить фильтры
                  </Button>
                </div>
              )}
            </div>
          </div>
        )
      ) : query.isPending ? (
        <p role="status" className="text-sm text-ink-60">
          Загружаем навыки…
        </p>
      ) : query.isError && !data ? (
        <div className="flex flex-col items-start gap-3">
          <Alert title="Не удалось загрузить навыки">{query.error.message}</Alert>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Повторить
          </Button>
        </div>
      ) : (
        <SkillsTable
          items={data?.items ?? []}
          filter={filter}
          counts={counts}
          search={search}
          product={product}
          onProductChange={setProduct}
          onFilterChange={(next) => {
            setFilter(next)
            setPageNo(0)
          }}
          skillHref={hrefFor}
          linkState={linkState}
          onReset={reset}
        />
      )}
      {!agentsView && data ? (
        <Pagination
          page={pageNo}
          pageSize={data.limit}
          total={data.total}
          onPageChange={setPageNo}
        />
      ) : null}
      <SkillPanel />
    </section>
  )
}

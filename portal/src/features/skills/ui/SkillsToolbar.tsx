import type { SkillStatus } from '@/lib/schemas'
import { SKILL_STATUS_LABEL } from '@/lib/status-labels'
import { cn } from '@/lib/utils'
import { chipClass, STATUS_ORDER, type SkillCounts } from './SkillsTable'

export interface SkillsToolbarProps {
  filter: SkillStatus | undefined
  onFilterChange: (filter: SkillStatus | undefined) => void
  counts: SkillCounts
  product: string | undefined
  onProductChange: (product: string | undefined) => void
  products: readonly { id: string; name: string }[]
}

/** Status chips and the product select over the "По агентам" list (the same look as the SkillsTable toolbar). */
export function SkillsToolbar({ filter, onFilterChange, counts, product, onProductChange, products }: SkillsToolbarProps) {
  const chips: { value: SkillStatus | undefined; label: string; count: number }[] = [
    { value: undefined, label: 'Все', count: counts.total },
    ...STATUS_ORDER.map((s) => ({ value: s, label: SKILL_STATUS_LABEL[s], count: counts.byStatus[s] }))
  ]
  return (
    <div className="flex flex-wrap items-center gap-2 px-5 py-3.5">
      <div role="group" aria-label="Статус навыка" className="flex flex-wrap items-center gap-2">
        {chips.map((chip) => (
          <button
            key={chip.value ?? 'all'}
            type="button"
            aria-pressed={filter === chip.value}
            onClick={() => onFilterChange(chip.value)}
            className={cn(chipClass, filter === chip.value ? 'border-ink bg-ink text-white' : 'border-border-strong bg-surface text-ink hover:bg-surface-alt')}
          >
            {`${chip.label} · ${String(chip.count)}`}
          </button>
        ))}
      </div>
      <div className="relative ml-auto max-[639px]:w-full">
        <select
          aria-label="Продукт"
          value={product ?? ''}
          onChange={(e) => onProductChange(e.target.value || undefined)}
          className={cn(chipClass, 'appearance-none border-border-strong bg-surface pr-[40px] text-ink max-[639px]:w-full')}
        >
          <option value="">Все продукты</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute right-[17px] top-1/2 size-3.5 -translate-y-1/2 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
    </div>
  )
}

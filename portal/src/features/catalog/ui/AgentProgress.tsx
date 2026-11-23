import { cn } from '@/lib/utils'

/** "Запущено X из Y" and a progress track; at X = 0 the track has no fill. */
export function AgentProgress({ launched, total, className }: { launched: number; total: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-xs font-semibold text-ink-80">{`Запущено ${launched} из ${total}`}</span>
      <div
        role="progressbar"
        aria-label="Запущено навыков"
        aria-valuemin={0}
        aria-valuenow={launched}
        aria-valuemax={total}
        className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-sunken"
      >
        {launched > 0 ? <div className="h-full rounded-pill bg-success" style={{ width: `${Math.round((launched / total) * 100)}%` }} /> : null}
      </div>
    </div>
  )
}

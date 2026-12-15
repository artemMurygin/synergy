import { computeLatencyBreakdown, type LatencyMetric } from '@shared/contracts'
import type { PrompterTranscriptTurn } from '../model/usePrompterStore'

export interface LatencyTelemetryTableProps {
  metrics: LatencyMetric[]
  turns?: PrompterTranscriptTurn[]
}

function formatExcerpt(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= 28) return `«${trimmed}»`
  return `«…${trimmed.slice(-26)}»`
}

function getTotalColorClass(totalMs: number): string {
  if (totalMs <= 1200) return 'text-[var(--t-success)]'
  if (totalMs <= 2000) return 'text-[var(--t-warning)]'
  return 'text-[var(--t-brand-red)]'
}

/**
 * Displays T0->T4 stage-by-stage latency measurements (VAD, STT, TTFT, Total)
 * for each client utterance and the average time-to-first-token.
 */
export function LatencyTelemetryTable({ metrics, turns = [] }: LatencyTelemetryTableProps) {
  const turnMap = new Map(turns.map((t) => [t.turnId, t]))

  const rows = metrics.map((metric, idx) => {
    const breakdown = computeLatencyBreakdown(metric)
    const turn = turnMap.get(metric.turnId)
    return {
      metric,
      index: idx + 1,
      excerpt: turn ? formatExcerpt(turn.text) : `Реплика ${metric.turnId}`,
      breakdown
    }
  })

  const avgTotalMs =
    rows.length > 0
      ? Math.round(
          rows.reduce((sum, r) => sum + r.breakdown.totalToFirstTokenMs, 0) / rows.length
        )
      : null

  return (
    <section className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--t-border)] bg-[var(--t-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold leading-tight text-[var(--t-ink)]">
          Телеметрия задержек (T0 → T4)
        </h2>
        <span className="rounded-full bg-[var(--t-success-soft)] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[var(--t-success)]">
          {avgTotalMs !== null
            ? `Среднее до подсказки: ${avgTotalMs} мс`
            : 'Ожидание замеров'}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-[8px] bg-[var(--t-surface-sunken)] px-3 py-2.5 text-[12px] text-[var(--t-ink-60)]">
          Метрики появятся после первой завершённой реплики клиента.
        </div>
      ) : (
        <div className="flex max-h-44 flex-col gap-1.5 overflow-y-auto pr-0.5">
          {rows.map(({ metric, index, excerpt, breakdown }) => (
            <div
              key={metric.turnId}
              className="flex items-center justify-between gap-2 rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-2 text-[12px]"
            >
              <span className="min-w-0 flex-1 truncate font-medium text-[var(--t-ink)]">
                #{index} {excerpt}
              </span>
              <div className="flex shrink-0 items-center gap-3 tabular-nums">
                <span className="text-[var(--t-ink-60)]">
                  VAD {Math.round(breakdown.vadSilenceMs)} мс
                </span>
                <span className="text-[var(--t-ink-60)]">
                  STT {Math.round(breakdown.sttFinalMs)} мс
                </span>
                <span className="text-[var(--t-ink-60)]">
                  TTFT {Math.round(breakdown.llmTtftMs)} мс
                </span>
                <span
                  className={`min-w-[54px] text-right font-bold ${getTotalColorClass(
                    breakdown.totalToFirstTokenMs
                  )}`}
                >
                  {Math.round(breakdown.totalToFirstTokenMs)} мс
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

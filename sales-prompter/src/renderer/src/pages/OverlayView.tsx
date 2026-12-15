import { useEffect, useState } from 'react'
import { computeLatencyBreakdown, type LatencyMetric, type ObjectionRule } from '@shared/contracts'
import { formatPlaybackTime } from '../features/audio-player'
import {
  OverlaySuggestionCard,
  type PrompterSessionStatus,
  type PrompterTranscriptTurn
} from '../features/live-prompter'

export interface OverlayViewProps {
  currentStage: string
  turns: PrompterTranscriptTurn[]
  suggestionText: string
  isStreamingSuggestion: boolean
  metrics: LatencyMetric[]
  objections: ObjectionRule[]
  sessionStatus: PrompterSessionStatus
  currentTimeSec: number
  durationSec: number
  onSwitchToStudio: () => void
}

/**
 * Compact always-on-top Overlay panel (380x540) displaying the active funnel stage,
 * latest utterances, streaming LLM suggestion, latency pill, and quick objection chips.
 */
export function OverlayView({
  currentStage,
  turns,
  suggestionText,
  isStreamingSuggestion,
  metrics,
  objections,
  sessionStatus,
  currentTimeSec,
  durationSec,
  onSwitchToStudio
}: OverlayViewProps) {
  const [selectedObjectionId, setSelectedObjectionId] = useState<string | null>(null)

  useEffect(() => {
    if (isStreamingSuggestion || suggestionText) {
      setSelectedObjectionId(null)
    }
  }, [isStreamingSuggestion, suggestionText])

  const lastClientTurn = [...turns].reverse().find((t) => t.speaker === 'client')
  const lastManagerTurn = [...turns].reverse().find((t) => t.speaker === 'manager')

  const lastMetric = metrics.length > 0 ? metrics[metrics.length - 1] : null
  const lastLatencyMs = lastMetric
    ? computeLatencyBreakdown(lastMetric).totalToFirstTokenMs
    : null

  const activeObjection = objections.find((o) => o.id === selectedObjectionId) ?? null
  const displayedSuggestion = activeObjection ? activeObjection.response : suggestionText

  const statusColorClass =
    sessionStatus === 'running'
      ? 'text-[var(--t-success)]'
      : sessionStatus === 'error'
        ? 'text-[var(--t-brand-red)]'
        : 'text-[var(--t-ink-60)]'

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden rounded-[24px] border border-[var(--t-border-strong)] bg-[var(--t-surface)] p-4">
      <header className="flex items-center justify-between gap-2">
        <span className="max-w-[235px] truncate rounded-full bg-[var(--t-brand-red-soft)] px-2.5 py-1 text-[12px] font-semibold text-[var(--t-brand-red)]">
          Этап: {currentStage || 'Ожидание'}
        </span>

        <button
          type="button"
          onClick={onSwitchToStudio}
          className="shrink-0 cursor-pointer rounded-full bg-[var(--t-surface-sunken)] px-2.5 py-1 text-[12px] font-semibold text-[var(--t-ink-80)] transition-colors hover:bg-[var(--t-border)]"
        >
          ⚙ Студия
        </button>
      </header>

      <section className="flex flex-col gap-1 rounded-[12px] bg-[var(--t-surface-sunken)] p-3">
        <span className="text-[11px] font-semibold text-[var(--t-ink-60)]">
          Клиент только что:
        </span>
        <p className="line-clamp-3 text-[13px] leading-snug text-[var(--t-ink)]">
          {lastClientTurn ? `«${lastClientTurn.text}»` : 'Ожидание реплики клиента…'}
        </p>
        {lastManagerTurn && (
          <p className="mt-0.5 truncate text-[11px] text-[var(--t-ink-60)]">
            Менеджер: {lastManagerTurn.text}
          </p>
        )}
      </section>

      <OverlaySuggestionCard
        suggestionText={displayedSuggestion}
        isStreaming={activeObjection ? false : isStreamingSuggestion}
        lastLatencyMs={lastLatencyMs}
      />

      {objections.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {objections.slice(0, 6).map((rule) => {
            const isSelected = rule.id === selectedObjectionId
            return (
              <button
                key={rule.id}
                type="button"
                onClick={() =>
                  setSelectedObjectionId((prev) => (prev === rule.id ? null : rule.id))
                }
                title={rule.response}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                  isSelected
                    ? 'bg-[var(--t-info-soft)] text-[var(--t-info)]'
                    : 'bg-[var(--t-surface-sunken)] text-[var(--t-ink-80)] hover:bg-[var(--t-border)]'
                }`}
              >
                {rule.trigger}
              </button>
            )
          })}
        </div>
      )}

      <footer className="mt-auto flex items-center justify-between pt-1 text-[11px] font-medium">
        <span className={statusColorClass}>● Yandex gRPC • OpenRouter</span>
        <span className="tabular-nums text-[var(--t-ink-60)]">
          {formatPlaybackTime(currentTimeSec)} / {formatPlaybackTime(durationSec)}
        </span>
      </footer>
    </div>
  )
}

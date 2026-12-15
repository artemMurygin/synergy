export interface OverlaySuggestionCardProps {
  suggestionText: string
  isStreaming: boolean
  lastLatencyMs: number | null
}

function splitBullets(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * Highlighted live suggestion card for OverlayView showing streaming LLM
 * bullet points and the response latency pill.
 */
export function OverlaySuggestionCard({
  suggestionText,
  isStreaming,
  lastLatencyMs
}: OverlaySuggestionCardProps) {
  const lines = splitBullets(suggestionText)

  return (
    <section className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--t-info)] bg-[var(--t-info-soft)] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-bold text-[var(--t-info)]">Скажите сейчас:</span>
          {isStreaming && (
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--t-info)]" />
          )}
        </div>

        <span className="rounded-full bg-[var(--t-surface)] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[var(--t-success)]">
          {lastLatencyMs !== null ? `⏱ ${Math.round(lastLatencyMs)} мс` : '⏱ —'}
        </span>
      </div>

      {lines.length === 0 ? (
        <p className="text-[13px] font-medium leading-snug text-[var(--t-ink-60)]">
          Подсказка появится автоматически после реплики клиента или при выборе быстрого возражения ниже.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {lines.map((line, index) => (
            <p
              key={`${index}-${line.slice(0, 12)}`}
              className="text-[13px] font-medium leading-snug text-[var(--t-ink)]"
            >
              {line.startsWith('•') || line.startsWith('-') ? line : `• ${line}`}
            </p>
          ))}
        </div>
      )}
    </section>
  )
}

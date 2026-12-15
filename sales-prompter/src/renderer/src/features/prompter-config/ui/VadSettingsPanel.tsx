import type { VadConfig } from '@shared/contracts'

export interface VadSettingsPanelProps {
  vadConfig: VadConfig
  isReady?: boolean
  error?: string | null
  onChange: (partial: Partial<VadConfig>) => void
}

interface VadSliderRowConfig {
  key: keyof Pick<
    VadConfig,
    'redemptionMs' | 'positiveSpeechThreshold' | 'negativeSpeechThreshold' | 'minSpeechMs'
  >
  label: string
  min: number
  max: number
  step: number
  format: (val: number) => string
}

const VAD_ROWS: VadSliderRowConfig[] = [
  {
    key: 'redemptionMs',
    label: 'Пауза молчания (redemptionMs)',
    min: 100,
    max: 2000,
    step: 50,
    format: (v) => `${v} мс`
  },
  {
    key: 'positiveSpeechThreshold',
    label: 'Порог начала речи (positiveSpeechThreshold)',
    min: 0.1,
    max: 0.95,
    step: 0.05,
    format: (v) => v.toFixed(2)
  },
  {
    key: 'negativeSpeechThreshold',
    label: 'Порог тишины (negativeSpeechThreshold)',
    min: 0.05,
    max: 0.9,
    step: 0.05,
    format: (v) => v.toFixed(2)
  },
  {
    key: 'minSpeechMs',
    label: 'Мин. длительность речи (minSpeechMs)',
    min: 50,
    max: 1000,
    step: 10,
    format: (v) => `${v} мс`
  }
]

/**
 * Silero VAD threshold and timing configuration panel.
 */
export function VadSettingsPanel({
  vadConfig,
  isReady = true,
  error = null,
  onChange
}: VadSettingsPanelProps) {
  return (
    <section className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--t-border)] bg-[var(--t-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold leading-tight text-[var(--t-ink)]">
          Silero VAD (локальная нарезка фраз)
        </h2>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            error
              ? 'bg-[var(--t-brand-red-soft)] text-[var(--t-brand-red)]'
              : isReady
                ? 'bg-[var(--t-success-soft)] text-[var(--t-success)]'
                : 'bg-[var(--t-surface-sunken)] text-[var(--t-ink-60)]'
          }`}
        >
          {error ? 'Ошибка VAD' : isReady ? 'Готов' : 'Инициализация…'}
        </span>
      </div>

      {error && (
        <div className="rounded-[8px] bg-[var(--t-brand-red-soft)] px-2.5 py-1.5 text-[12px] text-[var(--t-brand-red)]">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {VAD_ROWS.map((row) => {
          const value = vadConfig[row.key]
          return (
            <label
              key={row.key}
              className="flex items-center justify-between gap-3 rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--t-ink-80)]">
                {row.label}
              </span>
              <div className="flex shrink-0 items-center gap-2.5">
                <input
                  type="range"
                  min={row.min}
                  max={row.max}
                  step={row.step}
                  value={value}
                  onChange={(e) => onChange({ [row.key]: Number(e.target.value) })}
                  className="w-24 cursor-pointer accent-[var(--t-brand-red)]"
                />
                <span className="w-14 text-right text-[13px] font-semibold tabular-nums text-[var(--t-ink)]">
                  {row.format(value)}
                </span>
              </div>
            </label>
          )
        })}
      </div>
    </section>
  )
}

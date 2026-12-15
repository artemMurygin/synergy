import { useEffect, useRef } from 'react'
import type { PrompterConfig, VadConfig } from '@shared/contracts'
import { StereoPlayerControls } from '../features/audio-player'
import { PromptAndFunnelEditor, VadSettingsPanel } from '../features/prompter-config'
import {
  LatencyTelemetryTable,
  type PrompterErrorInfo,
  type PrompterSessionStatus,
  type PrompterTranscriptTurn
} from '../features/live-prompter'
import type { LatencyMetric } from '@shared/contracts'

export interface StudioViewProps {
  config: PrompterConfig
  isSavingConfig: boolean
  configError: string | null
  onUpdateConfig: (partial: Partial<PrompterConfig>) => void
  onUpdateVadConfig: (partial: Partial<VadConfig>) => void
  onSaveConfig: () => void | Promise<unknown>

  player: {
    fileName: string | null
    isPlaying: boolean
    isLoading: boolean
    durationSec: number
    currentTimeSec: number
    isMono: boolean
    warning: string | null
    levels: { client: number; manager: number }
    swapChannels: boolean
    onFileSelect: (file: File) => void | Promise<unknown>
    onPlay: () => void | Promise<unknown>
    onPause: () => void
    onSeek: (timeSec: number) => void
    onToggleSwap: () => void
  }

  vadReady: boolean
  vadError: string | null

  sessionStatus: PrompterSessionStatus
  turns: PrompterTranscriptTurn[]
  currentStage: string
  metrics: LatencyMetric[]
  lastError: PrompterErrorInfo | null

  onSwitchToOverlay: () => void
}

/**
 * Full-size Studio screen (1280x860) for configuring prompts, funnel stages,
 * objections, Silero VAD thresholds, testing stereo calls, and inspecting T0->T4 telemetry.
 */
export function StudioView({
  config,
  isSavingConfig,
  configError,
  onUpdateConfig,
  onUpdateVadConfig,
  onSaveConfig,
  player,
  vadReady,
  vadError,
  sessionStatus,
  turns,
  currentStage,
  metrics,
  lastError,
  onSwitchToOverlay
}: StudioViewProps) {
  const transcriptEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns.length])

  return (
    <div className="flex h-full w-full flex-col bg-[var(--t-surface-alt)]">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--t-border)] bg-[var(--t-surface)] px-6">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="truncate text-[18px] font-bold text-[var(--t-ink)]">
            Sales Prompter · Студия
          </h1>
          <span className="hidden rounded-full bg-[var(--t-info-soft)] px-2.5 py-1 text-[12px] font-semibold text-[var(--t-info)] sm:inline-flex">
            Yandex SpeechKit v3 gRPC
          </span>
          <span className="hidden max-w-[240px] truncate rounded-full bg-[var(--t-surface-sunken)] px-2.5 py-1 text-[12px] font-semibold text-[var(--t-ink-80)] md:inline-flex">
            OpenRouter · {config.openRouterModel}
          </span>
          {sessionStatus === 'running' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--t-success-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--t-success)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--t-success)]" />
              Активно
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onSwitchToOverlay}
          className="shrink-0 cursor-pointer rounded-[12px] bg-[var(--t-brand-red)] px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--t-brand-red-hover)]"
        >
          Свернуть в суфлёр ↗
        </button>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-[620px_1fr] lg:overflow-hidden">
        <div className="flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pr-0.5">
          <StereoPlayerControls {...player} />

          <VadSettingsPanel
            vadConfig={config.vadConfig}
            isReady={vadReady}
            error={vadError}
            onChange={onUpdateVadConfig}
          />

          <PromptAndFunnelEditor
            config={config}
            activeStageName={currentStage}
            isSaving={isSavingConfig}
            error={configError}
            onChange={onUpdateConfig}
            onSave={onSaveConfig}
          />
        </div>

        <div className="flex min-h-0 flex-col gap-4">
          <section className="flex min-h-[260px] flex-1 flex-col gap-2.5 overflow-hidden rounded-[16px] border border-[var(--t-border)] bg-[var(--t-surface)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold leading-tight text-[var(--t-ink)]">
                Живой транскрипт (L / R)
              </h2>
              {currentStage && (
                <span className="rounded-full bg-[var(--t-brand-red-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--t-brand-red)]">
                  Этап: {currentStage}
                </span>
              )}
            </div>

            {lastError && (
              <div className="rounded-[8px] bg-[var(--t-brand-red-soft)] px-3 py-2 text-[12px] text-[var(--t-brand-red)]">
                [{lastError.code}] {lastError.message}
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
              {turns.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-[12px] bg-[var(--t-surface-sunken)] p-6 text-center text-[13px] text-[var(--t-ink-60)]">
                  Загрузите стереозапись звонка и нажмите ▶ — здесь появятся реплики Клиента (L) и Менеджера (R).
                </div>
              ) : (
                turns.map((turn) => {
                  const isClient = turn.speaker === 'client'
                  return (
                    <div
                      key={turn.turnId}
                      className={`flex flex-col gap-1 rounded-[12px] p-2.5 ${
                        isClient ? 'bg-[var(--t-info-soft)]' : 'bg-[var(--t-surface-sunken)]'
                      } ${turn.isFinal ? '' : 'opacity-75'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[11px] font-bold ${
                            isClient ? 'text-[var(--t-info)]' : 'text-[var(--t-ink-60)]'
                          }`}
                        >
                          {isClient ? 'Клиент' : 'Менеджер'}
                        </span>
                        {!turn.isFinal && (
                          <span className="text-[10px] font-medium text-[var(--t-ink-60)]">
                            печатает…
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] leading-snug text-[var(--t-ink)]">{turn.text}</p>
                    </div>
                  )
                })
              )}
              <div ref={transcriptEndRef} />
            </div>
          </section>

          <LatencyTelemetryTable metrics={metrics} turns={turns} />
        </div>
      </main>
    </div>
  )
}

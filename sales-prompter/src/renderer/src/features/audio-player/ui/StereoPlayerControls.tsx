import { useRef, type ChangeEvent } from 'react'

export interface StereoPlayerControlsProps {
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

/** Formats seconds as MM:SS for player timestamps. */
export function formatPlaybackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

/**
 * Built-in stereo call player card with Play/Pause, file selection, seek bar,
 * L/R activity levels, and L/R channel swap toggle.
 */
export function StereoPlayerControls({
  fileName,
  isPlaying,
  isLoading,
  durationSec,
  currentTimeSec,
  isMono,
  warning,
  levels,
  swapChannels,
  onFileSelect,
  onPlay,
  onPause,
  onSeek,
  onToggleSwap
}: StereoPlayerControlsProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      void onFileSelect(file)
      e.target.value = ''
    }
  }

  const clientChannelLabel = swapChannels ? 'R' : 'L'
  const managerChannelLabel = swapChannels ? 'L' : 'R'
  const clientActive = levels.client > 0.02
  const managerActive = levels.manager > 0.02
  const hasFile = Boolean(fileName)

  return (
    <section className="flex flex-col gap-3 rounded-[16px] border border-[var(--t-border)] bg-[var(--t-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold leading-tight text-[var(--t-ink)]">
          Встроенный стерео-плеер
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isLoading}
            className="cursor-pointer rounded-full bg-[var(--t-surface-sunken)] px-2.5 py-1 text-[12px] font-semibold text-[var(--t-ink-80)] transition-colors hover:bg-[var(--t-border)] disabled:opacity-50"
          >
            {isLoading ? 'Загрузка…' : 'Выбрать файл'}
          </button>
          <button
            type="button"
            onClick={onToggleSwap}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors ${
              swapChannels
                ? 'bg-[var(--t-brand-red-soft)] text-[var(--t-brand-red)]'
                : 'bg-[var(--t-surface-sunken)] text-[var(--t-ink-60)] hover:text-[var(--t-ink-80)]'
            }`}
          >
            Swap L/R: {swapChannels ? 'Вкл' : 'Выкл'}
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      <div className="flex items-center gap-3 rounded-[12px] bg-[var(--t-surface-sunken)] p-3">
        <button
          type="button"
          onClick={() => (isPlaying ? onPause() : void onPlay())}
          disabled={!hasFile || isLoading}
          aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--t-brand-red)] text-[13px] font-bold text-white transition-colors hover:bg-[var(--t-brand-red-hover)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isPlaying ? '❚❚' : '▶'}
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[13px] font-semibold text-[var(--t-ink)]">
              {fileName ?? 'Аудиофайл не выбран'}
            </span>
            <span className="shrink-0 text-[12px] font-semibold tabular-nums text-[var(--t-ink-60)]">
              {formatPlaybackTime(currentTimeSec)} / {formatPlaybackTime(durationSec)}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={durationSec > 0 ? durationSec : 1}
            step={0.1}
            value={Math.min(currentTimeSec, durationSec || 1)}
            disabled={!hasFile || durationSec <= 0}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Позиция воспроизведения"
            className="h-1.5 w-full cursor-pointer accent-[var(--t-brand-red)] disabled:cursor-not-allowed"
          />

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--t-ink-60)]">
            <span className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  clientActive ? 'bg-[var(--t-info)]' : 'bg-[var(--t-ink-40)]'
                }`}
              />
              {clientChannelLabel}: Клиент ({clientActive ? 'активен' : 'тишина'})
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  managerActive ? 'bg-[var(--t-success)]' : 'bg-[var(--t-ink-40)]'
                }`}
              />
              {managerChannelLabel}: Менеджер ({managerActive ? 'активен' : 'тишина'})
            </span>
          </div>
        </div>
      </div>

      {(isMono || warning) && (
        <div className="rounded-[8px] bg-[var(--t-warning-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--t-warning)]">
          {warning ?? 'Моно-файл: оба канала используют одну дорожку.'}
        </div>
      )}
    </section>
  )
}

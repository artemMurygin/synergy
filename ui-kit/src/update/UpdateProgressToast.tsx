import { Download, RefreshCw, WifiOff, X } from '../icons'

export type UpdateProgressToastProps = {
  variant: 'downloading' | 'ready' | 'error'
  title: string
  description?: string
  percent?: number
  actionLabel?: string
  onAction?: () => void
  onClose?: () => void
  closeLabel?: string
}

const ICONS = { downloading: Download, ready: RefreshCw, error: WifiOff } as const

export function UpdateProgressToast({
  variant,
  title,
  description,
  percent = 0,
  actionLabel,
  onAction,
  onClose,
  closeLabel = 'Закрыть',
}: UpdateProgressToastProps) {
  const Icon = ICONS[variant]
  const value = Math.min(100, Math.max(0, Math.round(percent)))
  const closable = variant === 'error' && onClose
  const showAction = variant !== 'downloading' && actionLabel && onAction
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-6 bottom-40 z-[60] flex w-[380px] max-w-[calc(100vw-48px)] gap-3 rounded-[20px] bg-surface p-3.5 shadow-[0_10px_30px_#00000024]"
    >
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-red-soft text-brand-red">
        <Icon className="size-[18px]" aria-hidden />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="text-sm font-bold text-ink">{title}</div>
        {variant === 'downloading' ? (
          <div className="flex flex-col gap-1.5 pt-1.5">
            <div
              role="progressbar"
              aria-label={title}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={value}
              className="h-1.5 w-full rounded-[3px] bg-surface-alt"
            >
              <div className="h-1.5 rounded-[3px] bg-brand-red" style={{ width: `${String(value)}%` }} />
            </div>
            {description ? <div className="text-xs text-ink-60">{description}</div> : null}
          </div>
        ) : (
          <>
            {description ? <div className="text-[13px] leading-[1.4] text-ink-80">{description}</div> : null}
            {showAction ? (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onAction}
                  className="rounded text-[13px] font-bold text-brand-red outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand-red/40"
                >
                  {actionLabel}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
      {closable ? (
        <button
          type="button"
          aria-label={closeLabel}
          onClick={onClose}
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-alt text-ink-60 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-red/40"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

import { CloudOff } from './icons'

export interface ConnectionBannerProps {
  loadedAt: Date
  onRetry: () => void
}

/** Banner (U3NoiW): the connection was lost while the report is open; the already loaded report stays visible. */
export function ConnectionBanner({ loadedAt, onRetry }: ConnectionBannerProps) {
  const time = loadedAt.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  return (
    <div role="alert" className="flex items-center gap-3 rounded-md bg-warning-soft px-4 py-3">
      <span className="text-warning"><CloudOff /></span>
      <p className="min-w-0 flex-1 text-[13px] text-ink-80">Нет связи с сервером. Показан отчёт, загруженный в {time}.</p>
      <button type="button" onClick={onRetry} className="cursor-pointer text-[13px] font-bold text-warning outline-none focus-visible:underline">
        Повторить
      </button>
    </div>
  )
}

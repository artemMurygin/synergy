import { Server } from '../icons'

export type ServerLineProps = {
  serverUrl: string
  onChangeServer: () => void
}

/** «Сервер: … Изменить» для слота `footer` экранов авторизации (макет RApj2, слот Server Line). */
export function ServerLine({ serverUrl, onChangeServer }: ServerLineProps) {
  return (
    <div className="flex items-center justify-center gap-1.5 text-[13px] text-ink-60">
      <Server className="size-3.5 shrink-0 text-ink-40" aria-hidden />
      <span>Сервер: {serverUrl.replace(/^https?:\/\//, '')}</span>
      <button type="button" className="font-semibold text-brand-red outline-none focus-visible:underline" onClick={onChangeServer}>
        Изменить
      </button>
    </div>
  )
}

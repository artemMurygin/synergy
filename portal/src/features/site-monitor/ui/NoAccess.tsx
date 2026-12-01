import { Lock } from './icons'

/** No `site_monitor.read` permission (or API 403): the section is not opened, access is granted by an administrator. */
export function NoAccess() {
  return (
    <div className="mx-auto flex max-w-[660px] flex-col items-center gap-3 rounded-lg border border-border bg-surface px-8 py-10 text-center">
      <div className="flex size-14 items-center justify-center rounded-pill bg-surface-sunken text-ink-60">
        <Lock />
      </div>
      <h1 className="font-display text-xl font-semibold text-ink">Нет доступа к отчётам монитора сайта</h1>
      <p className="text-sm leading-normal text-ink-60">Доступ к разделу выдаёт администратор. Обратитесь к нему, чтобы открыть отчёты.</p>
    </div>
  )
}

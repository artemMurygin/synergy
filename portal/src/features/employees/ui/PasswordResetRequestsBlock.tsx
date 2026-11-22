import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { PersonAvatar } from '@/components/ui/person-avatar'
import { formatDateTime, formatTime } from '@/lib/format'
import { openPasswordResetRequestsQuery } from '../model/password-reset.queries'
import type { PasswordResetRequest } from '../model/password-reset.schema'
import { usePasswordResetNotice } from '../model/use-password-reset-notice'
import { RejectRequestDialog } from './RejectRequestDialog'

const icon = { 'aria-hidden': true, viewBox: '0 0 24 24', className: 'size-[18px] shrink-0', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/* Reset Request Row: four columns (who, comment, when, actions) once the content is wide enough; stacked without the avatar otherwise. */
function Row({ request, onReject }: { request: PasswordResetRequest; onReject: () => void }) {
  const { employee } = request
  const again = request.lastRequestedAt !== request.createdAt
  const meta = [employee.login, employee.department?.name].filter(Boolean).join(' · ')
  return (
    <li className="flex flex-col gap-2 border-t border-border p-4 @min-[960px]:grid @min-[960px]:grid-cols-[36px_minmax(0,1fr)_minmax(0,1.6fr)_140px_auto] @min-[960px]:items-center @min-[960px]:gap-x-5 @min-[960px]:px-5">
      <PersonAvatar fullName={employee.fullName} className="hidden size-9 text-xs @min-[960px]:inline-flex" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{employee.fullName}</p>
        <p className="text-[13px] text-ink-60 [overflow-wrap:anywhere] @min-[960px]:text-xs">{meta}</p>
      </div>
      {request.comment ? (
        <p className="whitespace-pre-wrap text-sm text-ink-80 [overflow-wrap:anywhere] @min-[960px]:text-[13px]">{request.comment}</p>
      ) : (
        <p className="text-sm text-ink-40 @min-[960px]:text-[13px]">Комментарий не указан</p>
      )}
      <div className="flex flex-wrap items-baseline gap-x-2 @min-[960px]:flex-col @min-[960px]:gap-0.5">
        <p className="text-[13px] font-semibold text-ink">{formatDateTime(request.createdAt)}</p>
        {again ? <p className="text-xs text-ink-60">повторно в {formatTime(request.lastRequestedAt)}</p> : null}
      </div>
      <div className="mt-1 flex items-center gap-2 @min-[960px]:mt-0">
        <Button asChild variant="outline" size="sm" className="h-10 flex-1 px-4 @min-[960px]:h-9 @min-[960px]:flex-none">
          <Link to={`/admin/employees/${employee.id}`}>Открыть карточку</Link>
        </Button>
        <Button variant="ghost" size="sm" className="h-10 px-3 text-ink-60 @min-[960px]:h-9" onClick={onReject}>
          Отклонить
        </Button>
      </div>
    </li>
  )
}

/* "Запросы на сброс пароля" over the employees list: all open requests, no pagination; hidden while empty or loading. */
export function PasswordResetRequestsBlock() {
  const options = openPasswordResetRequestsQuery()
  const query = useQuery(options)
  const [rejecting, setRejecting] = useState<PasswordResetRequest | null>(null)
  const [notice, setNotice] = usePasswordResetNotice(options.queryKey, query.dataUpdatedAt)

  const dialog = <RejectRequestDialog request={rejecting} onClose={() => setRejecting(null)} onNotice={setNotice} />
  const noticeView = notice ? (
    <Alert tone={notice.tone} title={notice.title}>
      {notice.text}
    </Alert>
  ) : null

  if (query.isError && !query.data) {
    return (
      <Alert title="Не удалось загрузить запросы на сброс">
        <Button variant="outline" size="sm" className="mt-2 h-8" onClick={() => void query.refetch()}>
          Повторить
        </Button>
      </Alert>
    )
  }
  const items = query.data?.items ?? []
  if (items.length === 0) return noticeView ? <>{noticeView}{dialog}</> : null

  return (
    <section aria-labelledby="reset-requests-title" className="@container flex flex-col gap-3">
      {noticeView}
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <header className="flex items-center gap-2.5 bg-warning-soft px-4 py-3.5 @min-[960px]:px-5">
          <svg {...icon} className="size-5 shrink-0 text-warning">
            <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
            <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
          </svg>
          <h2 id="reset-requests-title" className="font-display text-[17px] font-bold text-ink">
            Запросы на сброс пароля
          </h2>
          <span className="inline-flex h-5 items-center rounded-pill bg-brand-red px-[7px] text-[11px] font-bold text-white" aria-label={`Открытых запросов: ${query.data?.total ?? items.length}`}>
            {query.data?.total ?? items.length}
          </span>
          <p className="ml-auto hidden text-xs text-ink-60 @min-[960px]:block">Временный пароль выдаётся в карточке сотрудника, в блоке «Доступ»</p>
        </header>
        {query.isError ? (
          <div className="px-4 pt-3 @min-[960px]:px-5">
            <Alert title="Не удалось обновить запросы">
              <Button variant="outline" size="sm" className="mt-2 h-8" onClick={() => void query.refetch()}>
                Повторить
              </Button>
            </Alert>
          </div>
        ) : null}
        <ul>
          {items.map((request) => (
            <Row key={request.id} request={request} onReject={() => setRejecting(request)} />
          ))}
        </ul>
      </div>
      {dialog}
    </section>
  )
}

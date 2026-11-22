import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { PersonAvatar } from '@/components/ui/person-avatar'
import { formatDateTime } from '@/lib/format'
import { openPasswordResetRequestsQuery } from '../model/password-reset.queries'
import type { PasswordResetRequest } from '../model/password-reset.schema'
import { usePasswordResetNotice } from '../model/use-password-reset-notice'
import { RejectRequestDialog } from './RejectRequestDialog'

const icon = { 'aria-hidden': true, viewBox: '0 0 24 24', className: 'size-[18px] shrink-0', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function Row({ request, onReject }: { request: PasswordResetRequest; onReject: () => void }) {
  const { employee } = request
  const again = request.lastRequestedAt !== request.createdAt
  const meta = [employee.login, employee.department?.name].filter(Boolean).join(' · ')
  return (
    <li className="flex flex-col gap-3 border-t border-border px-5 py-4 min-[768px]:flex-row min-[768px]:items-center min-[768px]:gap-4">
      <PersonAvatar fullName={employee.fullName} className="hidden size-9 text-xs min-[768px]:inline-flex" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="break-words text-sm font-semibold text-ink">{employee.fullName}</p>
        <p className="break-words text-xs text-ink-60">{meta}</p>
        {request.comment ? (
          <p className="whitespace-pre-wrap break-words text-[13px] text-ink-80">{request.comment}</p>
        ) : (
          <p className="text-[13px] text-ink-40">Комментарий не указан</p>
        )}
        <p className="text-xs text-ink-60">
          Запрошено {formatDateTime(request.createdAt)}
          {again ? `, повторно ${formatDateTime(request.lastRequestedAt)}` : ''}
        </p>
      </div>
      <div className="flex flex-col gap-2 min-[768px]:flex-row min-[768px]:items-center">
        <Button asChild variant="outline" size="sm" className="h-9 w-full min-[768px]:w-auto">
          <Link to={`/admin/employees/${employee.id}`}>Открыть карточку</Link>
        </Button>
        <Button variant="ghost" size="sm" className="h-9 w-full text-ink-60 min-[768px]:w-auto" onClick={onReject}>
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
    <section aria-labelledby="reset-requests-title" className="flex flex-col gap-3">
      {noticeView}
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <header className="flex items-center gap-2.5 bg-warning-soft px-5 py-3.5">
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
          <p className="ml-auto hidden text-xs text-ink-60 min-[768px]:block">Временный пароль выдаётся в карточке сотрудника, в блоке «Доступ»</p>
        </header>
        {query.isError ? (
          <div className="px-5 pt-3">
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

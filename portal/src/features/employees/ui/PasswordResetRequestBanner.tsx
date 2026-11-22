import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatDateTime, formatTime } from '@/lib/format'
import { openPasswordResetRequestsQuery } from '../model/password-reset.queries'
import { usePasswordResetNotice } from '../model/use-password-reset-notice'
import { RejectRequestDialog } from './RejectRequestDialog'

/* Under the card header: the open request of this employee (time, comment) with "Отклонить запрос". Resetting is in "Доступ" below. */
export function PasswordResetRequestBanner({ employeeId }: { employeeId: string }) {
  const options = openPasswordResetRequestsQuery({ employeeId })
  const query = useQuery(options)
  const [rejecting, setRejecting] = useState(false)
  const [notice, setNotice] = usePasswordResetNotice(options.queryKey, query.dataUpdatedAt)
  const request = query.data?.items[0] ?? null

  const noticeView = notice ? (
    <Alert tone={notice.tone} title={notice.title}>
      {notice.text}
    </Alert>
  ) : null
  if (!request) return noticeView

  const again = request.lastRequestedAt !== request.createdAt
  return (
    <>
      {noticeView}
      <section aria-label="Запрос на сброс пароля" className="flex flex-col gap-3 rounded-lg bg-warning-soft p-4 min-[768px]:flex-row min-[768px]:items-start min-[768px]:justify-between min-[768px]:p-5">
        <div className="flex min-w-0 flex-1 gap-3">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="hidden size-5 shrink-0 text-warning min-[768px]:block" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
            <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
          </svg>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h2 className="font-display text-[17px] font-bold text-ink">Сотрудник просит сбросить пароль</h2>
            <p className="text-[13px] text-ink-80">
              Запрошено {formatDateTime(request.createdAt)}
              {again ? `, повторно в ${formatTime(request.lastRequestedAt)}` : ''}
            </p>
            {request.comment ? (
              <div className="flex flex-col gap-0.5 rounded-md bg-surface/70 px-3 py-2">
                <span className="text-xs font-semibold text-ink-60">Комментарий сотрудника</span>
                <p className="whitespace-pre-wrap break-words text-[13px] text-ink">{request.comment}</p>
              </div>
            ) : null}
            <p className="text-xs text-ink-60">Сбросить пароль можно в блоке «Доступ» ниже</p>
          </div>
        </div>
        <Button variant="outline" size="sm" className="h-9 w-full gap-1.5 min-[768px]:w-auto" onClick={() => setRejecting(true)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="hidden size-4 min-[768px]:block" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="m15 9-6 6M9 9l6 6" />
          </svg>
          Отклонить запрос
        </Button>
      </section>
      <RejectRequestDialog request={rejecting ? request : null} onClose={() => setRejecting(false)} onNotice={setNotice} />
    </>
  )
}

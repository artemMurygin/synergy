import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatDateAtTime, formatTime } from '@/lib/format'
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
      <section aria-label="Запрос на сброс пароля" className="@container rounded-lg bg-warning-soft">
        <div className="flex gap-4 p-4 @min-[560px]:p-5">
          <span aria-hidden="true" className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-surface text-warning @min-[560px]:inline-flex">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
              <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
            </svg>
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-[17px] font-bold text-ink">Сотрудник просит сбросить пароль</h2>
              <p className="text-[13px] text-ink-60">
                Запрошено {formatDateAtTime(request.createdAt)}
                {again ? `, повторно в ${formatTime(request.lastRequestedAt)}` : ''}
              </p>
            </div>
            {request.comment ? (
              <div className="flex flex-col gap-1 rounded-md bg-surface px-3.5 py-3">
                <span className="text-xs font-semibold text-ink-60">Комментарий сотрудника</span>
                <p className="whitespace-pre-wrap text-sm text-ink [overflow-wrap:anywhere]">{request.comment}</p>
              </div>
            ) : null}
            <div className="flex flex-col gap-3 @min-[560px]:flex-row @min-[560px]:items-center @min-[560px]:justify-between">
              <p className="text-xs text-ink-60">Сбросить пароль можно в блоке «Доступ» ниже</p>
              <Button variant="outline" size="sm" className="h-10 w-full shrink-0 gap-2 px-4 @min-[560px]:w-auto" onClick={() => setRejecting(true)}>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <path d="m15 9-6 6M9 9l6 6" />
                </svg>
                Отклонить запрос
              </Button>
            </div>
          </div>
        </div>
      </section>
      <RejectRequestDialog request={rejecting ? request : null} onClose={() => setRejecting(false)} onNotice={setNotice} />
    </>
  )
}

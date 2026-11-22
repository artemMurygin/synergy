import { useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { RESET_PASSWORD_CONFIRM, passwordResetErrorNotice, type PasswordResetNotice } from '../model/password-reset.errors'
import type { Employee } from '../model/employees.schema'
import type { ResetPasswordResult } from '../model/password-reset.schema'
import { useResetPassword } from '../model/use-reset-password'

export interface ResetPasswordActionProps {
  employee: Employee
  /** Receives the one-time password; the page keeps it in its local state only. */
  onReset: (result: ResetPasswordResult) => void
  /** The page shows a failure itself (the card re-renders without this action once the employee is dismissed); without it the notice is shown here. */
  onNotice?: (notice: PasswordResetNotice) => void
}

const KeyIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
  </svg>
)

/* "Сбросить пароль" in the "Доступ" block: asks first (focus on "Отмена"), then issues the temporary password once. */
export function ResetPasswordAction({ employee, onReset, onNotice }: ResetPasswordActionProps) {
  const reset = useResetPassword(employee.id)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<PasswordResetNotice | null>(null)
  const texts = RESET_PASSWORD_CONFIRM(employee.fullName, employee.login)

  async function confirm() {
    setNotice(null)
    try {
      const result = await reset.mutateAsync()
      setConfirming(false)
      onReset(result)
    } catch (error) {
      setConfirming(false)
      const next = passwordResetErrorNotice(error, employee.fullName)
      if (onNotice) onNotice(next)
      else setNotice(next)
    }
  }

  return (
    <>
      {notice ? (
        <Alert tone={notice.tone} title={notice.title} className="basis-full">
          {notice.text}
        </Alert>
      ) : null}
      <Button variant="outline" size="sm" className="h-11 w-full px-4 @min-[300px]:w-auto" onClick={() => setConfirming(true)}>
        <KeyIcon />
        Сбросить пароль
      </Button>
      <ConfirmDialog
        open={confirming}
        title={texts.title}
        description={texts.description}
        confirmLabel={reset.isPending ? 'Сбрасываем…' : texts.confirmLabel}
        pending={reset.isPending}
        icon={<KeyIcon />}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void confirm()}
      >
        {texts.notice ? (
          <Alert tone="warning" title={texts.notice.title}>
            {texts.notice.text}
          </Alert>
        ) : null}
      </ConfirmDialog>
    </>
  )
}

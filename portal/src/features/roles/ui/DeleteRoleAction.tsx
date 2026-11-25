import { useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ApiError } from '@/lib/errors'
import { roleDeleteErrorMessage, roleInUseTitle } from '../model/roles.errors'
import type { Role } from '../model/roles.schema'
import { useDeleteRole } from '../model/use-delete-role'

export interface DeleteRoleActionProps {
  role: Role
  onDeleted: () => void
}

const icon = { 'aria-hidden': true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/* "Удалить роль" with a confirmation (IhiVE, RMtlJ); ROLE_IN_USE (rMkzI, znU0v) names the number and offers only "Закрыть".
   Below 640px the Dialog is a bottom sheet with the action on top. */
export function DeleteRoleAction({ role, onDeleted }: DeleteRoleActionProps) {
  const [open, setOpen] = useState(false)
  const remove = useDeleteRole()
  const inUse = remove.error instanceof ApiError && remove.error.code === 'ROLE_IN_USE' ? remove.error : null
  const otherError = remove.isError && !inUse ? roleDeleteErrorMessage(remove.error, role.name, role.employeeCount) : null

  function close() {
    if (remove.isPending) return
    setOpen(false)
    remove.reset()
  }

  function confirm() {
    remove.mutate(role.id, {
      onSuccess: () => {
        setOpen(false)
        onDeleted()
      }
    })
  }

  return (
    <>
      <Button
        variant="outline"
        className="w-full px-4 text-brand-red min-[640px]:w-auto"
        onClick={() => {
          remove.reset()
          setOpen(true)
        }}
      >
        <svg {...icon} className="size-[18px]">
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
        </svg>
        Удалить роль
      </Button>
      <Dialog
        open={open}
        onClose={close}
        role="alertdialog"
        title={`Удалить роль «${role.name}»?`}
        description="Роль исчезнет из справочника. Удалить можно только роль, которая никому не назначена"
        className="sm:max-w-[440px]"
        icon={
          <svg {...icon} className="size-[22px]">
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
          </svg>
        }
        footer={
          <>
            <Button variant="outline" size="sm" className="h-11" data-autofocus disabled={remove.isPending} onClick={close}>
              {inUse ? 'Закрыть' : 'Отмена'}
            </Button>
            {inUse ? null : (
              <Button size="sm" className="h-11 max-sm:order-first max-sm:h-12 disabled:bg-brand-red disabled:text-surface disabled:opacity-60" disabled={remove.isPending} onClick={confirm}>
                {remove.isPending ? 'Удаляем…' : 'Удалить'}
              </Button>
            )}
          </>
        }
      >
        {inUse ? (
          <Alert tone="error" title={roleInUseTitle(inUse, role.employeeCount)}>
            Откройте их карточки в разделе «Сотрудники», уберите роль и повторите удаление
          </Alert>
        ) : null}
        {otherError ? <Alert tone="error">{otherError}</Alert> : null}
      </Dialog>
    </>
  )
}

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { REJECT_REQUEST_CONFIRM, passwordResetErrorNotice, type PasswordResetNotice } from '../model/password-reset.errors'
import type { PasswordResetRequest } from '../model/password-reset.schema'
import { useRejectPasswordResetRequest } from '../model/use-reject-password-reset-request'

export interface RejectRequestDialogProps {
  /** The request being rejected; null keeps the dialog closed. */
  request: PasswordResetRequest | null
  onClose: () => void
  /** A failed rejection (a 409 "already handled" included) as a notice; null after a successful one drops the previous notice. */
  onNotice: (notice: PasswordResetNotice | null) => void
}

/* The confirmation shared by the requests block and the card banner: focus on "Отмена", nothing is sent until "Отклонить запрос". */
export function RejectRequestDialog({ request, onClose, onNotice }: RejectRequestDialogProps) {
  const reject = useRejectPasswordResetRequest()
  const texts = request ? REJECT_REQUEST_CONFIRM(request.employee.fullName, request.employee.login) : null

  async function confirm() {
    if (!request) return
    try {
      await reject.mutateAsync(request.id)
      onNotice(null)
    } catch (error) {
      onNotice(passwordResetErrorNotice(error, request.employee.fullName))
    } finally {
      onClose()
    }
  }

  return (
    <ConfirmDialog
      open={request !== null}
      title={texts?.title ?? ''}
      description={texts?.description}
      confirmLabel={reject.isPending ? 'Отклоняем…' : (texts?.confirmLabel ?? '')}
      pending={reject.isPending}
      onCancel={onClose}
      onConfirm={() => void confirm()}
    />
  )
}

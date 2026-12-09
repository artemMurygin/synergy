import { Button } from '../primitives/Button'
import { Dialog, DialogContent } from '../primitives/Dialog'

export type UpdateAvailableDialogProps = {
  open: boolean
  version: string
  currentVersion: string
  onAccept: () => void
  onPostpone: () => void
}

export function UpdateAvailableDialog({
  open,
  version,
  currentVersion,
  onAccept,
  onPostpone,
}: UpdateAvailableDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onPostpone()
      }}
    >
      <DialogContent
        title="Доступно обновление"
        className="max-w-[440px] rounded-3xl"
        footer={
          <>
            <Button variant="secondary" onClick={onPostpone}>
              Позже
            </Button>
            <Button onClick={onAccept}>Обновить</Button>
          </>
        }
      >
        <p className="text-sm leading-[1.45] text-ink-80">
          Вышла версия {version}. У вас {currentVersion}.
          <br />
          После загрузки приложение перезапустится. Если нажать «Позже», обновление установится при следующем закрытии.
        </p>
      </DialogContent>
    </Dialog>
  )
}

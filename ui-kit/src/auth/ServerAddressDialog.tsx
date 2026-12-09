import { useId, type SubmitEvent } from 'react'
import { Button } from '../primitives/Button'
import { Dialog, DialogContent } from '../primitives/Dialog'
import { Input } from '../primitives/Input'
import { AuthAlert, AuthField } from './AuthScreen'

export type ServerAddressDialogProps = {
  open: boolean
  value: string
  /** Адрес по умолчанию (со схемой) — в подсказке показывается без схемы. */
  defaultUrl: string
  pending: boolean
  /** Текст ошибки проверки адреса. */
  error?: string
  onChange: (value: string) => void
  onSubmit: () => void
  onReset: () => void
  onOpenChange: (open: boolean) => void
}

const ERROR_HINT = 'Проверьте адрес и что сервер запущен.'

/** Диалог смены адреса сервера (макеты Q7wn7A — ввод, hlXSJ — ошибка). */
export function ServerAddressDialog({ open, value, defaultUrl, pending, error, onChange, onSubmit, onReset, onOpenChange }: ServerAddressDialogProps) {
  const formId = useId()
  const fieldId = useId()

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!pending) onSubmit()
  }

  const footer = (
    <>
      <Button variant="secondary" disabled={pending} onClick={onReset}>
        По умолчанию
      </Button>
      <span className="flex-1" />
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() => {
          onOpenChange(false)
        }}
      >
        Отмена
      </Button>
      <Button type="submit" form={formId} disabled={pending}>
        {pending ? 'Проверяем…' : 'Сохранить'}
      </Button>
    </>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent
        title="Сервер"
        description="Адрес бэкенда, с которым работает Центр Управления. Перед сохранением проверим, что сервер отвечает."
        footer={footer}
      >
        <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-4">
          {error ? <AuthAlert title={error} hint={ERROR_HINT} /> : null}
          <AuthField
            label="Адрес сервера"
            htmlFor={fieldId}
            hint={`При смене сервера нужно войти заново. По умолчанию — ${defaultUrl.replace(/^https?:\/\//, '')}`}
          >
            <Input
              id={fieldId}
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={pending}
              aria-invalid={error ? true : undefined}
              value={value}
              onChange={(e) => {
                onChange(e.target.value)
              }}
            />
          </AuthField>
        </form>
      </DialogContent>
    </Dialog>
  )
}

import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { PermissionGrant } from '@/lib/schemas'
import type { RoleFormErrors } from '../model/roles.errors'
import type { PermissionCatalogItem, Role, RoleInput } from '../model/roles.schema'
import { PermissionMatrix } from './PermissionMatrix'

export const ROLE_NAME_MAX = 100
export const NAME_REQUIRED_MESSAGE = 'Введите название роли'

const ADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000001'

export interface RoleFormProps {
  /** Absent: creation mode */
  role?: Role
  catalog: readonly PermissionCatalogItem[]
  onSubmit: (input: RoleInput) => void
  onCancel?: () => void
  /** Forces the read-only mode; the administrator role is read-only anyway */
  readOnly?: boolean
  isSubmitting?: boolean
  /** Server answers: ROLE_NAME_TAKEN at the name field, the rest in an alert */
  errors?: RoleFormErrors
  /** "Удалить роль" of a custom role, rendered at the left of the footer */
  deleteAction?: ReactNode
}

export const isAdminRole = (role: Role | undefined): boolean => Boolean(role?.system && (role.id === ADMIN_ROLE_ID || role.name === 'admin'))

/* Role card (tFk5r, PgD5z, SQfgd, NvH0K, HwP7t): "Основное" card 360 + "Права" card, footer with the actions.
   Create / custom role / administrator (read-only) / developer and employee (name locked). */
export function RoleForm({ role, catalog, onSubmit, onCancel, readOnly, isSubmitting, errors, deleteAction }: RoleFormProps) {
  const locked = readOnly === true || isAdminRole(role)
  const nameLocked = locked || role?.system === true
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [grants, setGrants] = useState<PermissionGrant[]>(role?.grants ?? [])
  const [localError, setLocalError] = useState<string | undefined>()
  const nameId = useId()
  const focusName = () => document.getElementById(nameId)?.focus()

  const nameError = localError ?? errors?.name
  useEffect(() => {
    if (errors?.name) focusName()
  }, [errors])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (locked || isSubmitting) return
    const trimmed = name.trim()
    if (trimmed === '') {
      setLocalError(NAME_REQUIRED_MESSAGE)
      focusName()
      return
    }
    if (trimmed.length > ROLE_NAME_MAX) {
      setLocalError(`Не длиннее ${String(ROLE_NAME_MAX)} символов`)
      focusName()
      return
    }
    setLocalError(undefined)
    onSubmit({ name: trimmed, description: description.trim(), grants })
  }

  const nameHint = !role ? 'обязательно, уникальное' : nameLocked ? (locked ? 'системная' : 'нельзя переименовать') : 'обязательно, уникальное'
  const notice = isAdminRole(role) ? 'Права администратора изменить нельзя' : role?.system ? 'Системная роль: удалить и переименовать нельзя' : null
  const fieldLocked = 'disabled:bg-surface-sunken disabled:opacity-100'

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      {notice ? (
        <Alert tone="info" role="status">
          {notice}
        </Alert>
      ) : null}
      {errors?.general ? <Alert tone="error">{errors.general}</Alert> : null}
      <div className="flex flex-col gap-6 min-[1024px]:flex-row min-[1024px]:items-start">
        <section className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 min-[1024px]:w-[360px] min-[1024px]:shrink-0 min-[1024px]:p-6">
          <h2 className="font-display text-xl font-bold text-ink">Основное</h2>
          <Input
            id={nameId}
            label="Название"
            hint={nameHint}
            hintClassName="text-ink-60"
            value={name}
            maxLength={ROLE_NAME_MAX + 50}
            placeholder="Например, Руководитель отдела"
            disabled={nameLocked || isSubmitting}
            error={nameError}
            className={fieldLocked}
            onChange={(e) => {
              setName(e.target.value)
              setLocalError(undefined)
            }}
          />
          <Textarea
            label="Описание"
            hint="необязательно"
            hintClassName="text-ink-60"
            value={description}
            placeholder="Коротко: кому и зачем эта роль"
            disabled={locked || isSubmitting}
            className={fieldLocked}
            onChange={(e) => setDescription(e.target.value)}
          />
        </section>
        <section className="flex min-w-0 flex-1 flex-col gap-4 rounded-lg border border-border bg-surface p-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-xl font-bold text-ink">Права</h2>
            <p className="text-sm leading-[1.4] text-ink-60">Область — чьи записи доступны: свои, сотрудников отдела, подчинённых по иерархии или все</p>
          </div>
          <PermissionMatrix catalog={catalog} value={grants} onChange={setGrants} readOnly={locked || isSubmitting} />
        </section>
      </div>
      {locked ? null : (
        <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 min-[640px]:flex-row min-[640px]:items-center">
          {deleteAction ? <div className="min-[640px]:mr-auto">{deleteAction}</div> : <div className="hidden min-[640px]:mr-auto" />}
          <Button variant="ghost" className="max-[639px]:border max-[639px]:border-border-strong max-[639px]:bg-surface" disabled={isSubmitting} onClick={onCancel}>
            Отмена
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Сохраняем…' : role ? 'Сохранить' : 'Создать роль'}
          </Button>
        </div>
      )}
    </form>
  )
}

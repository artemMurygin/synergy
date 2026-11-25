import { useId, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ROLES_LAST_ADMIN_TEXT, ROLES_LAST_ADMIN_TITLE, ROLES_SELF_ADMIN_TEXT, ROLES_SELF_ADMIN_TITLE } from '../model/employee-form-errors'
import { EMPLOYEE_ROLE_ID, type RoleOption } from './role-labels'

export interface RolesEditorProps {
  /** Ids of the roles the server has now */
  value: string[]
  /** The dictionary of roles to choose from */
  roles: RoleOption[]
  onSave: (roleIds: string[]) => void
  saved?: boolean
  /** 409 LAST_ADMIN: the boxes return to the server set */
  lastAdminError?: boolean
  /** 409 ADMIN_SELF_REMOVAL_FORBIDDEN: the boxes return to the server set */
  selfAdminError?: boolean
  error?: string
  pending?: boolean
}

export const ROLES_DELAY_TEXT = 'Изменение вступит в силу не сразу: у сотрудника — после обновления его сессии, в течение нескольких минут'
export const EMPLOYEE_ROLE_DESCRIPTION = 'действует всегда: свои задачи и расшифровки'

function GroupCaption({ children }: { children: string }) {
  return <p className="mt-2 text-[11px] leading-[1.2] font-bold tracking-[0.06em] text-ink-60 uppercase">{children}</p>
}

/* Card "Роли": the dictionary in two groups (system, custom), «Сотрудник» is always on and locked, the delay hint is always
   visible, the whole set is saved at once. */
export function RolesEditor({ value, roles, onSave, saved, lastAdminError, selfAdminError, error, pending }: RolesEditorProps) {
  const hintId = useId()
  const assignable = value.filter((id) => id !== EMPLOYEE_ROLE_ID)
  const serverKey = `${[...assignable].sort().join(',')}|${lastAdminError ? '1' : '0'}|${selfAdminError ? '1' : '0'}`
  const [seenKey, setSeenKey] = useState(serverKey)
  const [selected, setSelected] = useState<string[]>(assignable)

  if (seenKey !== serverKey) {
    setSeenKey(serverKey)
    setSelected(assignable)
  }

  const ordered = (set: string[]) => roles.map((role) => role.id).filter((id) => id !== EMPLOYEE_ROLE_ID && set.includes(id))
  const changed = ordered(selected).join(',') !== ordered(assignable).join(',')
  const system = roles.filter((role) => role.system)
  const custom = roles.filter((role) => !role.system)
  const grouped = system.length > 0 && custom.length > 0

  const renderRole = (role: RoleOption) =>
    role.id === EMPLOYEE_ROLE_ID ? (
      <Checkbox key={role.id} label={role.name} description={EMPLOYEE_ROLE_DESCRIPTION} checked disabled onCheckedChange={() => undefined} />
    ) : (
      <Checkbox
        key={role.id}
        label={role.name}
        description={role.description || undefined}
        checked={selected.includes(role.id)}
        onCheckedChange={(on) => setSelected((current) => (on ? [...current, role.id] : current.filter((item) => item !== role.id)))}
      />
    )

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
      <fieldset aria-describedby={hintId} className="flex min-w-0 flex-col gap-3">
        <legend className="mb-1 font-display text-xl font-bold text-ink">Роли</legend>
        <p className="-mt-1 text-[13px] leading-[1.4] text-ink-60">Права сотрудника — объединение всех отмеченных ролей</p>
        <div className="flex flex-col">
          {grouped ? <GroupCaption>Системные</GroupCaption> : null}
          {(grouped ? system : roles).map(renderRole)}
          {grouped ? <GroupCaption>Кастомные</GroupCaption> : null}
          {grouped ? custom.map(renderRole) : null}
        </div>
        {lastAdminError ? (
          <Alert tone="error" title={ROLES_LAST_ADMIN_TITLE}>
            {ROLES_LAST_ADMIN_TEXT}
          </Alert>
        ) : null}
        {selfAdminError ? (
          <Alert tone="error" title={ROLES_SELF_ADMIN_TITLE}>
            {ROLES_SELF_ADMIN_TEXT}
          </Alert>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Alert id={hintId} tone="info" title={ROLES_DELAY_TEXT} />
        {saved ? <Alert tone="success">Роли сохранены</Alert> : null}
        <Button size="sm" className="h-11 w-full self-start rounded-md sm:h-10 sm:w-auto" disabled={pending || !changed} onClick={() => onSave(ordered(selected))}>
          {pending ? 'Сохраняем…' : 'Сохранить роли'}
        </Button>
      </fieldset>
    </section>
  )
}

import type { Permission, PermissionGrant, PermissionScope } from '@/lib/schemas'
import { ScopeSelect, type ScopeValue } from '@/components/ui/scope-select'
import { cn } from '@/lib/utils'
import type { PermissionCatalogItem } from '../model/roles.schema'

export interface PermissionMatrixProps {
  catalog: readonly PermissionCatalogItem[]
  value: readonly PermissionGrant[]
  onChange: (value: PermissionGrant[]) => void
  readOnly?: boolean
}

const SCOPES: readonly PermissionScope[] = ['own', 'department', 'subordinates', 'all']

const GROUPS = [
  { id: 'tasks', title: 'Задачи' },
  { id: 'transcripts', title: 'Расшифровки встреч' },
  { id: 'site_monitor', title: 'Монитор сайта' },
  { id: 'catalog', title: 'Ценовая политика' }
] as const

const ACTION_LABEL: Record<string, string> = { read: 'Читать', update: 'Изменять', delete: 'Удалять', create: 'Создавать', edit: 'Править' }

const actionLabel = (permission: string) => ACTION_LABEL[permission.split('.')[1]] ?? permission

function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-pill p-[3px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        checked ? 'justify-end bg-brand-red' : 'justify-start bg-surface-sunken',
        disabled && 'cursor-not-allowed opacity-60'
      )}
    >
      <span className="size-[18px] rounded-full bg-surface shadow-[0_1px_3px_#00000026]" />
    </button>
  )
}

/* Permission Row / Master (neT27): text + code (only from 1440) + a 200px cell; on 360 the row is a column */
export function PermissionMatrix({ catalog, value, onChange, readOnly }: PermissionMatrixProps) {
  const grantOf = (permission: Permission) => value.find((g) => g.permission === permission)

  const setGrant = (permission: Permission, next: PermissionGrant | null) => {
    const rest = value.filter((g) => g.permission !== permission)
    onChange(next ? [...rest, next] : [...rest])
  }

  return (
    <div className="flex flex-col gap-5">
      {GROUPS.map((group) => {
        const items = catalog.filter((item) => item.permission.startsWith(`${group.id}.`))
        if (items.length === 0) return null
        return (
          <section key={group.id} role="group" aria-label={group.title} className="flex flex-col">
            <h3 className="pb-2 text-[13px] font-bold uppercase tracking-wide text-ink-40">{group.title}</h3>
            <div className="overflow-hidden rounded-md border border-border bg-surface">
              {items.map((item) => {
                const name = `${group.title}: ${actionLabel(item.permission)}`
                const grant = grantOf(item.permission)
                return (
                  <div
                    key={item.permission}
                    className="flex flex-col gap-3 border-b border-border px-5 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-semibold text-ink">{actionLabel(item.permission)}</span>
                      <span className="text-xs leading-[1.4] text-ink-60">{item.description}</span>
                    </div>
                    <code className="hidden font-sans text-xs font-medium text-ink-40 min-[1440px]:block">{item.permission}</code>
                    <div className="flex w-full items-center sm:w-[200px] sm:shrink-0">
                      {item.scoped ? (
                        <ScopeSelect
                          aria-label={name}
                          value={grant?.scope ?? null}
                          options={SCOPES}
                          disabled={readOnly}
                          onChange={(scope: ScopeValue) => setGrant(item.permission, scope ? { permission: item.permission, scope } : null)}
                        />
                      ) : (
                        <Switch
                          label={name}
                          checked={Boolean(grant)}
                          disabled={readOnly}
                          onChange={(on) => setGrant(item.permission, on ? { permission: item.permission } : null)}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

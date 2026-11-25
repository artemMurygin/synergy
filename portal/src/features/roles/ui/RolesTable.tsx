import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Role } from '../model/roles.schema'

export interface RolesTableProps {
  roles: Role[]
  /** Opens the role: read-only for admin, editing for the others */
  onOpen: (role: Role) => void
  /** Slot for the delete action of a custom role (the system roles are never deleted) */
  renderDelete?: (role: Role) => ReactNode
  /** Block under the rows inside the card (empty state of the custom roles) */
  footer?: ReactNode
}

const SYSTEM_LABELS: Record<string, string> = { admin: 'Администратор', developer: 'Разработчик', employee: 'Сотрудник' }

/** Display name: the system roles are stored under their codes. */
export function roleDisplayName(role: Pick<Role, 'name' | 'system'>): string {
  return (role.system && SYSTEM_LABELS[role.name]) || role.name
}

const iconButtonClass =
  'inline-flex size-11 items-center justify-center rounded-md text-ink-60 hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

const isAdmin = (role: Role) => role.system && role.name === 'admin'
const isEmployee = (role: Role) => role.system && role.name === 'employee'

/* Roles Card (E2GoPV): header row 11/700 uppercase, rows 64 high. At 360 (G99EW1) a row folds into a card:
   name with the badge, "Прав: N · Сотрудников: M" and the 44x44 actions in the top right corner. */
export function RolesTable({ roles, onOpen, renderDelete, footer }: RolesTableProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <Table className="block md:table">
        <TableHeader className="hidden md:table-header-group">
          <TableRow className="hover:bg-transparent">
            <TableHead className="md:w-[26%]">Роль</TableHead>
            <TableHead>Описание</TableHead>
            <TableHead className="md:w-[80px]">Прав</TableHead>
            <TableHead className="md:w-[120px]">Сотрудников</TableHead>
            <TableHead className="md:w-[100px]">
              <span className="sr-only">Действия</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="block md:table-row-group">
          {roles.map((role) => {
            const name = roleDisplayName(role)
            const readOnly = isAdmin(role)
            const verb = readOnly ? 'Открыть' : 'Изменить'
            return (
              <TableRow key={role.id} className={`relative flex flex-wrap items-center gap-x-1 py-3 pl-4 md:table-row md:px-0 md:py-0 ${!role.system && renderDelete ? 'pr-[104px]' : 'pr-14'}`}>
                <TableCell className="block w-full px-0 pt-1 pb-0 md:table-cell md:w-auto md:px-5 md:py-5">
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-[15px] leading-[1.2] font-semibold text-ink">{name}</span>
                    {role.system ? (
                      <Badge tone="neutral" hideDot>
                        Системная
                      </Badge>
                    ) : null}
                  </span>
                </TableCell>
                <TableCell className="hidden px-5 py-5 text-sm text-ink-60 md:table-cell">{role.description}</TableCell>
                <TableCell className="block px-0 py-0 text-[13px] leading-[1.385] text-ink-60 md:table-cell md:px-5 md:py-5 md:text-sm md:font-semibold md:text-ink">
                  <span className="md:hidden">Прав: </span>
                  <span>{role.grants.length}</span>
                </TableCell>
                <span aria-hidden="true" className="text-[13px] text-ink-60 md:hidden">
                  ·
                </span>
                <TableCell className="block px-0 py-0 text-[13px] leading-[1.385] text-ink-60 md:table-cell md:px-5 md:py-5 md:text-sm md:font-semibold md:text-ink">
                  {isEmployee(role) ? (
                    <span className="font-normal text-ink-60">
                      <span className="md:hidden">действует для всех</span>
                      <span className="hidden md:inline">все, всегда</span>
                    </span>
                  ) : (
                    <>
                      <span className="md:hidden">Сотрудников: </span>
                      <span>{role.employeeCount}</span>
                    </>
                  )}
                </TableCell>
                <TableCell className="absolute top-3 right-2 flex gap-1 px-0 py-0 md:static md:table-cell md:px-5 md:py-2.5">
                  <div className="flex justify-end gap-1">
                    <button type="button" className={iconButtonClass} aria-label={`${verb} роль ${name}`} title={`${verb} роль ${name}`} onClick={() => onOpen(role)}>
                      {readOnly ? (
                        <Icon>
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </Icon>
                      ) : (
                        <Icon>
                          <path d="M21.2 5.8a2.1 2.1 0 0 0-3-3L3.6 17.4 2 22l4.6-1.6Z" />
                          <path d="m15 5 4 4" />
                        </Icon>
                      )}
                    </button>
                    {role.system ? null : renderDelete?.(role)}
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {footer}
    </div>
  )
}

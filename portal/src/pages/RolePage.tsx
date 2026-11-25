import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { Badge } from '@/components/ui/badge'
import {
  DeleteRoleAction,
  RoleForm,
  isAdminRole,
  permissionsCatalogQuery,
  roleFormErrors,
  roleQuery,
  useCreateRole,
  useUpdateRole,
  type Role
} from '@/features/roles'
import { ApiError } from '@/lib/errors'
import { BackIcon, ErrorBlock, LoadingBlock } from './admin-ui'
import { NotFoundView } from './NotFoundView'

const LIST = '/admin/roles'

function assigned(count: number): string {
  if (count === 0) return 'не назначена'
  const mod10 = count % 10
  const mod100 = count % 100
  return `назначена ${String(count)} ${mod10 === 1 && mod100 !== 11 ? 'сотруднику' : 'сотрудникам'}`
}

const metaOf = (role: Role) => `${role.system ? 'Системная роль' : 'Кастомная роль'} · ${assigned(role.employeeCount)}`

function Title({ children }: { children: string }) {
  return <h1 className="min-w-0 break-words font-display text-[26px] font-bold leading-[1.28] tracking-[-0.4px] text-ink min-[768px]:text-[32px] min-[768px]:tracking-[-0.6px]">{children}</h1>
}

/* /admin/roles/new and /admin/roles/:id: head (tFk5r, PgD5z, SQfgd, NvH0K, HwP7t) + RoleForm */
export function RolePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const catalog = useQuery(permissionsCatalogQuery())
  const roleResult = useQuery({ ...roleQuery(id ?? ''), enabled: id !== undefined })
  const create = useCreateRole()
  const update = useUpdateRole()
  const mutation = id === undefined ? create : update
  const toList = () => void navigate(LIST)

  const notFound = roleResult.error instanceof ApiError && (roleResult.error.kind === 'not_found' || (roleResult.error.kind === 'bad_request' && roleResult.error.status === 400))
  const failed = catalog.error ?? (notFound ? null : roleResult.error)
  const loading = catalog.isPending || (id !== undefined && roleResult.isPending && !notFound)
  const role = id === undefined ? undefined : roleResult.data

  let body
  if (notFound) {
    body = <NotFoundView title="Роль не найдена" text="Ссылка могла устареть, или роль уже удалена. Проверьте адрес или вернитесь к списку." back={{ to: LIST, label: 'К списку ролей' }} />
  } else if (failed) {
    body = (
      <ErrorBlock
        title="Не удалось загрузить роль"
        message={failed.message}
        onRetry={() => {
          void catalog.refetch()
          if (id !== undefined) void roleResult.refetch()
        }}
      />
    )
  } else if (loading || !catalog.data) {
    body = <LoadingBlock text="Загружаем роль…" />
  } else {
    const readOnly = isAdminRole(role)
    body = (
      <>
        <header className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Title>{role ? role.name : 'Новая роль'}</Title>
            {role?.system ? <Badge tone="neutral" hideDot>Системная</Badge> : null}
          </div>
          <p className="text-sm leading-[1.4] text-ink-60">{role ? metaOf(role) : 'Задайте название и права. Назначить роль сотрудникам можно в их карточках'}</p>
        </header>
        <RoleForm
          key={role?.id ?? 'new'}
          role={role}
          catalog={catalog.data}
          readOnly={readOnly}
          isSubmitting={mutation.isPending}
          errors={mutation.isError ? roleFormErrors(mutation.error) : undefined}
          onCancel={toList}
          deleteAction={role && !role.system ? <DeleteRoleAction role={role} onDeleted={toList} /> : undefined}
          onSubmit={(input) => {
            if (id === undefined) create.mutate(input, { onSuccess: toList })
            else update.mutate({ id, input }, { onSuccess: toList })
          }}
        />
      </>
    )
  }

  return (
    <section className="flex w-full max-w-[1200px] flex-col gap-5">
      {notFound ? null : (
        <Link to={LIST} className="flex min-h-11 items-center gap-1.5 self-start text-[13px] leading-4 font-semibold text-ink-60 hover:text-ink">
          <BackIcon />
          Роли
        </Link>
      )}
      {body}
    </section>
  )
}

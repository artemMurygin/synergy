import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { RolesTable, rolesListQuery } from '@/features/roles'
import { ErrorBlock, LoadingBlock, PageHeading, PlusIcon } from './admin-ui'

const CAPTION = 'Роль — набор прав с областями. Права сотрудника складываются из всех его ролей; «Сотрудник» действует всегда'

/** `/admin/roles`: the dictionary of roles (E2GoPV / G99EW1; loading gn6Mf, only system roles fkqsP, error ICD0X). */
export function RolesPage() {
  const query = useQuery(rolesListQuery())
  const navigate = useNavigate()
  const create = () => navigate('/admin/roles/new')
  const roles = query.data
  const noCustom = roles !== undefined && roles.every((role) => role.system)

  return (
    <section className="flex flex-col gap-4 min-[768px]:gap-6">
      <header className="flex flex-col gap-4 min-[768px]:flex-row min-[768px]:items-end min-[768px]:justify-between">
        <PageHeading title="Роли" caption={CAPTION} />
        {noCustom ? null : (
          <Button className="w-full min-[768px]:w-auto" onClick={create}>
            <PlusIcon />
            Создать роль
          </Button>
        )}
      </header>
      {query.isPending ? (
        <LoadingBlock text="Загружаем роли…" />
      ) : query.isError ? (
        <ErrorBlock title="Не удалось загрузить роли" message={query.error.message} onRetry={() => void query.refetch()} />
      ) : (
        <RolesTable
          roles={query.data}
          onOpen={(role) => navigate(`/admin/roles/${role.id}`)}
          footer={noCustom ? <NoCustomRoles onCreate={create} /> : undefined}
        />
      )}
    </section>
  )
}

function NoCustomRoles({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2 p-5">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] text-ink-40" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      </svg>
      <h2 className="text-sm font-semibold text-ink">Своих ролей пока нет</h2>
      <p className="text-[13px] text-ink-60">Создайте роль, например «Руководитель отдела»</p>
      <Button onClick={onCreate}>
        <PlusIcon />
        Создать роль
      </Button>
    </div>
  )
}

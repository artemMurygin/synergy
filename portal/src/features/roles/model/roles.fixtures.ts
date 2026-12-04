import type { PermissionCatalogItem, Role } from './roles.schema'

export const adminRoleFixture: Role = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Администратор',
  description: 'Полный доступ',
  system: true,
  grants: [
    { permission: 'tasks.read', scope: 'all' },
    { permission: 'tasks.update', scope: 'all' },
    { permission: 'tasks.delete', scope: 'all' },
    { permission: 'tasks.create' },
    { permission: 'transcripts.read', scope: 'all' },
    { permission: 'transcripts.update', scope: 'all' }
  ],
  employeeCount: 2
}

export const managerRoleFixture: Role = {
  id: 'r-manager',
  name: 'Руководитель отдела',
  description: 'Видит задачи подчинённых',
  system: false,
  grants: [{ permission: 'tasks.read', scope: 'subordinates' }, { permission: 'tasks.create' }],
  employeeCount: 0
}

export const permissionsCatalogFixture: PermissionCatalogItem[] = [
  { permission: 'tasks.read', description: 'Просмотр задач', scoped: true },
  { permission: 'tasks.update', description: 'Изменение задач', scoped: true },
  { permission: 'tasks.delete', description: 'Удаление задач', scoped: true },
  { permission: 'tasks.create', description: 'Создание задач', scoped: false },
  { permission: 'transcripts.read', description: 'Просмотр расшифровок', scoped: true },
  { permission: 'transcripts.update', description: 'Изменение расшифровок', scoped: true },
  { permission: 'site_monitor.read', description: 'Просмотр отчётов мониторинга сайта', scoped: false },
  { permission: 'catalog.edit', description: 'Просмотр и правка каталога программ и курсов', scoped: false }
]

export const developerRoleFixture: Role = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Разработчик',
  description: 'Очередь заявок, навыки и баги; задачи — свои',
  system: true,
  grants: [
    { permission: 'tasks.read', scope: 'own' },
    { permission: 'tasks.create' }
  ],
  employeeCount: 5
}

export const employeeRoleFixture: Role = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Сотрудник',
  description: 'Базовые права: свои задачи и свои расшифровки встреч',
  system: true,
  grants: [
    { permission: 'tasks.read', scope: 'own' },
    { permission: 'tasks.update', scope: 'own' },
    { permission: 'tasks.delete', scope: 'own' },
    { permission: 'tasks.create' },
    { permission: 'transcripts.read', scope: 'own' }
  ],
  employeeCount: 40
}

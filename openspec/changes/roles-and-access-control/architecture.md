# Architecture: roles-and-access-control

## Scope
Backend: модуль `auth` (роли, права, иерархия, фасад областей, админ-API), потребители `tasks` и `transcription/meeting` (политики, фильтрация списков, tools агентов). Portal (админка): раздел «Роли», роли и начальник в карточке сотрудника, права в сессии и хелпер `can()`.

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `AccessRole` | new | да | id, name, description, systemKey (`admin`/`developer`/`employee`/null), grants: `PermissionGrant[]`, createdAt, updatedAt | Роль: имя и набор прав с областями |
| `User` (auth) | existing | да | + `roleIds` (вместо закрытого `Role[]`) | Назначение ролей сотруднику |
| `EmployeeProfile` | existing | нет | + `managerId?` | Начальник сотрудника (иерархия) |
| `Task` | existing | да | creatorId, initiatorId, assigneeId, watcherIds | Источник владельцев для области |
| `MeetingTranscript` | existing | да | ownerId | Источник владельца для области |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты |
|---|---|---|---|
| `AccessRole` | `AccessRole` | `RoleName`, `PermissionGrant[]` | имя уникально без учёта регистра/пробелов; право из каталога; область допустима для права; системная роль не удаляется и не переименовывается, права `admin` неизменны |
| `User` | `User` | roleIds | нельзя снять `admin` с последнего активного админа и с себя |
| `Employee hierarchy` | `EmployeeProfile` (`managerId`) | — | начальник существует, не уволен, не сам сотрудник, без циклов |

### Value Objects
| Name | Поля | Почему VO |
|---|---|---|
| `Permission` | значение из каталога (`tasks.read`, …), `scoped: boolean` | закрытое множество, самовалидация |
| `PermissionScope` | `own` \| `department` \| `subordinates` \| `all` | закрытое множество; порядок/объединение |
| `PermissionGrant` | permission, scope? | допустимость области проверяется при создании |
| `RoleName` | строка 1..100, ключ сравнения (trim + lower) | нормализация и валидация |
| `OwnerScope` | `all` или `userIds: ReadonlySet<string>` | неизменяемый результат разрешения области; `includes(ids)`, `union()` |
| `EffectivePermissions` | `Map<Permission, PermissionScope \| true>` + системные ключи | объединение ролей пользователя |

### Services
| Service | Слой | Ответственность |
|---|---|---|
| `PermissionCatalog` | domain | Закрытый каталог прав, допустимые области, описания |
| `EffectivePermissionsCalculator` | domain | Объединение грантов ролей (+ `employee`) в `EffectivePermissions` |
| `AccessScopeResolver` (фасад) | application (экспорт `auth`) | `(userId, permission) → OwnerScope`; мемоизация на запрос |
| `CreateRole`/`UpdateRole`/`DeleteRole`/`GetRole`/`ListRoles` | application | CRUD ролей, защита системных, события аудита |
| `ListPermissions` | application | Каталог для админ-API |
| `ReplaceEmployeeRoles` | application (existing, меняется) | Назначение role ids, защита последнего админа |
| `SetEmployeeManager` | application | Назначение начальника, проверка цикла под lock |
| `GetCurrentUser` | application (existing, меняется) | + системные роли и эффективные права |
| `RoleRepository`, `RoleQuery` | domain port / infrastructure (Slonik) | Хранение ролей; «сколько назначений» |
| `HierarchyQuery` | domain port / infrastructure | Поддерево подчинённых (рекурсивный CTE), члены отдела, цепочка начальников |
| `TaskAccessPolicy` | tasks/domain port (меняется) | async `canRead/Update/Delete`, `readScope` |
| `RoleBasedTaskAccessPolicy` | tasks/infrastructure | Реализация через `AccessScopeResolver`, замена `AllowAll…` |
| `TranscriptAccessPolicy` | transcription/meeting/domain port (new) | `canRead/canUpdate`, `readScope` |
| `RoleBasedTranscriptAccessPolicy` | transcription/meeting/infrastructure | Реализация через `AccessScopeResolver` |

### Method Signatures (ключевые)
| Service.Method | Params | Returns | Описание |
|---|---|---|---|
| `AccessScopeResolver.resolve` | `userId: string, permission: Permission` | `Promise<OwnerScope>` | Пустое множество при отсутствии права; `all` обходит множество |
| `AccessScopeResolver.effective` | `userId: string` | `Promise<EffectivePermissions>` | Для `GET /auth/me` |
| `EffectivePermissionsCalculator.merge` | `roles: AccessRole[]` | `EffectivePermissions` | Объединение, `employee` добавляется всегда |
| `OwnerScope.includes` | `ownerIds: readonly string[]` | `boolean` | Пересечение множеств |
| `AccessRole.create` | `{id, name, description, grants, now}` | `AccessRole` | Проверка инвариантов |
| `AccessRole.replaceGrants` | `grants: PermissionGrant[]` | `void` | `RoleSystemProtectedError` для `admin` |
| `CreateRole.execute` / `UpdateRole.execute` | input DTO | `RoleView` | 400/409 |
| `DeleteRole.execute` | `roleId` | `void` | `RoleInUseError`, `RoleSystemProtectedError` |
| `ReplaceEmployeeRoles.execute` | `actorId, employeeId, roleIds` | `EmployeeView` | `RoleNotFoundError`, последний админ |
| `SetEmployeeManager.execute` | `employeeId, managerId \| null` | `EmployeeView` | `ManagerCycleError` |
| `HierarchyQuery.subordinatesOf` | `userId, maxDepth` | `Promise<string[]>` | Транзитивное поддерево, без пользователя |
| `HierarchyQuery.departmentMembers` | `userId` | `Promise<string[]>` | Активные члены того же отдела |
| `TaskAccessPolicy.canUpdate` | `actor, task` | `Promise<boolean>` | Владельцы для изменения: постановщик/инициатор/ответственный |
| `TaskAccessPolicy.readScope` | `actor` | `Promise<OwnerScope>` | Для фильтра списка |
| `ListTasks.execute` (меняется) | `actor, filter, page` | `TaskPage` | Условие видимости в SQL |
| `loadAccessibleTranscript` | `policy, actor, fileId, 'read'\|'update'` | `MeetingTranscript` | 404/403 (вместо `findOwnedTranscript`) |

---

## Frontend — UI Model

Структура по `portal/CLAUDE.md`: pages → features → components/ui. Образец — существующие админ-страницы `EmployeesPage`/`EmployeePage` и фича `features/employees`.

### Pages
| Page | Route | Структура | Назначение |
|---|---|---|---|
| `RolesPage` | `/admin/roles` (RequireRole admin) | ui | Список ролей: имя, тип (системная/кастомная), число прав, число сотрудников; «Создать роль» |
| `RolePage` | `/admin/roles/new`, `/admin/roles/:id` | ui | Карточка роли: имя, описание, матрица прав, удаление; системная — только чтение (admin) |
| `EmployeePage` | `/admin/employees/:id` | existing, меняется | Выбор ролей из справочника ролей, поле «Начальник» |
| `EmployeeCreatePage` | `/admin/employees/new` | existing, меняется | Поле «Начальник» |

### Features
| Feature | Статус | Публичный API (index.ts) | model/ | Назначение |
|---|---|---|---|---|
| `features/roles` | new | `RolesTable`, `RoleForm`, `PermissionMatrix`, `DeleteRoleAction`, `rolesListQuery`, `roleQuery`, `permissionsCatalogQuery`, `useCreateRole`, `useUpdateRole`, `useDeleteRole`, типы | `roles.api.ts`, `roles.queries.ts`, `roles.schema.ts`, `roles.errors.ts`, `roles.fixtures.ts`, `use-create-role.ts`, `use-update-role.ts`, `use-delete-role.ts` | Управление ролями |
| `features/employees` | existing | + `ManagerSelect`; `RolesEditor` принимает список ролей из `rolesListQuery` | `employees.schema.ts` (+`managerId`, `roles[]` с id/name), `use-replace-roles.ts` (id ролей) | Роли и начальник сотрудника |
| `features/auth` | existing | + `usePermissions`, типы `Permission`, `PermissionScope` | `model/permissions.ts`, `auth.api.ts`/`session.store.ts` (`permissions` из `/auth/me`) | `can(permission)` для скрытия действий |
| `features/shell` | existing | пункт навигации «Роли» | — | NavMenu |

Фичи не импортируют друг друга: `features/employees` получает список ролей пропсом из страницы, страница достаёт его из `features/roles` (`rolesListQuery`).

### UI-компоненты
| Component | Расположение | Props | Назначение |
|---|---|---|---|
| `RolesTable` | features/roles/ui | `roles`, `onOpen` | Таблица ролей на `components/ui/table` |
| `RoleForm` | features/roles/ui | `role?`, `catalog`, `onSubmit`, `readOnly`, `isSubmitting` | Имя/описание + матрица |
| `PermissionMatrix` | features/roles/ui | `catalog`, `value`, `onChange`, `readOnly` | Строки = права, ячейка = выбор области (нет/свои/отдела/подчинённых/все) или переключатель для прав без области |
| `ScopeSelect` | components/ui | `value`, `options`, `onChange`, `disabled` | Общий select области (на `select`) |
| `DeleteRoleAction` | features/roles/ui | `role`, `onDeleted` | Подтверждение удаления, 409 «роль занята» |
| `RolesEditor` | features/employees/ui | `value: roleIds`, `roles`, `onChange` | Мультивыбор ролей (меняется) |
| `ManagerSelect` | features/employees/ui | `value`, `employees`, `excludeId`, `onChange` | Выбор начальника, без самого сотрудника |

### Hooks (model)
| Hook | Расположение | Тип | Возвращает |
|---|---|---|---|
| `rolesListQuery`, `roleQuery(id)`, `permissionsCatalogQuery` | features/roles/model/roles.queries.ts | query options factory | роли / роль / каталог |
| `useCreateRole`, `useUpdateRole`, `useDeleteRole` | features/roles/model | mutation hooks | mutation, инвалидация списка |
| `usePermissions` | features/auth/model/permissions.ts | state-хук над сессией | `{ can(permission), scopeOf(permission) }` |

### Паттерны
- [x] Публичный API фичи только через `index.ts`
- [x] Запросы через query options factory (`model/*.queries.ts`)
- [x] Ошибки через `ApiError` (`ROLE_IN_USE`, `ROLE_SYSTEM_PROTECTED`, `ROLE_NAME_TAKEN`, `MANAGER_CYCLE` — в `roles.errors.ts`/`employee-form-errors.ts`)
- [ ] `mediator/` — неприменимо (страницы простые)
- [x] Именованные слоты в layout (как на существующих админ-страницах)
- [x] Новый общий компонент `ScopeSelect` — в `components/ui/`, цвета токенами

---

## Diagrams

### 1. Domain Entity Interaction
Miro link: `не создана — ожидает решения пользователя (см. вопросы)`

### 2. External Modules Interaction
Miro link: `не создана`
Текстовое описание: `tasks` и `transcription/meeting` → (порт политики) → адаптер → `auth.AccessScopeResolver` → Postgres (роли, права, отделы, иерархия). `assistant` → tools (`task-tools`, `meeting-tools`) → use-case'ы модулей → политики. Синхронные вызовы внутри процесса; события аудита — через outbox.

### 3. Layer Interaction — от Controller до Response
Miro link: `не создана`
Текстовое описание: `GET /tasks/:id` — `JwtAuthGuard` → `TasksController` → `GetTask` → `TaskRepository.find` → `TaskAccessPolicy.canRead` → `AccessScopeResolver.resolve(userId,'tasks.read')` → (роли → гранты → объединение → `OwnerScope`) → `includes(owners)`; нет права/вне области → 404. `PATCH` → `canUpdate` → вне области, но видно → 403. `GET /tasks` — `readScope` → условие видимости в SQL → страница и `total`.

---

## Confirmation Checklist
- [ ] Названия entity/aggregate/VO согласованы
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы
- [ ] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию
- [ ] Пользователь подтвердил переход к tasks.md

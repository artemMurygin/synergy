<!--
  Допущения, принятые при составлении (ответы на вопросы ui-design.md; поправь до apply, если не согласен):
  - Боковая панель: пункт «Роли» добавляется в навигацию портала (features/shell, группа «Администрирование», после «Отделы»).
  - Колонка «Сотрудников» у системной `employee`: API отдаёт число явных назначений, фронт для `employee` показывает текст «все, всегда».
  - Мастера `ScopeSelect` и `Permission Row` остаются в Portal-фрейме (портал использует свой components/ui), в design-kit.lib.pen не переносятся.
  - На странице создания сотрудника роли выбираются из справочника ролей (POST /admin/employees принимает `roleIds`).
  - Для не-админа отдельной заглушки нет: редирект `RequireRole`, как у «Сотрудники» и «Отделы».
  Размер: ~50 задач в 19 группах (выше ориентира 40). Backend и portal независимы после группы контракта; при необходимости portal-группы (14–17) можно прогнать отдельным запуском через `tracks`.
-->

## 1. auth, домен: каталог прав, области, роль и эффективные права
> track: backend
> depends: —
> specs: access-control → «Каталог прав»; access-control → «Области действия»; access-control → «Роли и их состав»; access-control → «Эффективные права пользователя»
> arch: Value Objects/Permission; Value Objects/PermissionScope; Value Objects/PermissionGrant; Value Objects/RoleName; Value Objects/OwnerScope; Value Objects/EffectivePermissions; Entities/AccessRole; Services/PermissionCatalog; Services/EffectivePermissionsCalculator
> files: backend/src/modules/auth/domain/access/**
> frames: —

- [x] 1.1 TDD: `Permission`/`PermissionScope`/`PermissionGrant` и `PermissionCatalog`: закрытый каталог (`tasks.read|update|delete|create`, `transcripts.read|update`), область только у прав с областью, неизвестное право и лишняя область — ошибка. Тесты: backend/src/modules/auth/domain/access/permission-catalog.spec.ts. Реализация: domain/access/permission.ts, permission-scope.ts, permission-grant.ts, permission-catalog.ts. Готово, когда тесты green и `npm run typecheck` проходит
- [x] 1.2 TDD: `RoleName` — trim, 1..100 символов, ключ сравнения trim+lower. Тесты: domain/access/role-name.spec.ts. Реализация: domain/access/role-name.ts
- [x] 1.3 TDD: `OwnerScope` — `all` или множество id, `includes(ownerIds)`, `union`, пустое множество = отказ, неизменяемость. Тесты: domain/access/owner-scope.spec.ts. Реализация: domain/access/owner-scope.ts
- [x] 1.4 TDD: агрегат `AccessRole` — create, replaceGrants, rename, инварианты системных ролей (`admin` неизменяем и всегда all по каталогу, системные не удаляются и не переименовываются), ошибки `RoleSystemProtectedError`. Тесты: domain/access/access-role.spec.ts. Реализация: domain/access/access-role.ts, domain/access/errors.ts
- [x] 1.5 TDD: `EffectivePermissionsCalculator.merge` — объединение грантов ролей, область `all` ⊃ (`department` ∪ `subordinates`) ⊃ `own`, роль `employee` добавляется всегда, отсутствие права = отказ. Тесты: domain/access/effective-permissions.spec.ts. Реализация: domain/access/effective-permissions.ts, effective-permissions-calculator.ts

## 2. auth, БД: миграция ролей, начальник и репозитории ролей
> track: backend
> depends: 1
> specs: role-management → «Миграция существующих ролей»; access-control → «Роли и их состав»; employee-directory → «Начальник сотрудника»
> arch: Services/RoleRepository; Services/RoleQuery; Entities/User (auth); Entities/EmployeeProfile
> files: backend/db/migrations/053_access_roles.sql; backend/src/modules/auth/domain/ports/role-repository.port.ts; backend/src/modules/auth/domain/ports/role-query.port.ts; backend/src/modules/auth/infrastructure/slonik-role.repository.ts; backend/src/modules/auth/infrastructure/slonik-role.query.ts; backend/src/modules/auth/infrastructure/slonik-user.repository.ts; backend/src/modules/auth/domain/user.ts
> frames: —

- [x] 2.1 Миграция `053_access_roles.sql`: `auth_roles` (+`system_key`), `auth_role_permissions`, сид системных ролей `admin`/`developer`/`employee` с фиксированными UUID и их правами, `auth_user_roles.role_id` + бэкфилл из `role`, смена PK, удаление `role`, `manager_id` у профиля (FK `ON DELETE SET NULL`, индекс), комментарий с откатом. Без тестов: SQL; проверяется интеграционным тестом в 2.2 на реальной БД (адрес из POSTGRES_URL в backend/.env)
- [x] 2.2 TDD: `SlonikRoleRepository` и `RoleQuery` — save/find/delete роли с грантами, поиск по `name_key`, число назначений, роли пользователя с грантами, миграционный бэкфилл не теряет назначения `admin`/`developer`. Тесты: backend/src/modules/auth/infrastructure/postgres-role.repository.spec.ts. Реализация: slonik-role.repository.ts, slonik-role.query.ts, порты
- [x] 2.3 TDD: `User.roleIds` вместо закрытого `Role[]`; `UserRepository` читает/пишет по `role_id`; в access-токен `rol` попадают `system_key` системных ролей (`admin`, `developer`), права не попадают в токен. Тесты: domain/user.spec.ts, infrastructure/postgres-auth.repositories.spec.ts, infrastructure/jwt-access-token.service.spec.ts (дополнить). Реализация: domain/user.ts, slonik-user.repository.ts, access-claims.ts

## 3. auth: иерархия подчинения (начальник)
> track: backend
> depends: 2
> specs: employee-directory → «Начальник сотрудника»
> arch: Services/SetEmployeeManager; Services/HierarchyQuery; Entities/EmployeeProfile
> files: backend/src/modules/auth/domain/employee-profile.ts; backend/src/modules/auth/domain/ports/hierarchy-query.port.ts; backend/src/modules/auth/infrastructure/slonik-hierarchy.query.ts; backend/src/modules/auth/application/set-employee-manager.use-case.ts; backend/src/modules/auth/application/dismiss-employee.use-case.ts; backend/src/modules/auth/interface/http/admin.schemas.ts
> frames: —

- [x] 3.1 TDD: `HierarchyQuery` — подчинённые (транзитивно, глубина ≤ 20, лимит 5000), члены отдела (активные), цепочка начальников; защита от циклов в данных. Тесты: infrastructure/postgres-hierarchy.query.spec.ts. Реализация: slonik-hierarchy.query.ts, порт
- [x] 3.2 TDD: `SetEmployeeManager` — начальник существует, не уволен, не сам сотрудник (400), цикл → `ManagerCycleError` 409 под advisory lock; очистка начальника. Тесты: application/set-employee-manager.use-case.spec.ts. Реализация: set-employee-manager.use-case.ts, errors.ts
- [x] 3.3 TDD: увольнение начальника обнуляет `manager_id` прямых подчинённых в той же транзакции; поле `managerId` в профиле, карточке и списке (id + полное имя), в create/update-теле. Тесты: application/dismiss-employee.use-case.spec.ts, create-employee.use-case.spec.ts, interface/http/admin-employees.controller.spec.ts (дополнить). Реализация: dismiss-employee.use-case.ts, create-employee.use-case.ts, update-employee-profile.use-case.ts, admin.schemas.ts, employee-view.ts

## 4. auth: фасад областей доступа
> track: backend
> depends: 1, 2, 3
> specs: access-control → «Эффективные права пользователя»; access-control → «Изменение ролей действует сразу»; access-control → «Единая проверка для приложений и агентов»
> arch: Services/AccessScopeResolver; Value Objects/OwnerScope; Value Objects/EffectivePermissions
> files: backend/src/modules/auth/application/access-scope-resolver.ts; backend/src/modules/auth/auth.tokens.ts; backend/src/modules/auth/auth.module.ts
> frames: —

- [x] 4.1 TDD: `AccessScopeResolver.resolve(userId, permission)` → `OwnerScope`: own / department (без отдела → own) / subordinates (сам + поддерево) / all, объединение ролей, уволенный и неизвестный пользователь → пустая область, мемоизация в рамках запроса. Тесты: application/access-scope-resolver.spec.ts. Реализация: access-scope-resolver.ts
- [x] 4.2 TDD: `AccessScopeResolver.effective(userId)` — список «право — область» + системные роли; изменение роли видно следующему вызову без перевыпуска токена. Тесты: application/access-scope-resolver.spec.ts (effective, смена роли). Реализация: access-scope-resolver.ts
- [x] 4.3 Экспорт фасада из `AuthModule` токеном `ACCESS_SCOPE_RESOLVER`, регистрация провайдеров. Тесты: auth.module.spec.ts (дополнить: фасад доступен потребителям). Реализация: auth.tokens.ts, auth.module.ts

## 5. auth: управление ролями (use-case'ы)
> track: backend
> depends: 1, 2
> specs: role-management → «Управление ролями»; role-management → «Удаление роли»; role-management → «Аудит изменений ролей»
> arch: Services/CreateRole; Services/UpdateRole; Services/DeleteRole; Services/GetRole; Services/ListRoles; Services/ListPermissions
> files: backend/src/modules/auth/application/*-role*.use-case.ts; backend/src/modules/auth/application/list-permissions.use-case.ts; backend/src/modules/auth/domain/role-view.ts; backend/src/modules/auth/contracts/role-changed.event.ts
> frames: —

- [x] 5.1 TDD: `CreateRole`/`UpdateRole` — валидация имени и состава, `ROLE_NAME_TAKEN` 409, неизвестное право/область 400, замена состава целиком, системные роли защищены (`ROLE_SYSTEM_PROTECTED`). Тесты: application/create-role.use-case.spec.ts, update-role.use-case.spec.ts. Реализация: create-role.use-case.ts, update-role.use-case.ts, role-view.ts
- [x] 5.2 TDD: `DeleteRole` — занятая роль → `ROLE_IN_USE` 409 с числом, системная → `ROLE_SYSTEM_PROTECTED`, свободная кастомная удаляется. Тесты: application/delete-role.use-case.spec.ts. Реализация: delete-role.use-case.ts
- [x] 5.3 TDD: `GetRole`/`ListRoles`/`ListPermissions` — роль с составом, список с числом прав и числом назначений, каталог с описаниями и допустимыми областями. Тесты: application/role-queries.use-cases.spec.ts. Реализация: get-role.use-case.ts, list-roles.use-case.ts, list-permissions.use-case.ts
- [x] 5.4 TDD: событие аудита `RoleChanged` (создание/изменение/удаление/назначение; только id, время, актор) через outbox и структурный лог без персональных данных. Тесты: contracts/role-changed.event.spec.ts, application/create-role.use-case.spec.ts (событие публикуется). Реализация: contracts/role-changed.event.ts, register-auth-events.ts

## 6. auth: админ-API ролей и назначение ролей сотруднику
> track: backend
> depends: 3, 5
> specs: role-management → «Управление ролями»; role-management → «Назначение ролей сотруднику»; role-management → «Миграция существующих ролей»
> arch: Services/ReplaceEmployeeRoles; Services/SetEmployeeManager
> files: backend/src/modules/auth/interface/http/admin-roles.controller.ts; backend/src/modules/auth/interface/http/admin.schemas.ts; backend/src/modules/auth/interface/http/admin-employees.controller.ts; backend/src/modules/auth/application/replace-employee-roles.use-case.ts; backend/src/modules/auth/application/create-employee.use-case.ts; backend/src/modules/auth/interface/auth-error-status.ts
> frames: —

- [x] 6.1 TDD: `ReplaceEmployeeRoles` по id ролей: `ROLE_NOT_FOUND` 404, атомарность, нельзя снять `admin` с последнего активного админа и с себя (409); `create-employee` принимает `roleIds`. Тесты: application/replace-employee-roles.use-case.spec.ts, create-employee.use-case.spec.ts. Реализация: replace-employee-roles.use-case.ts, create-employee.use-case.ts
- [x] 6.2 TDD: `AdminRolesController` — `GET/POST /admin/roles`, `GET/PATCH/DELETE /admin/roles/:id`, `GET /admin/permissions`; доступ только `admin` (403), схемы Zod, коды ошибок. Тесты: interface/http/admin-roles.controller.spec.ts. Реализация: admin-roles.controller.ts, admin.schemas.ts, auth-error-status.ts
- [x] 6.3 TDD: `PUT /admin/employees/:id/roles` со списком id, роли (id, имя) и `managerId` в карточке и списке сотрудников. Тесты: interface/http/admin-employees.controller.spec.ts, admin-api.e2e.spec.ts (сквозной: создать роль → назначить → снять). Реализация: admin-employees.controller.ts, employee-view.ts

## 7. auth: права в `GET /auth/me`
> track: backend
> depends: 4
> specs: auth-session → «Эффективные права в ответе о текущем пользователе»; auth-session → «Системные роли в токене»
> arch: Services/GetCurrentUser
> files: backend/src/modules/auth/application/get-current-user.use-case.ts; backend/src/modules/auth/interface/http/auth.controller.ts; portal/src/test/contract/me-response.json
> frames: —

- [x] 7.1 TDD: `GetCurrentUser` + `GET /auth/me` возвращает системные роли и `permissions: [{permission, scope?}]` на момент запроса; размер токена не зависит от числа ролей. Тесты: application/get-current-user.use-case.spec.ts, interface/http/auth.controller.spec.ts. Реализация: get-current-user.use-case.ts, auth.controller.ts, контракт-фикстура me-response.json (UPDATE_CONTRACT=1)
- [x] 7.2 TDD: контракт-фикстуры админ-API ролей (`/admin/roles`, `/admin/permissions`, карточка сотрудника с ролями и начальником). Тесты: interface/http/roles-contract.spec.ts. Реализация: фикстуры portal/src/test/contract/{roles-responses,permissions-catalog-response,employee-roles-manager-response}.json

## 8. tasks: политика доступа к задачам
> track: backend
> depends: 4
> specs: access-control → «Применение к задачам»; task-management → «Доступ к задачам»
> arch: Services/TaskAccessPolicy; Services/RoleBasedTaskAccessPolicy
> files: backend/src/modules/tasks/domain/ports/task-access-policy.port.ts; backend/src/modules/tasks/infrastructure/role-based-task-access-policy.ts; backend/src/modules/tasks/infrastructure/allow-all-task-access-policy.ts; backend/src/modules/tasks/tasks.module.ts; backend/src/modules/tasks/application/get-task.use-case.ts; backend/src/modules/tasks/application/update-task.use-case.ts; backend/src/modules/tasks/application/delete-task.use-case.ts; backend/src/modules/tasks/application/create-task.use-case.ts
> frames: —

- [x] 8.1 TDD: порт `TaskAccessPolicy` становится async (`canRead/Update/Delete`, `readScope`); `RoleBasedTaskAccessPolicy`: владельцы для чтения — постановщик, инициатор, ответственный, наблюдатель, для изменения/удаления — без наблюдателя; область из `AccessScopeResolver`. Тесты: infrastructure/role-based-task-access-policy.spec.ts. Реализация: role-based-task-access-policy.ts, порт; `AllowAllTaskAccessPolicy` удалить вместе со спекой
- [x] 8.2 TDD: use-case'ы get/update/delete/create + вложения: невидимая по `tasks.read` → 404, видимая без права → 403 (`AccessDeniedError`), создание требует `tasks.create`. Тесты: application/task-crud.use-cases.spec.ts, attachment.use-cases.spec.ts, create-attachment-download-link.use-case.spec.ts (дополнить). Реализация: use-case'ы в application/
- [x] 8.3 Подключение провайдера в `TasksModule`, маппинг 403/404, обновление `README.md` модуля (раздел «Доступ»). Тесты: interface/http/tasks.controller.spec.ts, tasks-flow.e2e.spec.ts (дополнить сценарием «чужая задача → 404»). Реализация: tasks.module.ts, tasks-error-status.ts, README.md

## 9. tasks: список задач по видимости
> track: backend
> depends: 8
> specs: access-control → «Применение к задачам»; task-management → «Доступ к задачам»; task-management → «Список задач с фильтрами»
> arch: Services/ListTasks; Value Objects/OwnerScope
> files: backend/src/modules/tasks/application/list-tasks.use-case.ts; backend/src/modules/tasks/infrastructure/slonik-task.repository.ts; backend/src/modules/tasks/domain/ports/task-repository.port.ts; backend/src/modules/tasks/domain/task-filter.ts
> frames: —

- [x] 9.1 TDD: `ListTasks` применяет `readScope` — в SQL условие по владельцам (`creator/initiator/assignee/watcher = ANY(ids)`, для `all` без условия), `total` и пагинация по видимым. Тесты: application/list-tasks.use-case.spec.ts, infrastructure/postgres-tasks.repositories.spec.ts. Реализация: list-tasks.use-case.ts, slonik-task.repository.ts, task-repository.port.ts
- [x] 9.2 TDD: пустая область возвращает пустую страницу без запроса к БД; фильтры комбинируются «И» с видимостью. Тесты: application/list-tasks.use-case.spec.ts (дополнить). Реализация: list-tasks.use-case.ts

## 10. tasks: инструменты агента в границах прав
> track: backend
> depends: 8, 9
> specs: task-agent-tools → «Границы доступа агента»; task-agent-tools → «Действие от имени пользователя»; access-control → «Единая проверка для приложений и агентов»
> arch: Services/TaskAccessPolicy; Services/ListTasks
> files: backend/src/modules/tasks/interface/agent/task-tools.ts; backend/src/modules/tasks/interface/agent/task-tools.spec.ts; backend/src/modules/tasks/interface/agent/tasks-agent-prompt.ts
> frames: —

- [x] 10.1 TDD: поиск и чтение задач агентом возвращают только видимые, недоступная задача = «не найдено», изменение без права = «недоступно», детали недоступных задач не попадают в результат и подсказки; права проверяются на момент вызова. Тесты: interface/agent/task-tools.spec.ts. Реализация: task-tools.ts, tasks-agent-prompt.ts (формулировка про недоступность)
- [x] 10.2 TDD: сквозной тест HTTP ↔ агент: задача, недоступная через `GET /tasks/{id}`, недоступна и агенту; смена роли посреди диалога действует на следующий вызов. Тесты: interface/agent/tasks-agent.capability.spec.ts. Реализация: правки tools при необходимости

## 11. transcription/meeting: политика доступа к расшифровкам
> track: backend
> depends: 4
> specs: access-control → «Применение к расшифровкам встреч»; meeting-transcription → «Статусы и получение расшифровки»; meeting-transcription → «Повтор по запросу владельца»
> arch: Services/TranscriptAccessPolicy; Services/RoleBasedTranscriptAccessPolicy; Services/loadAccessibleTranscript
> files: backend/src/modules/transcription/meeting/domain/ports/transcript-access-policy.port.ts; backend/src/modules/transcription/meeting/infrastructure/role-based-transcript-access-policy.ts; backend/src/modules/transcription/meeting/application/find-owned-transcript.ts; backend/src/modules/transcription/meeting/application/get-meeting-transcript.use-case.ts; backend/src/modules/transcription/meeting/application/rename-speakers.use-case.ts; backend/src/modules/transcription/meeting/application/retry-meeting-transcription.use-case.ts
> frames: —

- [x] 11.1 TDD: порт `TranscriptAccessPolicy` (`canRead/canUpdate`, `readScope`) и `RoleBasedTranscriptAccessPolicy`; владелец расшифровки — `ownerId`. Тесты: infrastructure/role-based-transcript-access-policy.spec.ts. Реализация: transcript-access-policy.port.ts, role-based-transcript-access-policy.ts
- [x] 11.2 TDD: `loadAccessibleTranscript` заменяет `findOwnedTranscript`: невидимая → `MeetingTranscriptNotFoundError` (404), видимая без `transcripts.update` → 403; применить в get/rename-speakers/retry/speaker-samples. Тесты: application/get-meeting-transcript.use-case.spec.ts, rename-speakers.use-case.spec.ts, retry-meeting-transcription.use-case.spec.ts, get-speaker-samples.use-case.spec.ts. Реализация: load-accessible-transcript.ts (вместо find-owned-transcript.ts), use-case'ы
- [x] 11.3 TDD: контроллер расшифровок мапит 403/404; провайдер в `MeetingChatModule`/`TranscriptionModule`; e2e: руководитель читает расшифровку подчинённого при `subordinates`, чужая при `own` → 404. Тесты: interface/http/meeting-transcripts.controller.spec.ts, meeting-flow.e2e.spec.ts (дополнить). Реализация: meeting-transcription-error-status.ts, модули

## 12. meeting: инструменты агента встреч в границах прав
> track: backend
> depends: 11
> specs: meeting-assistant → «Доступ только к своим расшифровкам»; access-control → «Единая проверка для приложений и агентов»
> arch: Services/loadAccessibleTranscript
> files: backend/src/modules/transcription/meeting/interface/agent/meeting-tools.ts; backend/src/modules/transcription/meeting/interface/agent/meetings-agent-prompt.ts
> frames: —

- [x] 12.1 TDD: tools агента встреч работают через `loadAccessibleTranscript` с актором из контекста: подчинённый доступен при `subordinates`, чужая/несуществующая — одинаковое «не найдено», изменение имён без `transcripts.update` — «недоступно». Тесты: interface/agent/meetings-agent.capability.spec.ts (+ meeting-tools spec, если есть). Реализация: meeting-tools.ts, meetings-agent-prompt.ts
- [x] 12.2 TDD: извлечение задач из встречи (`extract-meeting-tasks`) использует права актора для расшифровки; создание задач идёт через `tasks.create`. Тесты: application/extract-meeting-tasks.use-case.spec.ts. Реализация: extract-meeting-tasks.use-case.ts

## 13. portal: контракт, API ролей и права в сессии
> track: portal
> depends: 7
> specs: auth-session → «Эффективные права в ответе о текущем пользователе»; role-management → «Управление ролями»
> arch: Features/features/roles; Features/features/auth; Hooks/rolesListQuery; Hooks/roleQuery; Hooks/permissionsCatalogQuery; Hooks/useCreateRole; Hooks/useUpdateRole; Hooks/useDeleteRole; Hooks/usePermissions
> files: portal/src/features/roles/index.ts; portal/src/features/roles/model/**; portal/src/features/auth/model/permissions.ts; portal/src/features/auth/auth.api.ts; portal/src/features/auth/model/session.store.ts; portal/src/features/auth/index.ts
> frames: —

- [x] 13.1 TDD: `roles.schema.ts` (Zod по контракт-фикстурам), `roles.api.ts`, `roles.queries.ts` (`rolesListQuery`, `roleQuery`, `permissionsCatalogQuery`). Тесты: portal/src/features/roles/model/roles.api.test.ts, roles.queries.test.tsx. Реализация: model/roles.schema.ts, roles.api.ts, roles.queries.ts, roles.fixtures.ts
- [x] 13.2 TDD: мутации `useCreateRole`/`useUpdateRole`/`useDeleteRole` с инвалидацией списка; `roles.errors.ts`: `ROLE_IN_USE` (с числом), `ROLE_SYSTEM_PROTECTED`, `ROLE_NAME_TAKEN` → сообщения полей/диалога. Тесты: model/roles.errors.test.ts, use-role-mutations.test.tsx. Реализация: model/use-create-role.ts, use-update-role.ts, use-delete-role.ts, roles.errors.ts
- [x] 13.3 TDD: `permissions` из `/auth/me` в сессии, `usePermissions().can(permission)` и `scopeOf(permission)`. Тесты: features/auth/model/permissions.test.tsx, auth.api.test.ts (дополнить). Реализация: model/permissions.ts, auth.api.ts, session.store.ts, index.ts

## 14. portal: ScopeSelect и строка матрицы прав
> track: portal
> depends: —
> specs: role-management → «Управление ролями»; access-control → «Области действия»
> arch: UI-компоненты/ScopeSelect; UI-компоненты/PermissionMatrix
> files: portal/src/components/ui/scope-select.tsx; portal/src/components/ui/scope-select.test.tsx; portal/src/features/roles/ui/PermissionMatrix.tsx; portal/src/features/roles/ui/PermissionMatrix.test.tsx
> frames: CIWd7, aPn3f, inmh7, neT27, SuF3O

- [x] 14.1 TDD: `ScopeSelect` — значения «Нет / Свои / Отдела / Подчинённые / Все», disabled, клавиатура, по образцу `components/ui/select`. Тесты: components/ui/scope-select.test.tsx. Вёрстка по фреймам CIWd7, aPn3f, inmh7, сверка с макетом в этой же задаче
- [x] 14.2 TDD: `PermissionMatrix` — группы «Задачи» и «Расшифровки встреч», `ScopeSelect` у прав с областью и `Switch` у `tasks.create`, `readOnly`, на 360 столбиком, код права только на 1440. Тесты: features/roles/ui/PermissionMatrix.test.tsx. Вёрстка по фреймам neT27, SuF3O, сверка с макетом в этой же задаче

## 15. portal: страница «Роли» и навигация
> track: portal
> depends: 13, 14
> specs: role-management → «Управление ролями»
> arch: Pages/RolesPage; UI-компоненты/RolesTable; Features/features/shell
> files: portal/src/pages/RolesPage.tsx; portal/src/pages/RolesPage.test.tsx; portal/src/features/roles/ui/RolesTable.tsx; portal/src/features/roles/ui/RolesTable.test.tsx; portal/src/router.tsx; portal/src/features/shell/model/nav-items.ts; portal/src/features/shell/ui/SidebarNav.tsx
> frames: E2GoPV, G99EW1, gn6Mf, fkqsP, ICD0X, EnZpI

- [x] 15.1 TDD: `RolesTable` — название с бейджем «Системная», описание, число прав, число сотрудников («все, всегда» у `employee`), действия; на 360 карточки. Тесты: features/roles/ui/RolesTable.test.tsx. Вёрстка по фреймам E2GoPV, G99EW1, сверка с макетом в этой же задаче
- [x] 15.2 TDD: `RolesPage` `/admin/roles` под `RequireRole admin` — загрузка (gn6Mf), пусто (fkqsP), ошибка с «Повторить» (ICD0X), кнопка «Создать роль». Тесты: pages/RolesPage.test.tsx. Вёрстка по фреймам gn6Mf, fkqsP, ICD0X
- [x] 15.3 TDD: пункт «Роли» (иконка `shield-check`) в группе «Администрирование» после «Отделы» — боковая панель и меню 360, только для админа; маршрут в `router.tsx`. Тесты: features/shell/model/nav-items.test.ts, ui/SidebarNav.test.tsx, ui/NavDrawer.test.tsx. Вёрстка по фрейму EnZpI, сверка с макетом в этой же задаче

## 16. portal: карточка роли
> track: portal
> depends: 13, 14
> specs: role-management → «Управление ролями»; role-management → «Удаление роли»; access-control → «Роли и их состав»
> arch: Pages/RolePage; UI-компоненты/RoleForm; UI-компоненты/DeleteRoleAction
> files: portal/src/pages/RolePage.tsx; portal/src/pages/RolePage.test.tsx; portal/src/features/roles/ui/RoleForm.tsx; portal/src/features/roles/ui/RoleForm.test.tsx; portal/src/features/roles/ui/DeleteRoleAction.tsx; portal/src/features/roles/ui/DeleteRoleAction.test.tsx; portal/src/router.tsx
> frames: tFk5r, PgD5z, SQfgd, NvH0K, HwP7t, h41mL, X0XHhH, RU18I, IhiVE, rMkzI, RMtlJ, znU0v

- [x] 16.1 TDD: `RoleForm` — название и описание, матрица, валидация пустого названия (X0XHhH), `ROLE_NAME_TAKEN` у поля (h41mL), сохранение в процессе (RU18I), режимы: создание (tFk5r), кастомная (PgD5z), `admin` только чтение (SQfgd), `developer`/`employee` с заблокированным именем (NvH0K). Тесты: features/roles/ui/RoleForm.test.tsx. Вёрстка по перечисленным фреймам, сверка с макетом в этой же задаче
- [x] 16.2 TDD: `DeleteRoleAction` — подтверждение (IhiVE), `ROLE_IN_USE` с числом и без кнопки удаления (rMkzI), «Удаляем…» (RMtlJ), лист снизу на 360 (znU0v). Тесты: features/roles/ui/DeleteRoleAction.test.tsx. Вёрстка по перечисленным фреймам
- [x] 16.3 TDD: `RolePage` `/admin/roles/new` и `/admin/roles/:id` — загрузка роли и каталога, сохранение, переход к списку, 404 роли, 360 (HwP7t). Тесты: pages/RolePage.test.tsx. Вёрстка по фрейму HwP7t, сверка с макетом в этой же задаче

## 17. portal: роли и начальник в карточке и создании сотрудника
> track: portal
> depends: 13
> specs: role-management → «Назначение ролей сотруднику»; employee-directory → «Начальник сотрудника»
> arch: Pages/EmployeePage; Pages/EmployeeCreatePage; UI-компоненты/RolesEditor; UI-компоненты/ManagerSelect
> files: portal/src/features/employees/ui/RolesEditor.tsx; portal/src/features/employees/ui/RolesEditor.test.tsx; portal/src/features/employees/ui/ManagerSelect.tsx; portal/src/features/employees/ui/ManagerSelect.test.tsx; portal/src/features/employees/model/employees.schema.ts; portal/src/features/employees/model/use-replace-roles.ts; portal/src/features/employees/model/employee-form-errors.ts; portal/src/pages/EmployeePage.tsx; portal/src/pages/EmployeeCreatePage.tsx
> frames: FW0pe, KeoDE, G6RHyX, iNpW9, AmDVX, Vh4uG, NPS1D, Y8Stw

- [x] 17.1 TDD: схема сотрудника (роли `{id, name}`; ~~`managerId`~~ и ~~`MANAGER_CYCLE`~~ отменены change `department-head-hierarchy`: начальник вычисляется по отделам), `use-replace-roles` по id ролей, ошибки снятия последнего/своего `admin`. Тесты: model/employees.schema (дополнить), use-replace-roles, employee-form-errors.test.ts. Реализация: employees.schema.ts, use-replace-roles.ts, employee-form-errors.ts
- [x] 17.2 TDD: `RolesEditor` — мультивыбор из справочника ролей (список приходит пропсом), `employee` неактивна «действует всегда», ошибки последнего/своего admin (NPS1D, Y8Stw). Тесты: ui/RolesEditor.test.tsx. Вёрстка по фреймам FW0pe, KeoDE, NPS1D, Y8Stw, сверка с макетом в этой же задаче
- [x] 17.3 ~~TDD: `ManagerSelect` — поиск, «Без начальника», сам сотрудник исключён, `MANAGER_CYCLE` у поля. Тесты: ui/ManagerSelect.test.tsx. Вёрстка по фреймам iNpW9, AmDVX, Vh4uG, сверка с макетом в этой же задаче~~ Отменено change `department-head-hierarchy`: начальник не задаётся вручную, выбор не нужен
- [x] 17.4 TDD: `EmployeePage` и `EmployeeCreatePage` — справочник ролей из `rolesListQuery` (страница достаёт, фича получает пропсом), `roleIds` при создании; ~~поле «Начальник» в профиле и форме создания~~ отменено change `department-head-hierarchy` (начальник показывается в карточке только для чтения). Тесты: pages/EmployeePage.test.tsx, EmployeeCreatePage.test.tsx. Вёрстка по фреймам FW0pe, KeoDE, G6RHyX, сверка с макетом в этой же задаче

## 18. Интеграционная проверка и документация
> track: integration
> depends: 6, 7, 10, 12, 15, 16, 17
> specs: access-control → «Единая проверка для приложений и агентов»; role-management → «Миграция существующих ролей»; access-control → «Изменение ролей действует сразу»
> arch: Services/AccessScopeResolver
> files: backend/src/modules/auth/README.md; backend/CLAUDE.md; backend/src/modules/tasks/README.md; backend/src/modules/transcription/README.md; portal/CLAUDE.md; portal/src/test/contract/**; backend/src/modules/auth/access-flow.e2e.spec.ts
> frames: —

- [x] 18.1 TDD: сквозной сценарий: админ создаёт роль «Руководитель отдела» (`tasks.read`=`department`), назначает сотруднику, сотрудник видит задачи отдела в `GET /tasks` и через агента, после снятия роли — только свои. Тесты: backend/src/modules/auth/access-flow.e2e.spec.ts. Реализация: правки по результатам
- [x] 18.2 Проверка контракта фронт–бэк: `UPDATE_CONTRACT=1` фикстуры `/auth/me`, `/admin/roles`, `/admin/permissions`, карточка сотрудника; полный `npm test` и `npm run typecheck` backend и portal один раз. Готово, когда все green
- [x] 18.3 Замер: запрос «роли → права → множество id» и `GET /tasks` для руководителя с поддеревом на 10k сотрудников укладывается в разумное время (зафиксировать цифры в README auth); при необходимости добавить индексы. Без тестов: бенчмарк-скрипт, результат фиксируется в документации
- [x] 18.4 Документация: разделы «Роли и права» в `backend/CLAUDE.md` и `auth/README.md` (каталог, области, миграция 053 и откат, эндпоинты, ошибки), «Доступ» в README задач и расшифровок, раздел про `usePermissions` и `features/roles` в `portal/CLAUDE.md`. Без тестов: документация

## 19. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18

- [x] 19.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 19.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

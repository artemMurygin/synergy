# auth

Вход, сессии, сотрудники, отделы, роли и права. Здесь описаны роли и доступ; восстановление пароля — в `../../CLAUDE.md`.

## Роли и права

Роль — именованный набор прав. Эффективное право пользователя — объединение прав всех его ролей. Роль `employee` (стартовые права) действует для каждого активного пользователя всегда и в назначениях не хранится. Права считаются на сервере на каждый запрос (`AccessScopeResolver`), в токен не попадают: смена роли видна без перевыпуска токена. Токен несёт только системные роли `admin`/`developer` (`rol`) для guard'ов.

### Каталог и области

Каталог закрытый (`domain/access/permission-catalog.ts`): `tasks.read`, `tasks.update`, `tasks.delete`, `tasks.create`, `transcripts.read`, `transcripts.update`, `site_monitor.read`, `catalog.edit`. Область есть у всех, кроме `tasks.create`, `site_monitor.read` и `catalog.edit`.

| Область | Чьи объекты доступны |
|---|---|
| `own` | свои |
| `department` | сотрудников своего отдела (без отдела сводится к `own`) |
| `subordinates` | свои и сотрудники (активные и уволенные) поддерева отделов, где пользователь назначен руководителем (`auth_departments.head_user_id`), включая вложенные отделы (глубина до 20, не более 5000 id) |
| `all` | все |

Иерархия строится по отделам, а не по персональной связи «начальник»: начальник сотрудника — руководитель ближайшего отдела вверх по `parent_id` от его отдела (не сам сотрудник); без отдела или без такого руководителя начальника нет. Область `department` — только свой отдел без дочерних. При смене руководителя отдела (`PATCH /admin/departments/:id`) и при увольнении доступ меняется сразу, без перевыпуска токена; увольнение снимает руководство (`clearHeadOf` в той же транзакции), возврат его не восстанавливает.

`department` и `subordinates` независимы и объединяются по ИЛИ; `all` шире обеих, `own` уже. Право без роли = отказ.

Системные роли (фиксированные UUID, нельзя удалить и переименовать): `admin` (весь каталог с `all`, неизменяем), `developer` и `employee` (право `site_monitor.read` по умолчанию не имеют; одинаковый стартовый состав: `tasks.create`; `tasks.read/update/delete` и `transcripts.read/update` с областью `own`).

### Фасад

`AccessScopeResolver` (экспорт `AuthModule`, токен `ACCESS_SCOPE_RESOLVER`): `resolve(userId, permission)` -> `OwnerScope` (`all` или множество id; пусто при отсутствии права, у уволенного и неизвестного пользователя), `effective(userId)`. Мемоизация на запрос. Модули `tasks` и `transcription` получают его через свой порт и адаптер.

### Миграция 053 и откат

`db/migrations/053_access_roles.sql` (одна транзакция): таблицы `auth_roles` (`system_key`, уникальный `name_key`) и `auth_role_permissions` (`role_id`, `permission`, `scope`, без CHECK по каталогу), сид трёх системных ролей, `auth_user_roles.role_id` с бэкфиллом из `role` (назначения `admin` и `developer` сохраняются), смена PK, удаление колонки `role`, `auth_user_profiles.manager_id` (FK на `auth_users`, `ON DELETE SET NULL`, индекс; позже удалена миграцией 056). Откат ручной, текст в комментарии в начале файла (вернуть `role` из `system_key`, удалить новые таблицы и колонку), и только вместе с предыдущей версией кода: флагом вернуть «всем всё» нельзя. Проверка миграции на реальной БД: `src/database/postgres/auth-migration.spec.ts`.

### Миграция 056 и откат

`db/migrations/056_drop_profile_manager.sql`: `DROP INDEX auth_user_profiles_manager_idx` и `ALTER TABLE auth_user_profiles DROP COLUMN manager_id`, затем снимает руководство уволенных: `UPDATE auth_departments SET head_user_id = NULL` для руководителей с `is_active = false` (до 056 увольнение руководство не снимало). Начальник теперь вычисляется по отделам. Откат (в комментарии к файлу): вернуть колонку `manager_id` (FK на `auth_users`, `ON DELETE SET NULL`) и индекс; данные не восстанавливаются, колонка будет пустой, снятое руководство уволенных не возвращается. Проверка: `src/database/postgres/auth-migration.spec.ts` и `src/modules/auth/infrastructure/postgres-role.repository.spec.ts` (056).

### Эндпоинты

Все `/admin/*` — только системная роль `admin` (иначе 403).

| Метод и путь | Что делает |
|---|---|
| `GET /admin/roles`, `GET /admin/roles/:id` | список (с числом прав и сотрудников) и карточка роли |
| `POST /admin/roles` `{ name, description, grants: [{ permission, scope? }] }` | создать, 201 |
| `PATCH /admin/roles/:id` | изменить; состав прав заменяется целиком |
| `DELETE /admin/roles/:id` | удалить свободную кастомную роль |
| `GET /admin/permissions` | каталог: право, описание, допустимые области |
| `PUT /admin/employees/:id/roles` `{ roleIds }` | заменить роли сотрудника, атомарно |
| `POST /admin/seed-passwords/claim` | засидировать отделы и сотрудников (только новых) из `AUTH_SEED_FILE` (пусто — `db/seeds/employees.json`) и отдать временные пароли файлом `seed-passwords.json`. **Без токена, пока в `auth_users` нет ни одной записи** (первый запуск); дальше — только `admin`. 200 `{ createdAt, updatedAt, count, passwords: [{ userId, login, fullName?, email?, temporaryPassword }] }` с `Content-Disposition: attachment` и `Cache-Control: no-store`; сотрудники, которым пароль задан в файле сида, в ответ не входят. Если задан `AUTH_SEED_PASSWORDS_FILE`, пароли пишутся в него до коммита, в ответ попадают и незабранные пароли CLI-сида, затем файл удаляется; не задан — файл собирается в памяти. Выдаётся один раз. 401 — пользователи уже есть, токена нет; 404 `SEED_PASSWORDS_NOT_FOUND` — новых сотрудников и незабранных паролей нет; 500 `SEED_INPUT_INVALID` (файл сида не читается или не прошёл проверку, в базе ничего не создано), `SEED_PASSWORDS_CORRUPTED` / `SEED_PASSWORDS_CLEANUP_FAILED` — файл остаётся на сервере |
| `GET /auth/me` | профиль, системные роли и `permissions` на момент запроса |

Карточка и список сотрудников отдают `roles: [{ id, name }]` и `managerId` и `manager { id, fullName }`: значения вычисляются по отделам, только чтение. Создание и изменение сотрудника `managerId` не принимают (лишнее поле даёт 400); начальника задаёт руководитель отдела (`PATCH /admin/departments/:id`).

### Ошибки

| Код | Статус | Когда |
|---|---|---|
| `ROLE_NOT_FOUND` | 404 | роли нет (в том числе в `roleIds`) |
| `ROLE_IN_USE` | 409 | роль назначена (в ответе число назначений) |
| `ROLE_SYSTEM_PROTECTED` | 409 | изменение или удаление системной роли |
| `ROLE_NAME_TAKEN` | 409 | имя занято (сравнение по trim + lower) |
| `PERMISSION_UNKNOWN` и недопустимая область | 400 | право вне каталога, область у `tasks.create` или `site_monitor.read` |
| `DEPARTMENT_HEAD_INACTIVE` | 409 | руководителем отдела назначают уволенного (`POST`/`PATCH /admin/departments`); строка пользователя блокируется, как при увольнении |

Снять `admin` с последнего активного администратора и с самого себя нельзя (409). Коды `MANAGER_CYCLE` и `MANAGER_INVALID` и поле `managerId` в запросах удалены вместе с персональной связью «начальник».

### Аудит

Создание, изменение, удаление роли и смена назначений публикуют событие `RoleChanged` через outbox и пишут структурный лог; только идентификаторы, без персональных данных.

### Проверки

- Сквозной сценарий для `subordinates` (роль с `tasks.read=subordinates`, руководитель отдела видит задачи своего и вложенного отдела; после смены руководителя отдела или увольнения не видит, без нового токена) — там же. Сквозной сценарий (админ создаёт «Руководитель отдела» с `tasks.read=department`, назначает, сотрудник видит задачи отдела в `GET /tasks` и через агента, после снятия роли только свои): `access-flow.e2e.spec.ts`.
- Контракт с порталом: `interface/http/roles-contract.spec.ts` (`UPDATE_CONTRACT=1` перезаписывает фикстуры в `portal/src/test/contract/`).

### Оргструктура для агента

Чтение оргструктуры для инструментов агента, без HTTP: порт `OrgStructureReaderPort` (`domain/ports`), адаптер `OrgStructureReader` (`infrastructure/org-structure-reader.ts`), общий SQL поддерева отделов `infrastructure/department-subtree.sql.ts` (его же использует `SlonikHierarchyQuery.subordinatesOf`; глубина ограничена `MAX_HIERARCHY_DEPTH`, циклы отсекаются). Email не читается.

- `GetOrgPositionUseCase.execute(userId)`: отдел, начальник, `isHead`, варианты «моего отдела» `myDepartments[]` с готовыми `departmentIds` и число подчинённых. Варианты считает `MyDepartmentOptions` (`domain/org`): корни возглавляемых отделов, не вложенные в другой возглавляемый; у рядового - его отдел без вложенных; без отдела пусто.
- `ListOrgEmployeesUseCase.execute(userId, {scope, departmentId?, query?, limit, page})`: `subordinates` (объединение вариантов минус сам пользователь) или `department`; `query` по ФИО и логину, по словам. Недоступный отдел - `DepartmentNotFoundError`, как несуществующий; без `departmentId` единственный вариант берётся сам, при нескольких - `DepartmentChoiceRequiredError`.
- `ListDepartmentMembersUseCase.execute(departmentIds)`: активные сотрудники ровно переданных отделов и `unknownDepartmentIds`; нужен `tasks` для поиска задач отдела.
- Все три use case'а экспортирует `AuthModule`; любая заглушка `AuthModule` в e2e обязана их подставлять.
- Проверки: `infrastructure/postgres-org-structure-reader.spec.ts` (DB, согласованность с `subordinatesOf`); сквозной сценарий вместе с задачами - `../assistant/org-structure-flow.e2e.spec.ts`.

### Замер на 10k сотрудников

Скрипт: `PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://user:pass@host:5433/postgres node --import tsx scripts/access-bench/cli.ts [--users=10000] [--tasks=50000] [--runs=20]`. Создаёт временную базу, засевает дерево (ветвление 4, у корня поддерево на всю компанию, срезается лимитом 5000) и 50 000 задач, измеряет на боевых классах и удаляет базу. Каждый сотрудник в своём отделе (`d<n>`, родитель `d<(n-1)/4>`), у корневого отдела руководитель — корень. Локальный PostgreSQL, 20 прогонов после прогрева (замер после перехода на отделы; запрос `subordinatesOf` теперь идёт по `auth_departments`, значения шумят от прогона к прогону: контрольная операция `own` дрейфует 53–76 мс):

| Операция | Среднее | p95 |
|---|---|---|
| `subordinatesOf` (рекурсивный CTE по отделам, 5000 id) | 43-55 мс | 51-93 мс |
| роли -> права -> множество id (`resolve`) | 54-59 мс | 87-104 мс |
| `GET /tasks` руководителя (resolve + страница из 20, видно 25 005 задач) | 160-214 мс | 251-350 мс |
| `GET /tasks` обычного сотрудника (область `own`) | 75-76 мс | 104-131 мс |

Вывод: укладывается в разумное время, дополнительные индексы не нужны. Проверен индекс `task(initiator_id)`: заметного выигрыша нет (121 и 55 мс), в миграцию не добавлялся. Ограничение: при более чем 5000 подчинённых список обрезается (риск из design; следующий шаг — подзапрос без материализации).

## Перенос пользователей (временно)

Одноразовый перенос отделов и сотрудников с develop на prod. Эндпоинты **без авторизации** (`@Public()`, без RolesGuard и OriginGuard) и отдают хэши паролей; **после переноса их нужно удалить** (`UserTransferController`, `ExportUsersUseCase`, `ImportUsersUseCase`, `SlonikUserTransferExportQuery`, порт и тип снимка; миграций нет).

| Метод и путь | Что делает |
|---|---|
| `GET /admin/users/export` | 200 `{ departments, users }`, `Cache-Control: no-store` |
| `POST /admin/users/import?dryRun=true\|false` | тело = формат выгрузки; 200 `{ dryRun, departments: { created, skipped }, users: { created: [{ userId, login }], skipped } }` |

Формат совпадает с файлом сида (`{ departments, users }`). Отделы: `id`, `name`, `parent`, `head` (только активный руководитель). Сотрудники, включая уволенных: `id`, `login`, `passwordHash` (argon2id как есть), `mustChangePassword`, `isActive`, непустые поля профиля, `roles` только системные `admin`/`developer`; без профиля (legacy) только `id`, `login`, `passwordHash`, `mustChangePassword`, `isActive`. Загружаются только новые, существующие пропускаются (повторная загрузка ничего не меняет); пароль переносится хэшем, временных паролей нет.

`dryRun=true` выполняет полную загрузку и откатывает её: в базе ничего не остаётся, отчёт равен боевому (ловит и ошибки уровня БД).

Ошибки: 400 `USER_IMPORT_INVALID` + `problems: string[]` (схема не прошла, хэш не argon2id, `isActive:false` у руководителя отдела из того же файла и т.п.), ничего не создаётся; 413 при теле больше 2 МБ.

Не переносятся: кастомные роли и их назначения, сессии, токены, заявки на сброс пароля, обновление уже существующих пользователей.

Порядок переноса (`DEV` и `PROD` — адреса сервисов):

```bash
curl -sS "$DEV/admin/users/export" -o users-export.json
curl -sS -X POST "$PROD/admin/users/import?dryRun=true" -H 'Content-Type: application/json' --data-binary @users-export.json
curl -sS -X POST "$PROD/admin/users/import" -H 'Content-Type: application/json' --data-binary @users-export.json
curl -sS -X POST "$PROD/auth/login" -H 'Content-Type: application/json' -d '{"login":"<login>","password":"<прежний пароль>"}'
rm users-export.json
```

Файл содержит хэши паролей: после проверки входа удалить его, затем удалить эндпоинты.

Сквозной сценарий на двух временных базах (нужен `PROGRAMS_ETL_TEST_ADMIN_URL`): `spec/e2e/user-transfer-flow.e2e.spec.ts`.

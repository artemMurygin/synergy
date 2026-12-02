## 1. auth, БД: иерархия по отделам и удаление `manager_id`
> track: backend
> depends: —
> specs: employee-directory → «Начальник сотрудника»; access-control → «Области действия»
> arch: Services/HierarchyQuery; Services/SlonikHierarchyQuery; Services/SlonikEmployeeQuery; Services/SlonikUserProfileRepository; Entities/EmployeeProfile; Value Objects/ManagerRef
> files: backend/db/migrations/056_drop_profile_manager.sql; backend/src/modules/auth/domain/ports/hierarchy-query.port.ts; backend/src/modules/auth/infrastructure/slonik-hierarchy.query.ts; backend/src/modules/auth/infrastructure/postgres-hierarchy.query.spec.ts; backend/src/modules/auth/infrastructure/slonik-employee.query.ts; backend/src/modules/auth/infrastructure/postgres-employee-query.spec.ts; backend/src/modules/auth/infrastructure/slonik-user-profile.repository.ts; backend/src/modules/auth/infrastructure/postgres-employee.repositories.spec.ts; backend/src/modules/auth/domain/employee-profile.ts; backend/src/modules/auth/domain/employee-profile.spec.ts
> frames: —

- [x] 1.1 Миграция `056_drop_profile_manager.sql`: `DROP INDEX auth_user_profiles_manager_idx`, `ALTER TABLE auth_user_profiles DROP COLUMN manager_id`, комментарий с откатом (вернуть колонку с FK `ON DELETE SET NULL` и индекс; данные не восстанавливаются). Без тестов: SQL; применение проверяется DB-тестами 1.2–1.4 на реальной БД (адрес из POSTGRES_URL в backend/.env)
- [x] 1.2 TDD: `SlonikHierarchyQuery.subordinatesOf(userId, maxDepth)` — рекурсивный CTE: старт с отделов, где `head_user_id = userId`, шаг по `parent_id` вниз, результат — профили (включая уволенных) с `department_id` в поддереве, без самого пользователя, глубина ≤ maxDepth, защита от цикла массивом пути, `LIMIT MAX_SUBORDINATES`. Сценарии: руководитель двух отделов в разных ветках, вложенность 3 уровня, руководитель вложенного отдела входит в подчинённые вышестоящего, не руководитель → пусто. `managerChain` удалить из порта и адаптера. Тесты: backend/src/modules/auth/infrastructure/postgres-hierarchy.query.spec.ts. Реализация: domain/ports/hierarchy-query.port.ts, infrastructure/slonik-hierarchy.query.ts. Готово, когда тесты green и `npm run typecheck` проходит
- [x] 1.3 TDD: начальник в `SlonikEmployeeQuery` (`findById` и `list`) через `LEFT JOIN LATERAL` — обход вверх от `department_id`, первый отдел с `head_user_id IS NOT NULL AND head_user_id <> user_id` по возрастанию глубины, `LIMIT 1`; `managerId` и `manager { id, fullName }` из найденного руководителя. Сценарии из spec «Начальник сотрудника»: рядовой, руководитель своего отдела → вышестоящий, отдел в другой ветке не влияет, отдел без руководителя → выше, корень → нет, без отдела → нет; плюс инвариант «начальник видит сотрудника в `subordinatesOf`» на одном наборе данных. Тесты: backend/src/modules/auth/infrastructure/postgres-employee-query.spec.ts. Реализация: infrastructure/slonik-employee.query.ts
- [x] 1.4 TDD: `EmployeeProfile` без `managerId`; `SlonikUserProfileRepository` не читает и не пишет `manager_id`; методы `setManager` и `clearManagerOfSubordinates` удаляются из порта `UserProfileRepository`, адаптера и `FakeProfiles` в `application/test-doubles.ts`. Тесты: domain/employee-profile.spec.ts, infrastructure/postgres-employee.repositories.spec.ts (убрать проверки начальника, профиль сохраняется и читается после миграции 056). Реализация: domain/employee-profile.ts, domain/ports/user-profile-repository.port.ts, infrastructure/slonik-user-profile.repository.ts, application/test-doubles.ts

## 2. auth, приложение и admin API: без ручного начальника, увольнение снимает руководство
> track: backend
> depends: 1
> specs: employee-directory → «Начальник сотрудника»; employee-directory → «Уволенный сотрудник»; employee-directory → «Справочник отделов»
> arch: Services/DepartmentRepository; Services/SlonikDepartmentRepository; Services/DismissEmployeeUseCase; Services/CreateEmployeeUseCase, UpdateEmployeeProfileUseCase; Services/SetEmployeeManagerUseCase
> files: backend/src/modules/auth/domain/ports/department-repository.port.ts; backend/src/modules/auth/infrastructure/slonik-department.repository.ts; backend/src/modules/auth/application/dismiss-employee.use-case.ts; backend/src/modules/auth/application/create-employee.use-case.ts; backend/src/modules/auth/application/update-employee-profile.use-case.ts; backend/src/modules/auth/application/set-employee-manager.use-case.ts; backend/src/modules/auth/domain/errors.ts; backend/src/modules/auth/interface/auth-error-status.ts; backend/src/modules/auth/interface/http/admin.schemas.ts; backend/src/modules/auth/auth.module.ts
> frames: —

- [x] 2.1 TDD: `DepartmentRepository.clearHeadOf(userId)` — `head_user_id = NULL` у всех отделов пользователя одним `UPDATE` в транзакции вызывающего; `FakeDepartments` реализует то же. Тесты: infrastructure/postgres-employee.repositories.spec.ts (дополнить), application/departments.use-cases.spec.ts при необходимости. Реализация: domain/ports/department-repository.port.ts, infrastructure/slonik-department.repository.ts, application/test-doubles.ts
- [x] 2.2 TDD: `DismissEmployeeUseCase` вызывает `departments.clearHeadOf(userId)` вместо `clearManagerOfSubordinates` в той же транзакции `ActiveAdminGuard.run`; повторное увольнение идемпотентно; `RestoreEmployeeUseCase` руководство не возвращает. Сценарии «Увольнение руководителя» и «Возврат уволенного руководителя». Тесты: application/dismiss-employee.use-case.spec.ts, application/restore-employee.use-case.spec.ts. Реализация: application/dismiss-employee.use-case.ts
- [x] 2.3 TDD: удалить ручное назначение начальника: `SetEmployeeManagerUseCase` и его spec, `managerId` во входе `CreateEmployeeUseCase` и `UpdateEmployeeProfileUseCase`, ошибки `ManagerCycleError` (`MANAGER_CYCLE`) и `ManagerInvalidError` (`MANAGER_INVALID`) с маппингом статусов, регистрация в `auth.module.ts`. Тесты: application/create-employee.use-case.spec.ts, update-employee-profile.use-case.spec.ts, interface/auth-error-status.spec.ts (убрать сценарии начальника, остальное green). Реализация: перечисленные файлы
- [x] 2.4 TDD: admin API — `managerId` удалён из `createEmployeeSchema` и `updateEmployeeSchema`; запрос с `managerId` → 400; в ответе карточки `managerId` и `manager` остаются (вычисленные). Тесты: interface/http/admin-employees.controller.spec.ts, interface/http/admin-api.e2e.spec.ts (сценарий «Поле начальника во входе»). Реализация: interface/http/admin.schemas.ts

## 3. auth, загрузка из файла и генератор сида
> track: backend
> depends: 2
> specs: employee-directory → «Начальная загрузка из файла»
> arch: Services/SeedDirectoryUseCase
> files: backend/src/modules/auth/application/seed-users.cli.ts; backend/src/modules/auth/application/seed-users.cli.spec.ts; backend/src/modules/auth/application/seed-users.use-case.ts; backend/src/modules/auth/application/seed-users.use-case.spec.ts; backend/scripts/build-employees-seed.mjs; backend/db/seeds/employees.overrides.json; backend/db/seeds/employees.json; backend/db/seeds/users.example.json
> frames: —

- [x] 3.1 TDD: схема файла без поля `manager` у сотрудника (строгая схема: файл с `manager` отклоняется с сообщением); `SeedDirectoryUseCase` без проверок начальника (неизвестный, уволенный, сам себе, цикл) и без шага назначения начальника; начальники новых сотрудников вычисляются по отделам из файла (проверка через `EmployeeQuery` не нужна, достаточно отсутствия записи). Сценарии «Первая загрузка» с вложенным отделом и «Поле начальника в файле». Тесты: application/seed-users.cli.spec.ts, application/seed-users.use-case.spec.ts (describe 'managers' заменить). Реализация: application/seed-users.cli.ts, application/seed-users.use-case.ts
- [x] 3.2 Генератор `build-employees-seed.mjs`: не выводит `manager`, удалено правило «manager остаётся, если у отдела нет руководителя»; секция overrides `managers` — ошибка с подсказкой «задайте руководителя отдела в departmentHeads». Из `employees.overrides.json` удалить секцию `managers` (четыре правки уже следуют из отделов, Мамедов получает начальника Кузнецову — решение пользователя). Пересобрать `employees.json`: `npm run seed:employees:build -- --main ~/Downloads/'Новая таблица-2.xlsx' --emails ~/Downloads/'Список КД для Мурыгина Артёма.xlsx'`; сверить, что изменилось только удаление `manager` (58 отделов, 456 пользователей, id и отделы прежние). `users.example.json` без `manager`. Без тестов: скрипт-генератор; проверка — сверка файлов и валидация `SeedDirectoryUseCase` на фейках из test-doubles (временный spec, удалить после)

## 4. portal: схема сотрудника без `managerId` во входе
> track: portal
> depends: 2
> specs: employee-directory → «Начальник сотрудника»
> arch: Features/employees
> files: portal/src/features/employees/model/employees.schema.ts; portal/src/features/employees/model/employees.schema.test.ts; portal/src/test/contract/**
> frames: —

- [x] 4.1 TDD: в `employees.schema.ts` убрать `managerId` из типов входа создания и изменения сотрудника; в схеме ответа `managerId` и `manager` остаются `nullish`. Тесты: features/employees/model/employees.schema.test.ts (новый файл; вход без `managerId`, ответ с вычисленным начальником парсится). Реализация: features/employees/model/employees.schema.ts. Готово, когда `npm test` по файлу и `npm run typecheck` в portal green

## 5. Интеграционная проверка и документация
> track: integration
> depends: 1, 2, 3, 4
> specs: access-control → «Области действия»; employee-directory → «Справочник отделов»
> arch: Services/AccessScopeResolver; Services/HierarchyQuery
> files: backend/src/modules/auth/access-flow.e2e.spec.ts; backend/src/modules/auth/README.md; backend/README.md; backend/CLAUDE.md; portal/src/test/contract/**
> frames: —

- [x] 5.1 TDD: сквозной сценарий: админ создаёт роль с `tasks.read` = `subordinates` и назначает её руководителю отдела; руководитель видит в `GET /tasks` задачи сотрудников своего и вложенного отдела; после смены руководителя отдела (`PATCH /admin/departments/:id`) или увольнения — не видит, без перевыпуска токена. Тесты: backend/src/modules/auth/access-flow.e2e.spec.ts. Реализация: правки по результатам
- [x] 5.2 Контракт фронт–бэк: обновить фикстуры карточки сотрудника (`UPDATE_CONTRACT=1`); полный `npm test`, `npm run typecheck`, `npm run lint` в backend и `npm test`, `npm run typecheck` в portal один раз. Готово, когда всё green
- [x] 5.3 Документация: `auth/README.md` (иерархия по отделам, область `subordinates`, увольнение снимает руководство, удалены `managerId`/`MANAGER_CYCLE`, миграция 056 и откат; замер `access-bench` пересчитать, если поменялся запрос), `backend/README.md` (формат файла загрузки без `manager`, overrides без `managers`), `backend/CLAUDE.md` при упоминании начальника. Без тестов: документация

## 6. Code review
> track: review
> depends: 1, 2, 3, 4, 5

- [ ] 6.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 6.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

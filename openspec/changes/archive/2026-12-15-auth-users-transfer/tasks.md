## 1. auth: хэш пароля и флаги в начальной загрузке
> track: backend
> depends: —
> specs: employee-directory → «Начальная загрузка из файла»
> arch: Entities/User; Value Objects/PasswordHash; Services/ProvisionEmployee; Services/parseSeedInput; Services/SeedUsersUseCase
> files: backend/src/modules/auth/domain/user.ts; backend/src/modules/auth/domain/password-hash.ts; backend/src/modules/auth/domain/errors.ts; backend/src/modules/auth/application/provision-employee.ts; backend/src/modules/auth/application/seed-users.cli.ts; backend/src/modules/auth/application/seed-users.use-case.ts; backend/src/modules/auth/spec/domain/**; backend/src/modules/auth/spec/application/**
> frames: —

- [x] 1.1 TDD: `PasswordHash.ofArgon2(value)` принимает строку с префиксом `$argon2id$` и бросает `InvalidPasswordHashError` (новая ошибка в `domain/errors.ts`) для любой другой; `User.create({ id, login, passwordHash, mustChangePassword, isActive, createdAt })` создаёт пользователя с заданными флагами, `createWithTemporaryPassword` делегирует ей с `mustChangePassword: true`, `isActive: true`. Тесты: backend/src/modules/auth/spec/domain/password-hash.spec.ts, backend/src/modules/auth/spec/domain/user-create.spec.ts. Реализация: domain/password-hash.ts, domain/user.ts. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `ProvisionEmployee.execute` принимает необязательные `mustChangePassword` и `isActive` (по умолчанию `true`) и создаёт пользователя через `User.create`; при `isActive: false` профиль и отдел сохраняются. Существующие тесты `provision-employee.spec.ts` остаются зелёными. Тесты: backend/src/modules/auth/spec/application/provision-employee-flags.spec.ts. Реализация: application/provision-employee.ts
- [x] 1.3 TDD: `parseSeedInput` принимает у сотрудника необязательные `passwordHash` (непустая строка), `mustChangePassword` (boolean), `isActive` (boolean); legacy-формат не меняется. Тесты: backend/src/modules/auth/spec/application/seed-input-transfer-fields.spec.ts. Реализация: application/seed-users.cli.ts (схема `employeeSchema`), `SeedUserEntry` в application/seed-users.use-case.ts
- [x] 1.4 TDD: `SeedUsersUseCase` с `passwordHash`: хэш сохраняется как есть (хэшер и генератор не вызываются), `generatedPassword` в отчёте нет; `mustChangePassword` и `isActive` применяются, в том числе для legacy-записей без ФИО. Проблемы валидации (всё до записи, ничего не создаётся): указаны и `password`, и `passwordHash`; хэш не argon2id; сотрудник с `isActive: false` из того же файла указан руководителем отдела. Покрыть все новые сценарии дельты спеки employee-directory. Тесты: backend/src/modules/auth/spec/application/seed-users-transfer.spec.ts. Реализация: application/seed-users.use-case.ts

## 2. auth: выгрузка пользователей (чтение)
> track: backend
> depends: —
> specs: user-transfer → «Выгрузка пользователей»
> arch: Value Objects/UserTransferSnapshot; Services/UserTransferExportQuery; Services/SlonikUserTransferExportQuery; Services/ExportUsersUseCase
> files: backend/src/modules/auth/domain/user-transfer-snapshot.ts; backend/src/modules/auth/domain/ports/user-transfer-export-query.port.ts; backend/src/modules/auth/infrastructure/slonik-user-transfer-export.query.ts; backend/src/modules/auth/application/export-users.use-case.ts; backend/src/modules/auth/spec/infrastructure/**; backend/src/modules/auth/spec/application/export-users.use-case.spec.ts
> frames: —

- [x] 2.1 без тестов: тип `UserTransferSnapshot` в домене (`departments: { id, name, parent?, head? }[]`, `users: { id, login, passwordHash, mustChangePassword, isActive, lastName?, firstName?, middleName?, departmentId?, position?, email?, scrmEmployeeId?, roles: ('admin' | 'developer')[] }[]`, совместим по полям с входом сида, без импорта из application) и абстрактный порт `UserTransferExportQuery.snapshot(): Promise<UserTransferSnapshot>`; только типы. Проверка: typecheck
- [x] 2.2 TDD: `SlonikUserTransferExportQuery.snapshot()` отдаёт все отделы (с `parent`; `head` только если руководитель активен) и всех пользователей, включая уволенных, с хэшем, флагами, непустыми полями профиля (без профиля — без полей профиля) и только системными ролями `admin`/`developer` (кастомные не попадают). Тесты с реальной БД (пропускаются без `PROGRAMS_ETL_TEST_ADMIN_URL`, запуск — backend/CLAUDE.md): backend/src/modules/auth/spec/infrastructure/postgres-user-transfer-export.query.spec.ts. Реализация: infrastructure/slonik-user-transfer-export.query.ts
- [x] 2.3 TDD: `ExportUsersUseCase.execute()` возвращает снимок из порта. Тесты (fake-порт): backend/src/modules/auth/spec/application/export-users.use-case.spec.ts. Реализация: application/export-users.use-case.ts

## 3. auth: загрузка выгрузки и HTTP
> track: backend
> depends: 1, 2
> specs: user-transfer → «Выгрузка пользователей»; user-transfer → «Загрузка выгрузки»
> arch: Services/ImportUsersUseCase; Services/UserImportInvalidError; Services/UserTransferController; Services/log-redact-paths.ts
> files: backend/src/modules/auth/application/import-users.use-case.ts; backend/src/modules/auth/domain/errors.ts; backend/src/modules/auth/interface/auth-error-status.ts; backend/src/modules/auth/interface/http/user-transfer.controller.ts; backend/src/modules/auth/auth.module.ts; backend/src/shared/logger/log-redact-paths.ts; backend/src/shared/logger/log-redact-paths.spec.ts; backend/src/modules/auth/spec/application/import-users.use-case.spec.ts; backend/src/modules/auth/spec/interface/**
> frames: —

- [x] 3.1 TDD: `ImportUsersUseCase.execute(body, { dryRun })` разбирает тело через `parseSeedInput` и вызывает `SeedUsersUseCase`; при `dryRun: true` транзакция откатывается служебной ошибкой из хука `beforeCommit`, а отчёт совпадает с боевым; отчёт `{ dryRun, departments: { created, skipped }, users: { created: { userId, login }[], skipped } }` без паролей; ошибка схемы или `SeedValidationError` → `UserImportInvalidError` (код `USER_IMPORT_INVALID`, `problems`). Тесты: backend/src/modules/auth/spec/application/import-users.use-case.spec.ts. Реализация: application/import-users.use-case.ts, domain/errors.ts
- [x] 3.2 TDD: `UserTransferController` (`@Public()`, `admin/users`, без ролей и без `OriginGuard`): `GET export` → 200 снимок с `Cache-Control: no-store`; `POST import` с `?dryRun=true|false` (по умолчанию false) → 200 отчёт; `UserImportInvalidError` → 400 `USER_IMPORT_INVALID` с `problems` (маппинг в `auth-error-status.ts`); контроллер и use case'ы зарегистрированы в `auth.module.ts`, адаптер порта выгрузки привязан к токену. Тесты: backend/src/modules/auth/spec/interface/http/user-transfer.controller.spec.ts. Реализация: interface/http/user-transfer.controller.ts, interface/auth-error-status.ts, auth.module.ts
- [x] 3.3 TDD: `*.passwordHash` редактируется в журнале (тело запроса и ответ). Тесты: backend/src/shared/logger/log-redact-paths.spec.ts. Реализация: backend/src/shared/logger/log-redact-paths.ts

## 4. Интеграционная проверка и документация
> track: integration
> depends: 3
> specs: user-transfer → «Выгрузка пользователей»; user-transfer → «Загрузка выгрузки»; employee-directory → «Начальная загрузка из файла»
> arch: Services/UserTransferController; Services/ExportUsersUseCase; Services/ImportUsersUseCase
> files: backend/src/modules/auth/spec/e2e/user-transfer-flow.e2e.spec.ts; backend/src/modules/auth/README.md
> frames: —

- [x] 4.1 TDD: сквозной сценарий на двух временных базах (пропускается без `PROGRAMS_ETL_TEST_ADMIN_URL`): на источнике отделы с вложенностью и руководителем, активные и уволенный сотрудник, сотрудник без профиля, кастомная роль; `GET /admin/users/export` → `POST /admin/users/import?dryRun=true` на цели (в базе пусто, отчёт полный) → боевая загрузка → `POST /auth/login` прежним паролем успешен, уволенный войти не может, `id` совпадают, кастомной роли нет → повторная загрузка: всё пропущено → ошибочное тело: 400 `USER_IMPORT_INVALID`, ничего не создано. Тесты: backend/src/modules/auth/spec/e2e/user-transfer-flow.e2e.spec.ts
- [x] 4.2 без тестов: документация. В backend/src/modules/auth/README.md раздел «Перенос пользователей (временно)»: эндпоинты без авторизации, формат, `dryRun`, ошибки, что не переносится, порядок переноса (curl: выгрузка с develop → dryRun → загрузка → проверка входа → удалить файл) и пометка, что эндпоинты удаляются после переноса. Проверка: раздел есть, команды соответствуют реализации

## 5. Code review
> track: review
> depends: 1, 2, 3, 4

- [ ] 5.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 5.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

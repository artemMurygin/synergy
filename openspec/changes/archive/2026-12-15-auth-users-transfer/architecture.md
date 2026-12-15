# Architecture: auth-users-transfer

## Scope
Только backend, модуль `auth`: доработка начальной загрузки (хэш пароля, флаги смены пароля и активности) и два временных публичных эндпоинта: выгрузка и загрузка пользователей. Фронтенды не меняются.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `User` (`domain/user.ts`) | existing, изменяется | да | `id`, `login`, `passwordHash`, `mustChangePassword`, `isActive` | новая фабрика `User.create({ id, login, passwordHash, mustChangePassword, isActive, createdAt })` для создания с заданными флагами; `createWithTemporaryPassword` остаётся и делегирует ей |
| `Department` (`domain/department.ts`) | existing | да | `id`, `name`, `parentId`, `headUserId` | без изменений |
| `EmployeeProfile` (`domain/employee-profile.ts`) | existing | нет (1:1 с `User`) | ФИО, отдел, должность, email, SCRM id | без изменений |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| `User` | `User` | `Login`, `PasswordHash` | уволенный не входит; хэш непустой |
| `Department` | `Department` | `DepartmentName` | руководитель — активный сотрудник (проверяет сид/use case); дерево без циклов |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `PasswordHash` (`domain/password-hash.ts`) | `value` | existing; новый конструктор `PasswordHash.ofArgon2(value)` — отклоняет строку без префикса `$argon2id$` (`InvalidPasswordHashError`), используется для хэшей из внешнего входа |
| `UserTransferSnapshot` (`domain/user-transfer-snapshot.ts`) | `departments: SeedDepartmentEntry[]`, `users: TransferredUserEntry[]` | new; тип выгрузки = `SeedInput` с обязательными `id`, `passwordHash`, `mustChangePassword`, `isActive` у сотрудника; только данные, без поведения |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `SeedUsersUseCase` (`application/seed-users.use-case.ts`) | application, existing, изменяется | `SeedUserEntry` получает `passwordHash?`, `mustChangePassword?`, `isActive?`; проверки: пароль и хэш вместе запрещены, хэш через `PasswordHash.ofArgon2`, неактивный из файла не может быть руководителем; хэш из файла идёт в `Credentials` без хэшера и генератора |
| `parseSeedInput` (`application/seed-users.cli.ts`) | application, existing, изменяется | Zod-схема сотрудника получает `passwordHash`, `mustChangePassword`, `isActive` |
| `ProvisionEmployee` (`application/provision-employee.ts`) | application, existing, изменяется | `ProvisionEmployeeInput` получает `mustChangePassword?` и `isActive?` (по умолчанию `true`), создаёт пользователя через `User.create` |
| `UserTransferExportQuery` (`domain/ports/user-transfer-export-query.port.ts`) | domain (порт), new | чтение снимка для выгрузки |
| `SlonikUserTransferExportQuery` (`infrastructure/slonik-user-transfer-export.query.ts`) | infrastructure, new | два SQL-запроса: отделы (руководитель только активный); пользователи `LEFT JOIN auth_user_profiles` + системные роли `admin`/`developer` по `auth_roles.system_key` |
| `ExportUsersUseCase` (`application/export-users.use-case.ts`) | application, new | собирает `UserTransferSnapshot` из порта |
| `ImportUsersUseCase` (`application/import-users.use-case.ts`) | application, new | разбирает тело через `parseSeedInput`, вызывает `SeedUsersUseCase`; при `dryRun` откатывает транзакцию через хук `beforeCommit` и возвращает отчёт; ошибки схемы и `SeedValidationError` → `UserImportInvalidError` |
| `UserImportInvalidError` (`domain/errors.ts`) | domain, new | код `USER_IMPORT_INVALID`, `problems: string[]`; маппинг в 400 в `auth-error-status.ts` |
| `UserTransferController` (`interface/http/user-transfer.controller.ts`) | interface, new | `@Public()`, `admin/users`: `GET export` (`Cache-Control: no-store`), `POST import?dryRun` |
| `log-redact-paths.ts` (`shared/logger`) | shared, existing, изменяется | `*.passwordHash` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `User.create` | `{ id, login: Login, passwordHash: PasswordHash, mustChangePassword: boolean, isActive: boolean, createdAt: Date }` | `User` | создание с заданными флагами |
| `PasswordHash.ofArgon2` | `value: string` | `PasswordHash` | бросает `InvalidPasswordHashError`, если не argon2id |
| `ProvisionEmployee.execute` | `ProvisionEmployeeInput` (+ `mustChangePassword?`, `isActive?`) | `ProvisionEmployeeResult` | без изменений контракта, кроме новых полей |
| `SeedUsersUseCase.execute` | `input: SeedInput, hooks?: SeedHooks` | `SeedResult` | существующая сигнатура; у созданных с хэшем нет `generatedPassword` |
| `UserTransferExportQuery.snapshot` | — | `Promise<UserTransferSnapshot>` | все отделы и все пользователи |
| `ExportUsersUseCase.execute` | — | `Promise<UserTransferSnapshot>` | выгрузка |
| `ImportUsersUseCase.execute` | `body: unknown, options: { dryRun: boolean }` | `Promise<UserImportReport>` (`{ dryRun, departments: { created, skipped }, users: { created: { userId, login }[], skipped: string[] } }`) | загрузка или проверка |
| `UserTransferController.export` | — | `UserTransferSnapshot` | `GET /admin/users/export` |
| `UserTransferController.import` | `@Body() body: unknown`, `@Query('dryRun')` | `UserImportReport` | `POST /admin/users/import` |

---

## Frontend — UI Model

Не затрагивается: фронтенды не меняются, экранов нет.

### Паттерны, которые нужно учесть при проектировании
Не применимо (нет фронтенда).

---

## Diagrams

Диаграммы на Miro не создавались: изменение маленькое и затрагивает один модуль. Потоки в текстовом виде:

### 1. Domain Entity Interaction
`UserTransferSnapshot` → (`departments`: `Department` + `parent` + активный `head` → `User`) и (`users`: `User` + `EmployeeProfile` + системные `Role`). При загрузке: `User` (через `User.create` с `PasswordHash.ofArgon2`) → `EmployeeProfile` → `Department.assignHead`.

### 2. External Modules Interaction
Нет взаимодействия с другими модулями. Внешний участник — оператор с curl: `develop GET /admin/users/export` → файл → `prod POST /admin/users/import`.

### 3. Layer Interaction — от Controller до Response
Выгрузка: `UserTransferController.export` → `ExportUsersUseCase` → `UserTransferExportQuery` (`SlonikUserTransferExportQuery`) → PostgreSQL → JSON + `no-store`.
Загрузка: `UserTransferController.import` → `ImportUsersUseCase` → `parseSeedInput` → `SeedUsersUseCase` (транзакция: отделы → `ProvisionEmployee` → руководители; при `dryRun` откат в `beforeCommit`) → отчёт 200. Ошибки: схема/`SeedValidationError` → `UserImportInvalidError` → 400 `USER_IMPORT_INVALID`.

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — не применимо
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (текстом, без Miro)
- [x] Пользователь подтвердил переход к tasks.md

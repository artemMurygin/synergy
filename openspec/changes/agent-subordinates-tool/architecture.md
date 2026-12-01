# Architecture: agent-subordinates-tool

## Scope

Только backend: модули `auth` (чтение оргструктуры), `assistant` (инструменты роутера), `tasks` (поиск по отделам), `vocal-ai` (id сотрудников, несвязанные, время) и `shared/time`. Клиенты, HTTP API и миграции не меняются.

Сокращения: `auth/` = `backend/src/modules/auth/`, аналогично `assistant/`, `tasks/`, `vocal-ai/`; `shared/` = `backend/src/shared/`.

---

## Backend — Domain Model

### Entities

Новых нет.

### Aggregates

Новых нет.

### Value Objects

| Name | Поля | Почему VO |
|---|---|---|
| `MyDepartmentOptions` (new, `auth/domain/org/my-department-options.ts`) | `isHead`, `options: { departmentId, name, departmentIds, departmentNames }[]` | Неизменяемый; считает варианты «моего отдела» из узлов дерева: корни возглавляемых отделов или свой отдел; защита от циклов |
| `MoscowCalendar` (new, `shared/time/moscow-calendar.ts`) | `now: Date` | Неизменяемый; дата, время, день недели и границы периодов по Москве |
| `TaskFilter` (existing, `tasks/domain/task-filter.ts`) | + `assigneeIds` | Пустой набор = «ничего» |
| `CallFilter` (existing, `vocal-ai/domain/analytics/call-filter.value-object.ts`) | + `excludedEmployeeKeys`; предел раскрытых ключей 5000 | Проверяет пределы |
| `OrgSnapshot` (existing, `vocal-ai/domain/analytics/org-snapshot.ts`) | + `employees: { userId, fullName, email, departmentId, isActive }[]` | `departmentByEmail` выводится из `employees` |
| `UnlinkedEmployees` (new, `vocal-ai/domain/analytics/unlinked-employees.ts`) | `employees: { id, name, reason: no_email / email_not_in_calls }[]`, `departmentsWithoutEmailCount` | Неизменяемый результат проверки связи |

### Read models (`auth/domain/org/org-structure-view.ts`, new)

| Name | Поля |
|---|---|
| `OrgEmployeeView` | `id`, `fullName`, `login`, `position`, `department: { id, name } или null` |
| `OrgPositionView` | `department`, `manager: { id, fullName } или null`, `isHead`, `myDepartments` (варианты), `subordinateCount` |
| `OrgEmployeesPage` | `employees`, `total`, `hasMore` |

### Services

| Service | Слой | Ответственность |
|---|---|---|
| `OrgStructureReaderPort` (new, `auth/domain/ports/org-structure-reader.port.ts`) | domain | Порт чтения узлов дерева, сотрудников и состава отделов |
| `OrgStructureReader` (new, `auth/infrastructure/org-structure-reader.ts`) | infrastructure | SQL; общий фрагмент поддерева `auth/infrastructure/department-subtree.sql.ts` используется и в `SlonikHierarchyQuery` |
| `GetOrgPositionUseCase` (new, `auth/application/get-org-position.use-case.ts`) | application | Место пользователя; начальник из `EmployeeQuery.findById` |
| `ListOrgEmployeesUseCase` (new, `auth/application/list-org-employees.use-case.ts`) | application | Подчинённые или сотрудники доступного отдела |
| `ListDepartmentMembersUseCase` (new, `auth/application/list-department-members.use-case.ts`) | application | Активные сотрудники отделов, неизвестные отделы |
| `OrgStructurePort` (new, `assistant/domain/ports/org-structure.port.ts`) | domain | Оргструктура для роутера |
| `OrgStructure` (new, `assistant/infrastructure/org-structure/org-structure.ts`) | infrastructure | Адаптер к use cases `auth` |
| `createOrgStructureTools` (new, `assistant/interface/agent/org-structure-tools.ts`) | interface | `get_my_org_structure`, `list_org_employees` |
| `AgentProfileFactory` (existing) | infrastructure | Передаёт инструменты роутеру профиля «приложение» |
| `DepartmentMembersPort` (new, `tasks/domain/ports/department-members.port.ts`) | domain | Состав отделов для поиска задач |
| `DepartmentMembers` (new, `tasks/infrastructure/department-members.ts`) | infrastructure | Адаптер к `ListDepartmentMembersUseCase` |
| `SearchPeopleTasksUseCase` (new, `tasks/application/search-people-tasks.use-case.ts`) | application | Раскрытие отделов, пересечение, «кроме меня», `partial` |
| `ResolveCallFilterUseCase` (existing) | application | `employeeIds`, `excludeMe`, несвязанные |
| `AuthOrgStructureAdapter` (existing) | infrastructure | Снимок со всеми сотрудниками |
| `ClockPort` (new, `vocal-ai/domain/ports/clock.port.ts`), `SystemClock` (new, `vocal-ai/infrastructure/system-clock.ts`) | domain / infrastructure | Текущее время |

### Method Signatures

| Service.Method | Params | Returns | Описание |
|---|---|---|---|
| `OrgStructureReaderPort.findHeadedSubtrees` | `userId` | `{ id, name, parentId, isHeaded }[]` | Узлы возглавляемых отделов и вложенных |
| `OrgStructureReaderPort.listActiveEmployees` | `{ departmentIds, excludedUserId?, query?, limit, offset }` | `{ employees: OrgEmployeeView[]; total }` | Без email |
| `OrgStructureReaderPort.findActiveMemberIds` | `departmentIds` | `{ memberIds, unknownDepartmentIds }` | Без вложенных: ровно переданные отделы |
| `GetOrgPositionUseCase.execute` | `userId` | `OrgPositionView` | |
| `ListOrgEmployeesUseCase.execute` | `userId, { scope, departmentId?, query?, limit, page }` | `OrgEmployeesPage` | Недоступный отдел = несуществующий (`DepartmentNotFoundError`); без `departmentId` берётся единственный вариант, при нескольких — явная ошибка выбора |
| `ListDepartmentMembersUseCase.execute` | `departmentIds` | `{ memberIds, unknownDepartmentIds }` | |
| `DepartmentMembersPort.resolve` | `departmentIds` | `{ memberIds, unknownDepartmentIds }` | |
| `SearchPeopleTasksUseCase.execute` | `actor, { filter, departmentIds?, assigneeIds?, excludeMe }, sort, page` | `TaskListResult & { partial: boolean }` | Неизвестный отдел — доменная ошибка |
| `ResolveCallFilterUseCase.execute` | `input, actorUserId` | `ok` + `unlinked`; прежние исходы; новый `no_linked_employees` | |
| `CallAnalyticsQueryPort.knownEmployeeKeys` | `keys` | `string[]` | Какие ключи встречаются в звонках; заменяет `anyEmployeeKnown` |
| `MoscowCalendar.describe` | — | `{ date, time, weekday, timeZone, periods }` | `periods`: `today`, `yesterday`, `currentWeek`, `lastWeek`, `currentMonth`, `lastMonth` |

### Контракт инструментов

| Инструмент | Изменение входа | Изменение ответа |
|---|---|---|
| `get_my_org_structure` (new) | — | `OrgPositionView` |
| `list_org_employees` (new) | `scope`: `subordinates` / `department`; `departmentId?`; `query?`; `limit?` до 50; `page?` с 0 | `employees`, `total`, `hasMore` или `error` |
| `search_tasks` | + `departmentIds?` до 100, `assigneeIds?` до 50, `excludeMe?` | участники по ФИО; + `partial` при отборе по людям |
| `get_current_time` (new, `vocal-ai`) | — | `MoscowCalendar.describe()` |
| `vocal_ai_aggregate`, `vocal_ai_search_calls` | `filter`: + `employeeIds?` до 50, `excludeMe?`; `departments` до 100 | + `unlinked`; статус `no_linked_employees` |

---

## Frontend — UI Model

Не меняется: страниц, компонентов и хуков нет.

---

## Diagrams

Описаны словами, как в предыдущих change (`department-head-hierarchy`, `catalog-cards-prices-documents`); доска Miro не создавалась.

### 1. Domain Entity Interaction

`auth_departments` (дерево, `head_user_id`) и `auth_user_profiles` (отдел, email) → узлы возглавляемых поддеревьев → `MyDepartmentOptions` → `OrgPositionView`. Снимок тех же сотрудников → `OrgSnapshot`; `OrgSnapshot` + ключи из звонков → `CallFilter.employeeKeys` и `UnlinkedEmployees`.

### 2. External Modules Interaction

Синхронные вызовы внутри процесса: `assistant` → `auth`; `tasks` → `auth`; `vocal-ai` → `auth`. Каждый через свой порт и адаптер, домен `auth` никто не импортирует. Обратных зависимостей и внешних систем нет.

### 3. Layer Interaction

«Задачи моего отдела»: `AgentController` → `AgentRunner` → роутер → `get_my_org_structure` → `OrgStructurePort` → `GetOrgPositionUseCase` → `OrgStructureReader` → PostgreSQL; затем `task` → специалист `tasks` → `search_tasks` → `SearchPeopleTasksUseCase` → `DepartmentMembersPort` и `ListTasksUseCase` → `TaskAccessPolicy` + `TaskRepository` → ответ с `partial` → поток ответа. Доменные ошибки превращаются инструментом в текст для модели, неизвестные пробрасываются.

---

## Confirmation Checklist

Пользователь поручил написать architecture и tasks и сразу запустить реализацию (2026-12-01); отдельного просмотра имён и диаграмм не было, поэтому эти пункты не отмечены.

- [ ] Названия entity/aggregate/VO согласованы
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои фронта: не применимо, фронт не меняется
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

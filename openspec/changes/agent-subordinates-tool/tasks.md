# Tasks: agent-subordinates-tool

Сокращения: `auth/` = `backend/src/modules/auth/`, аналогично `assistant/`, `tasks/`, `vocal-ai/`; `shared/` = `backend/src/shared/`. Тексты для модели — на русском. Правила кода — `.claude/rules/code-style.md` (без `as`, `any`, лишних комментариев). Любой e2e-тест с заглушкой `AuthModule` обязан получить новые экспорты `AuthModule`.

## 1. auth: чтение оргструктуры
> track: backend
> depends: —
> specs: assistant-org-structure → «Границы доступных сведений»; assistant-org-structure → «Смысл «мой отдел» и «мои подчинённые»»
> arch: Value Objects/MyDepartmentOptions; Read models; Services/OrgStructureReaderPort; Services/OrgStructureReader
> files: backend/src/modules/auth/domain/org/**; backend/src/modules/auth/domain/ports/org-structure-reader.port.ts; backend/src/modules/auth/infrastructure/org-structure-reader.ts; backend/src/modules/auth/infrastructure/department-subtree.sql.ts; backend/src/modules/auth/infrastructure/slonik-hierarchy.query.ts; backend/src/modules/auth/infrastructure/postgres-org-structure-reader.spec.ts
> frames: —

- [x] 1.1 TDD: `MyDepartmentOptions` считает варианты «моего отдела»: корни возглавляемых отделов (вложенный в другой возглавляемый, в том числе через промежуточный невозглавляемый, не вариант), готовые `departmentIds` с вложенными; без возглавляемых — свой отдел без вложенных; без отдела — пусто; цикл в данных не зацикливает и не теряет отделы. Тесты: `auth/domain/org/my-department-options.spec.ts`. Реализация: `my-department-options.ts`, `org-structure-view.ts`
- [x] 1.2 TDD (DB): `OrgStructureReader` — `findHeadedSubtrees`, `listActiveEmployees` (уволенные исключены, поиск по ФИО и логину по словам в любом порядке, ё=е, экранирование LIKE, стабильный порядок, `total`), `findActiveMemberIds` (ровно переданные отделы, неизвестные отделы отдельно). Email не выбирается. Обход — `MAX_HIERARCHY_DEPTH` и защита от циклов. Тесты: `postgres-org-structure-reader.spec.ts`, в том числе 58 отделов и согласованность с `HierarchyQuery.subordinatesOf` для активных. Реализация: `org-structure-reader.ts`
- [x] 1.3 Общий SQL-фрагмент поддерева вынести в `department-subtree.sql.ts` и использовать в `SlonikHierarchyQuery.subordinatesOf`; без новых тестов: поведение не меняется, существующие тесты иерархии green

## 2. tasks: фильтр по нескольким ответственным
> track: backend
> depends: —
> specs: task-agent-tools → «Поиск задач по отделам и ответственным»
> arch: Value Objects/TaskFilter
> files: backend/src/modules/tasks/domain/task-filter.ts; backend/src/modules/tasks/domain/task-filter.spec.ts; backend/src/modules/tasks/infrastructure/slonik-task.repository.ts; backend/src/modules/tasks/infrastructure/postgres-tasks.repositories.spec.ts; backend/src/modules/tasks/application/test-doubles.ts
> frames: —

- [x] 2.1 TDD: `TaskFilter.assigneeIds` — любой из; `undefined` = условия нет, пустой набор = ничего; вместе с `assigneeId` соединяется по «И». Тесты: `task-filter.spec.ts`, DB-тест в `postgres-tasks.repositories.spec.ts` (задача без ответственного, только постановщик, только наблюдатель не входят; область видимости сохраняется; 454 id). Реализация: `task-filter.ts`, `slonik-task.repository.ts`, фейковый репозиторий в `test-doubles.ts`

## 3. vocal-ai: снимок оргструктуры, фильтр и запросы
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Отбор звонков по сотрудникам системы»; vocal-ai-speech-analytics → «Исключение звонков пользователя»; vocal-ai-speech-analytics → «Отбор звонков по большим отделам»
> arch: Value Objects/CallFilter; Value Objects/OrgSnapshot; Value Objects/UnlinkedEmployees; Services/AuthOrgStructureAdapter; Method Signatures/CallAnalyticsQueryPort.knownEmployeeKeys
> files: backend/src/modules/vocal-ai/domain/analytics/**; backend/src/modules/vocal-ai/domain/ports/call-analytics-query.port.ts; backend/src/modules/vocal-ai/infrastructure/org-structure/**; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/**; backend/src/modules/vocal-ai/application/analytics/analytics-test-doubles.ts
> frames: —

- [x] 3.1 TDD: `OrgSnapshot` хранит `employees`, `departmentByEmail` выводится из них (email без учёта регистра и пробелов); поиск сотрудника по `userId`, сотрудники отделов, число активных без email; `AuthOrgStructureAdapter` кладёт всех, включая без email и уволенных. Тесты: `org-snapshot.spec.ts`, spec адаптера. Реализация: `org-snapshot.ts`, `auth-org-structure.adapter.ts`
- [x] 3.2 TDD: `CallFilter` — предел раскрытых ключей 5000 вместо 50, остальные пределы прежние; `excludedEmployeeKeys` учитывается в `isEmpty`. Тесты: `call-filter.value-object.spec.ts` (51 и 5001 ключ). Реализация: `call-filter.value-object.ts`
- [x] 3.3 TDD (DB): SQL-условие исключения (звонки без `managerId` не теряются) и `knownEmployeeKeys`; `anyEmployeeKnown` пока остаётся, удаляет группа 6. Тесты: spec запросов аналитики рядом. Реализация: `call-filter-sql.ts`, `analytics-lookup.query.ts`, порт и тестовый двойник
- [x] 3.4 `UnlinkedEmployees` — неизменяемый VO с проверкой «пусто». Тесты: `unlinked-employees.spec.ts`. Реализация: `unlinked-employees.ts`
- [x] 3.5 Замер на 500 ключах в `analytics-performance.bench.ts`, без тестов: бенчмарк; прогнать при доступной БД и указать числа в notes

## 4. shared: московский календарь
> track: backend
> depends: —
> specs: vocal-ai-agent-tools → «Текущее время у агента звонков»
> arch: Value Objects/MoscowCalendar
> files: backend/src/shared/time/**
> frames: —

- [x] 4.1 TDD: `MoscowCalendar` — дата, время, день недели и границы периодов по Москве; 22:30 UTC 30.11.2026 → 01.12.2026 01:30, вторник; прошлая неделя 23–29.11.2026; переход через год и високосный февраль; неделя с понедельника, в том числе в воскресенье. Тесты: `shared/time/moscow-calendar.spec.ts`. Реализация: `moscow-calendar.ts`

## 5. auth: сценарии оргструктуры
> track: backend
> depends: 1
> specs: assistant-org-structure → «Сведения об оргструктуре у роутера»; assistant-org-structure → «Границы доступных сведений»; assistant-org-structure → «Смысл «мой отдел» и «мои подчинённые»»
> arch: Services/GetOrgPositionUseCase; Services/ListOrgEmployeesUseCase; Services/ListDepartmentMembersUseCase
> files: backend/src/modules/auth/application/*org*; backend/src/modules/auth/application/list-department-members.use-case*; backend/src/modules/auth/application/test-doubles.ts; backend/src/modules/auth/auth.module.ts; backend/src/modules/auth/auth.module.spec.ts; backend/src/modules/auth/domain/errors.ts; backend/src/modules/auth/interface/auth-error-status*
> frames: —

- [x] 5.1 TDD: `GetOrgPositionUseCase` — отдел, начальник (тот же, что в карточке), варианты «моего отдела», `isHead`, число подчинённых. Тесты: `get-org-position.use-case.spec.ts`
- [x] 5.2 TDD: `ListOrgEmployeesUseCase` — подчинённые без самого пользователя; сотрудники доступного отдела (возглавляемый с вложенными, свой без вложенных); недоступный отдел = несуществующий; без `departmentId` единственный вариант, при нескольких — ошибка выбора; страницы и `hasMore`. Тесты: `list-org-employees.use-case.spec.ts`
- [x] 5.3 TDD: `ListDepartmentMembersUseCase`; провайдеры и экспорт трёх use case'ов из `AuthModule`; новые ошибки — в карте статусов. Тесты: spec use case'а, `auth.module.spec.ts`

## 6. vocal-ai: разрешение фильтра и несвязанные
> track: backend
> depends: 3
> specs: vocal-ai-speech-analytics → «Отбор звонков по сотрудникам системы»; vocal-ai-speech-analytics → «Исключение звонков пользователя»; vocal-ai-speech-analytics → «Несвязанные сотрудники»; vocal-ai-speech-analytics → «Отбор звонков по большим отделам»
> arch: Services/ResolveCallFilterUseCase; Method Signatures/ResolveCallFilterUseCase.execute
> files: backend/src/modules/vocal-ai/application/analytics/**
> frames: —

- [x] 6.1 TDD: `ResolveCallFilterUseCase.execute(input, actorUserId)` — `employeeIds` через снимок (тёзка, разный регистр email, уволенный, неизвестный id → `not_found`), объединение с `employees`, пересечение с отделами, 51+ сотрудников и 58 отделов, `excludeMe` (в том числе без email и когда больше никого), echo по ФИО. Тесты: `resolve-call-filter.use-case.spec.ts`
- [x] 6.2 TDD: несвязанные — причины `no_email` и `email_not_in_calls`; для отделов только число активных без email; `no_linked_employees` без запроса по звонкам; `org_structure_missing` проверяется раньше; `anyEmployeeKnown` заменён на `knownEmployeeKeys` и удалён. Тесты: там же
- [x] 6.3 TDD: `AggregateCallsUseCase` и `SearchCallsUseCase` принимают `actorUserId` и возвращают `unlinked`. Тесты: их spec

## 7. vocal-ai: инструменты агента
> track: backend
> depends: 4, 6
> specs: vocal-ai-agent-tools → «Текущее время у агента звонков»; vocal-ai-agent-tools → «Предупреждение о несвязанных сотрудниках»; vocal-ai-speech-analytics → «Отбор звонков по большим отделам»; vocal-ai-speech-analytics → «Исключение звонков пользователя»
> arch: Контракт инструментов; Services/ClockPort
> files: backend/src/modules/vocal-ai/interface/agent/**; backend/src/modules/vocal-ai/domain/ports/clock.port.ts; backend/src/modules/vocal-ai/infrastructure/system-clock.ts; backend/src/modules/vocal-ai/vocal-ai.module.ts; backend/src/modules/vocal-ai/*.spec.ts
> frames: —

- [x] 7.1 TDD: схемы — `employeeIds` до 50, `excludeMe`, `departments` до 100 (101 — понятная ошибка); `excludeMe` разрешается по `ctx.userId`. Тесты: spec схем и `vocal-ai-tools.spec.ts`
- [x] 7.2 TDD: ответы `unlinked` и `no_linked_employees`; email и имена сотрудников отдела в `unlinked` не попадают. Тесты: `vocal-ai-tools.spec.ts`
- [x] 7.3 TDD: `get_current_time` на `ClockPort` и `MoscowCalendar`, время на каждый вызов; список имён инструментов обновлён. Тесты: `vocal-ai-tools.spec.ts`. Реализация: инструмент, `clock.port.ts`, `system-clock.ts`, модуль
- [x] 7.4 TDD: промпт и описания — относительный период через `get_current_time`, даты в ответе, предупреждение о несвязанных, `employeeIds` от роутера, запрет подставлять по ФИО. Правила `vocal-ai-agent-data-privacy` не терять. Тесты: spec capability

## 8. assistant: инструменты роутера
> track: backend
> depends: 5
> specs: assistant-org-structure → «Сведения об оргструктуре у роутера»; assistant-org-structure → «Границы доступных сведений»; assistant-org-structure → «Оргструктура в поручениях специалистам»
> arch: Services/OrgStructurePort; Services/OrgStructure; Services/createOrgStructureTools; Services/AgentProfileFactory; Контракт инструментов
> files: backend/src/modules/assistant/domain/ports/org-structure.port.ts; backend/src/modules/assistant/infrastructure/org-structure/**; backend/src/modules/assistant/interface/agent/**; backend/src/modules/assistant/infrastructure/agent-profile-factory*; backend/src/modules/assistant/infrastructure/orchestrator-prompt*; backend/src/modules/assistant/assistant.module.ts; backend/src/modules/assistant/*.spec.ts
> frames: —

- [x] 8.1 TDD: `createOrgStructureTools(port, ctx)` — пользователь только из `ctx`; поля ответа без email; ошибки понятным текстом, недоступный отдел неотличим от несуществующего; сбой чтения — явный ответ, а неизвестная ошибка логируется или пробрасывается по образцу других инструментов. Тесты: `org-structure-tools.spec.ts`. Реализация: инструменты, порт, адаптер
- [x] 8.2 TDD: `AgentProfileFactory` передаёт инструменты только профилю «приложение»; Telegram их не получает; `appendAssistantMessage` работает. Тесты: `agent-profile-factory.spec.ts`. Реализация: фабрика, `assistant.module.ts`
- [x] 8.3 TDD: `buildOrchestratorPrompt` — исключение для оргструктуры, порядок «инструмент → поручение с id», уточнение при нескольких вариантах, «подчинённые» = отделы + «кроме меня», новый вызов на каждый запрос, id не показывать. Тесты: `orchestrator-prompt.spec.ts`

## 9. tasks: поиск по отделам у агента
> track: backend
> depends: 2, 5
> specs: task-agent-tools → «Поиск задач агентом»; task-agent-tools → «Поиск задач по отделам и ответственным»; task-agent-tools → «Полнота задач отдела»
> arch: Services/DepartmentMembersPort; Services/DepartmentMembers; Services/SearchPeopleTasksUseCase; Контракт инструментов
> files: backend/src/modules/tasks/domain/ports/department-members.port.ts; backend/src/modules/tasks/infrastructure/department-members.ts; backend/src/modules/tasks/application/search-people-tasks.use-case*; backend/src/modules/tasks/application/test-doubles.ts; backend/src/modules/tasks/domain/errors.ts; backend/src/modules/tasks/interface/**; backend/src/modules/tasks/tasks.module.ts; backend/src/modules/tasks/*.spec.ts
> frames: —

- [x] 9.1 TDD: `SearchPeopleTasksUseCase` — раскрытие, пересечение, «кроме меня», пустой отдел = ничего, неизвестный отдел = ошибка без поиска, `partial` по `readScope`. Тесты: `search-people-tasks.use-case.spec.ts`. Реализация: use case, порт, адаптер, модуль, карта ошибок
- [x] 9.2 TDD: `search_tasks` — `departmentIds`, `assigneeIds`, `excludeMe`, `partial`, участники по ФИО (иначе логин); прежние параметры работают; число недоступных задач не раскрывается. Тесты: `task-tools.spec.ts`
- [x] 9.3 TDD: промпт агента задач — id только из истории или поручения, оговорка при `partial`, общее число при `total` больше показанного. Тесты: spec промпта

## 10. Интеграционная проверка и документация
> track: integration
> depends: 7, 8, 9
> specs: assistant-org-structure → «Оргструктура в поручениях специалистам»; task-agent-tools → «Полнота задач отдела»
> arch: Diagrams/3
> files: backend/src/modules/assistant/org-structure-flow.e2e.spec.ts; backend/CLAUDE.md; backend/src/modules/auth/README.md; backend/src/modules/tasks/README.md; backend/src/modules/assistant/README.md
> frames: —

- [x] 10.1 TDD (DB): сквозной сценарий без модели — руководитель с вложенными отделами: инструмент роутера → `departmentIds` → `search_tasks`; области `own` и `subordinates`; смена руководителя между вызовами. Тесты: `org-structure-flow.e2e.spec.ts`
- [x] 10.2 Документация: README `auth`, `tasks`, `assistant` и разделы `backend/CLAUDE.md`, без тестов: документация

## 11. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10

- [x] 11.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 11.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

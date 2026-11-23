## 1. backend, домен: `EmployeeKey`, `Dimension`/`Measure`, `CallFilter`
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Единый фильтр звонков»; vocal-ai-speech-analytics → «Сотрудники и группы сотрудников»
> arch: Value Objects/EmployeeKey; Value Objects/Dimension / Measure; Value Objects/CallFilter
> files: backend/src/modules/vocal-ai/domain/analytics/employee-key.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/employee-key.value-object.spec.ts; backend/src/modules/vocal-ai/domain/analytics/dimensions.ts; backend/src/modules/vocal-ai/domain/analytics/dimensions.spec.ts; backend/src/modules/vocal-ai/domain/analytics/call-filter.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/call-filter.value-object.spec.ts
> frames: —

- [x] 1.1 TDD: `EmployeeKey.fromCall(managerExternalId, manager)` даёт `managerExternalId` в нижнем регистре, а для звонка без него `name:<фио в нижнем регистре, ё→е>`; пустые оба значения отклоняются; два ключа равны при равном `value`. `Dimension` и `Measure` — закрытые списки (employee, department, project, day/week/month, call_type, field1..6/fieldAi, metric, metric_group, tag; показатели: calls, avg_score_pct, problem_share, metric_avg_pct, metric_fail_share, exceptions, tag_share и т.д. по design.md → «Формулы показателей»), есть признак «показатель метрики» и «показатель тега». Тесты: `domain/analytics/employee-key.value-object.spec.ts`, `domain/analytics/dimensions.spec.ts`. Реализация: `domain/analytics/employee-key.value-object.ts`, `domain/analytics/dimensions.ts`. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `CallFilter` (все поля по architecture.md → Value Objects) — чистый разрешённый фильтр: проверяет `min ≤ max` для `scorePercent`/`score`/`durationSeconds`/метрик/групп, `from < to`, непустой `text.in`, непустой `text.query`, лимит ≤ 50 значений в каждом массиве, `tags.anyOf/allOf/noneOf` без пересечений значений между `allOf` и `noneOf`; пустой фильтр допустим (`CallFilter.empty()`), `by` по умолчанию `created`. Тесты: `domain/analytics/call-filter.value-object.spec.ts` (синтетические id, без реальных ФИО). Реализация: `domain/analytics/call-filter.value-object.ts`. Готово, когда тесты green и typecheck проходит

## 2. backend, домен: `AggregationSpec`, `SearchSpec`, `CallSectionsSpec`
> track: backend
> depends: 1
> specs: vocal-ai-speech-analytics → «Серверная агрегация с группировкой»; vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Карточка звонка по разделам»
> arch: Value Objects/AggregationSpec; Value Objects/SearchSpec; Value Objects/CallSectionsSpec
> files: backend/src/modules/vocal-ai/domain/analytics/aggregation-spec.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/aggregation-spec.value-object.spec.ts; backend/src/modules/vocal-ai/domain/analytics/search-spec.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/call-sections-spec.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/search-and-sections-spec.spec.ts
> frames: —

- [x] 2.1 TDD: `AggregationSpec` — `groupBy` ≤ 2 измерений без повторов; показатели метрики требуют `groupBy metric` или `metricId`; `groupBy tag` и показатели тега требуют `tagId`; `having`/`sort` только по запрошенным показателям (иначе понятная ошибка домена «Неподходящий показатель»); `limit` по умолчанию 50, максимум 500; `minCalls` ≥ 0. Тесты: `domain/analytics/aggregation-spec.value-object.spec.ts`. Реализация: `domain/analytics/aggregation-spec.value-object.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD: `SearchSpec` — допустимые `include` (tags, metrics, groups, summaries), `limit` по умолчанию 20 и максимум 100, `offset ≥ 0`, допустимые `sort`; `CallSectionsSpec` — `sections[]`, `transcript { mode: full | around_metric | around_query }`: `around_metric` требует `metricId`, `around_query` — `query`, окно 0..10 (по умолчанию 2). Тесты: `domain/analytics/search-and-sections-spec.spec.ts`. Реализация: `domain/analytics/search-spec.value-object.ts`, `domain/analytics/call-sections-spec.value-object.ts`. Готово, когда тесты green и typecheck проходит

## 3. backend, домен: `FilterEcho`, `OrgSnapshot` и порты аналитики
> track: backend
> depends: 1, 2
> specs: vocal-ai-speech-analytics → «Отделы через оргструктуру»; vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Только чтение локального хранилища»
> arch: Value Objects/FilterEcho; Value Objects/OrgSnapshot; Services/CallAnalyticsQueryPort; Services/OrgStructurePort
> files: backend/src/modules/vocal-ai/domain/analytics/filter-echo.ts; backend/src/modules/vocal-ai/domain/analytics/org-snapshot.ts; backend/src/modules/vocal-ai/domain/analytics/org-snapshot.spec.ts; backend/src/modules/vocal-ai/domain/ports/call-analytics-query.port.ts; backend/src/modules/vocal-ai/domain/ports/org-structure.port.ts; backend/src/modules/vocal-ai/domain/analytics/analytics-results.ts; backend/src/modules/vocal-ai/domain/errors.ts
> frames: —

- [x] 3.1 TDD: `OrgSnapshot` (`departments[]`, `departmentByEmail` с ключами в нижнем регистре): `employeeEmailsOf(departmentIds)`, `departmentOf(email)` без учёта регистра (нет сопоставления → `null`), `isEmptyFor(employeeKeys)` истинно при пустой оргструктуре; `FilterEcho` собирает читаемое описание применённого фильтра (сотрудники, отделы, метрики, теги, значения, период). Объявить контракты без логики: `CallAnalyticsQueryPort` (`aggregate`, `search`, `getSections`, `findEmployees`, `lookupReference`, `unsupportedProblemRuleProjects` — сигнатуры из architecture.md → Method Signatures), `OrgStructurePort.snapshot()`, типы результатов (`AggregateRow`, `CallSearchItem`, `CallSections`, `LookupItem`, `EmployeeCandidate`), `AnalyticsQueryTimeoutError` в `domain/errors.ts`. Тесты: `domain/analytics/org-snapshot.spec.ts` (порты и типы — без логики, проверяются typecheck). Реализация: `domain/analytics/org-snapshot.ts`, `domain/analytics/filter-echo.ts`, `domain/analytics/analytics-results.ts`, `domain/ports/call-analytics-query.port.ts`, `domain/ports/org-structure.port.ts`, `domain/errors.ts`. Готово, когда тесты green и typecheck проходит

## 4. backend, persistence: миграция `045` и тестовая БД аналитики
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Полнотекстовый поиск»; vocal-ai-speech-analytics → «Только чтение локального хранилища»
> arch: Services/SlonikCallAnalyticsRepository
> files: backend/db/migrations/045_vocal_ai_speech_analytics_indexes.sql; backend/src/database/postgres/vocal-ai-speech-analytics-migration.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-test-db.ts
> frames: —

- [x] 4.1 TDD: миграция по design.md → «Индексы» и «Полнотекстовый поиск»: генерируемые колонки `summary_tsv` (`vocal_ai_call_summaries`), `reason_tsv` (`reason || ' ' || recommendations` в `vocal_ai_call_metric_scores`), `text_tsv` (`vocal_ai_call_transcript_lines`) — `to_tsvector('russian', …) STORED` с GIN-индексами; индексы `vocal_ai_calls (manager_external_id, call_created_at)`, `(call_completed_at)`, `(scored_at)`, `vocal_ai_call_tags (tag_value_id, call_id)`, `vocal_ai_call_metric_scores (metric_id, call_id) INCLUDE (score_value, max_score, is_exception)`, `vocal_ai_call_group_scores (group_id, call_id)`; в комментарии — откат и ручной вариант с `CONCURRENTLY`. Номер `044` занят миграцией портала (`044_portal_request_form_v2.sql`); если к моменту реализации занят и `045` — взять следующий свободный номер и указать это в отчёте. Тесты: `src/database/postgres/vocal-ai-speech-analytics-migration.spec.ts` по образцу `vocal-ai-full-call-sync-migration.spec.ts` (миграция поверх данных формата 043: колонки заполнены, `to_tsquery` по словоформе находит строку, индексы существуют; пропускается без `PROGRAMS_ETL_TEST_ADMIN_URL`, иначе обязателен green). Реализация: `backend/db/migrations/045_vocal_ai_speech_analytics_indexes.sql`. Готово, когда тест green на локальной БД и typecheck проходит
- [x] 4.2 Хелпер тестовой БД для DB-тестов аналитики `infrastructure/persistence/analytics/analytics-test-db.ts`: создаёт временную базу по `PROGRAMS_ETL_TEST_ADMIN_URL`, применяет `migrate`, отдаёт slonik-пул и билдеры **синтетических** данных (проект с правилом проблемного звонка, метрики с `min_score/max_score`, теги, звонки, оценки, реплики; без реальных ФИО, телефонов, email), `describe.skipIf` без URL. Без тестов: тестовая инфраструктура, проверяется использованием в группах 7–12. Готово, когда typecheck проходит

## 5. backend, auth и оргструктура: экспорт use cases и `AuthOrgStructureAdapter`
> track: backend
> depends: 3
> specs: vocal-ai-speech-analytics → «Отделы через оргструктуру»
> arch: Services/AuthOrgStructureAdapter; Services/OrgStructurePort; Services/AuthModule
> files: backend/src/modules/auth/auth.module.ts; backend/src/modules/auth/auth.module.spec.ts; backend/src/modules/vocal-ai/infrastructure/org-structure/auth-org-structure.adapter.ts; backend/src/modules/vocal-ai/infrastructure/org-structure/auth-org-structure.adapter.spec.ts
> frames: —

- [x] 5.1 `AuthModule` экспортирует `ListEmployeesUseCase` и `ListDepartmentsUseCase` (рядом с существующими экспортами `AccessTokenService`, `FindActiveUserUseCase`, `RolesGuard`). Тесты: `auth.module.spec.ts` — если спека модуля нет, добавить проверку метаданных `exports` через `Reflect.getMetadata('exports', AuthModule)`. Реализация: `modules/auth/auth.module.ts`. Готово, когда тесты green и typecheck проходит
- [x] 5.2 TDD: `AuthOrgStructureAdapter.snapshot()` постранично читает `ListDepartmentsUseCase` и `ListEmployeesUseCase` (активные и уволенные, только с `email`), строит `OrgSnapshot` с email в нижнем регистре и кэширует снимок на 5 минут (повторный вызов в пределах TTL не обращается к use cases, после TTL — обновляет; тест на управляемых часах); сотрудник без отдела не попадает в `departmentByEmail`. Тесты: `infrastructure/org-structure/auth-org-structure.adapter.spec.ts` (use cases — test doubles, синтетические сотрудники). Реализация: `infrastructure/org-structure/auth-org-structure.adapter.ts`. Готово, когда тесты green и typecheck проходит

## 6. backend, конфиг: `VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS` и `VOCAL_AI_TOOL_RESPONSE_MAX_CHARS`
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Бюджет размера ответа»; vocal-ai-speech-analytics → «Только чтение локального хранилища»
> arch: Services/ToolResponseBudget; Services/SlonikCallAnalyticsRepository
> files: backend/src/shared/config/env.schema.ts; backend/src/shared/config/env.schema.spec.ts; backend/src/modules/telegram/telegram-flow.e2e.spec.ts
> frames: —

- [x] 6.1 TDD: в `env.schema.ts` переменные `VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS` (положительное целое, по умолчанию 5000) и `VOCAL_AI_TOOL_RESPONSE_MAX_CHARS` (положительное целое, по умолчанию 12000); нулевые и нечисловые значения отклоняются. Обе переменные добавить в ручной `ConfigModule` теста `src/modules/telegram/telegram-flow.e2e.spec.ts` рядом с `VOCAL_AI_REFERENCE_SYNC_CRON` (там нет zod-дефолтов — иначе e2e падает). Тесты: `src/shared/config/env.schema.spec.ts` (по образцу проверок `VOCAL_AI_REFERENCE_SYNC_CRON`), затем `npx vitest run src/modules/telegram/telegram-flow.e2e.spec.ts` — green. Реализация: `shared/config/env.schema.ts`, `modules/telegram/telegram-flow.e2e.spec.ts`. Готово, когда тесты green и typecheck проходит

## 7. backend, persistence: `CallFilterSqlBuilder`
> track: backend
> depends: 1, 4
> specs: vocal-ai-speech-analytics → «Единый фильтр звонков»; vocal-ai-speech-analytics → «Проблемный звонок по правилу проекта»; vocal-ai-speech-analytics → «Полнотекстовый поиск»
> arch: Services/CallFilterSqlBuilder
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/call-filter-sql.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/call-filter-sql.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/call-filter-sql.metrics-tags.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/call-filter-sql.text.spec.ts
> frames: —

- [x] 7.1 TDD: `CallFilterSqlBuilder.build(filter)` возвращает `sql.fragment` с `WHERE`-условиями только из параметров: проекты, `employeeKeys` (выражение ключа `manager_external_id` / `'name:' || lower(manager)`), период по `created | completed | scored` (границы в Europe/Moscow), типы звонков, длительность, `score`, `scorePercent` (`total_score / NULLIF(max_score, 0) * 100`), `problem` по правилу проекта (`SCORE_BELOW` + `PERCENT` + порог; для невычисляемых правил — условие не совпадает), `fields`, `hasTranscript`; пустой фильтр — без условий. Тесты: `call-filter-sql.spec.ts` — DB-тест на тестовой БД через `analytics-test-db.ts` (пропускается без `PROGRAMS_ETL_TEST_ADMIN_URL`, иначе обязателен green), каждое условие и их комбинация (И) на синтетических звонках. Реализация: `infrastructure/persistence/analytics/call-filter-sql.ts`. Готово, когда тесты green и typecheck проходит
- [x] 7.2 TDD: условия по метрикам и тегам: `metrics[]` (И между элементами; `scorePercent` как `(score_value - m.min_score) / NULLIF(m.max_score - m.min_score, 0) * 100`, `score`, `status` = `failed` (`score_value < max_score` и не исключение) / `passed` / `exception`) и `metricGroups[]` — `EXISTS`; теги `anyOf` — `EXISTS ... tag_value_id = ANY`, `allOf` — `EXISTS` на каждое значение, `noneOf` — `NOT EXISTS`. Тесты: `call-filter-sql.metrics-tags.spec.ts` (DB-тест, синтетические данные: штрафная метрика −10…0, исключение, звонок с несколькими значениями одного тега, режим «ни одного из»). Реализация: `call-filter-sql.ts`. Готово, когда тесты green и typecheck проходит
- [x] 7.3 TDD: условие `text { query, in, summaryTypeIds }` — `websearch_to_tsquery('russian', $q)` по `summary_tsv` (с фильтром по `summaryTypeIds`), `reason_tsv`, `text_tsv` (`EXISTS`, ИЛИ между выбранными источниками); поиск находит словоформу, кавычки и `-слово` работают. Тесты: `call-filter-sql.text.spec.ts` (DB-тест, синтетические тексты). Реализация: `call-filter-sql.ts`. Готово, когда тесты green и typecheck проходит

## 8. backend, persistence: `AnalyticsSqlCatalog`
> track: backend
> depends: 1, 4
> specs: vocal-ai-speech-analytics → «Серверная агрегация с группировкой»; vocal-ai-speech-analytics → «Проблемный звонок по правилу проекта»; vocal-ai-speech-analytics → «Отделы через оргструктуру»
> arch: Services/AnalyticsSqlCatalog
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sql-catalog.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sql-catalog.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sql-catalog.metrics.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sql-catalog.dimensions.spec.ts
> frames: —

- [x] 8.1 TDD: словарь `MEASURES` для показателей звонка: `calls`, средний балл в %, доля проблемных (`avg(problem::int)` по звонкам с известным признаком, `NULL` для неподдерживаемых правил). Идентификаторы агента в SQL не попадают — выбор только по enum-ключам словаря. Тесты: `analytics-sql-catalog.spec.ts` — DB-тест на синтетических звонках (44 из 100 → 44%, правило «балл ниже 70%», проект без вычисляемого правила). Реализация: `analytics-sql-catalog.ts`. Готово, когда тесты green и typecheck проходит
- [x] 8.2 TDD: показатели метрики: средний процент выполнения `(score_value - min_score) / NULLIF(max_score - min_score, 0) * 100` (в том числе штрафные метрики), доля «не выполнена», число исключений; исключения (`is_exception`) не входят в средние и считаются отдельно. Тесты: `analytics-sql-catalog.metrics.spec.ts` (DB-тест). Реализация: `analytics-sql-catalog.ts`. Готово, когда тесты green и typecheck проходит
- [x] 8.3 TDD: словарь `DIMENSIONS` (пара «выражение ключа / выражение подписи»): сотрудник (`EmployeeKey`), проект, тип звонка, поля `field1..6`/`fieldAi`, метрика, группа метрик, время `date_trunc('day'|'week'|'month', <дата периода> AT TIME ZONE 'Europe/Moscow')`, отдел через `unnest(${emails}::text[], ${departmentIds}::text[])` (нет сопоставления → `NULL` = «без отдела»). Тесты: `analytics-sql-catalog.dimensions.spec.ts` (DB-тест, граница дня по Москве, сотрудник без отдела). Реализация: `analytics-sql-catalog.ts`. Готово, когда тесты green и typecheck проходит
- [x] 8.4 TDD: измерение «тег» и показатели тега: строки по значениям выбранного `tagId` плюс строка «нет значения»; доля = звонки со значением / звонки группы; для тега множественного выбора признак «сумма долей может превышать 100%». Тесты: `analytics-sql-catalog.dimensions.spec.ts` (DB-тест, звонок с двумя значениями одного тега и звонок без значения). Реализация: `analytics-sql-catalog.ts`. Готово, когда тесты green и typecheck проходит

## 9. backend, persistence: `aggregate` и проекты с неподдержанным правилом
> track: backend
> depends: 2, 3, 7, 8
> specs: vocal-ai-speech-analytics → «Серверная агрегация с группировкой»; vocal-ai-speech-analytics → «Проблемный звонок по правилу проекта»; vocal-ai-speech-analytics → «Отделы через оргструктуру»
> arch: Services/SlonikCallAnalyticsRepository; Services/CallAnalyticsQueryPort
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-aggregate.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-aggregate.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-problem-rule.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-problem-rule.query.spec.ts
> frames: —

- [x] 9.1 TDD: `aggregateCalls(connection, filter, spec, org)` собирает запрос из `CallFilterSqlBuilder` и `AnalyticsSqlCatalog`: `groupBy` ≤ 2, `measures`, `having`, `sort`, `limit`, `minCalls`; возвращает `rows`, `totals` (итог по всем строкам до `limit`) и `totalRows`; для группировки по отделу — счётчик звонков без сопоставления. Тесты: `analytics-aggregate.query.spec.ts` — DB-тест: средний балл сотрудника по значениям тега, выполнение метрик по сотрудникам отдела (снимок `OrgSnapshot` с синтетическими email), условие `having` на показатель, `minCalls`. Реализация: `analytics-aggregate.query.ts`. Готово, когда тесты green и typecheck проходит
- [x] 9.2 TDD: `unsupportedProblemRuleProjects(connection, filter)` возвращает проекты набора звонков (`projectId`, `title`) с `problem_call_mode`/`unit`/`threshold`, не поддерживаемыми формулой (не `SCORE_BELOW` + `PERCENT` или `threshold IS NULL`). Тесты: `analytics-problem-rule.query.spec.ts` (DB-тест). Реализация: `analytics-problem-rule.query.ts`. Готово, когда тесты green и typecheck проходит

## 10. backend, persistence: `search` с `ts_headline`
> track: backend
> depends: 2, 3, 4, 7
> specs: vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Полнотекстовый поиск»
> arch: Services/SlonikCallAnalyticsRepository; Services/CallAnalyticsQueryPort
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-search.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-search.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-snippets.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-snippets.query.spec.ts
> frames: —

- [x] 10.1 TDD: `searchCalls(connection, filter, spec)` возвращает компактные звонки (id, проект, сотрудник, дата, длительность, балл %, признак проблемного; номера клиентов не возвращаются) плюс `total`; `include` добавляет теги, метрики, группы, саммари только по запросу; `sort`, `limit` (≤ 100), `offset`. Тесты: `analytics-search.query.spec.ts` — DB-тест: поиск по умолчанию компактен, пагинация, `total` не зависит от `limit`. Реализация: `analytics-search.query.ts`. Готово, когда тесты green и typecheck проходит
- [x] 10.2 TDD: при текстовом запросе фрагменты `ts_headline` строятся только для звонков текущей страницы, до 3 фрагментов на звонок, ≤ 160 символов, с указанием источника (саммари / причина метрики / транскрипция); поиск только в выбранном типе саммари (`summaryTypeIds`). Тесты: `analytics-snippets.query.spec.ts` (DB-тест, синтетические тексты, словоформа). Реализация: `analytics-snippets.query.ts`. Готово, когда тесты green и typecheck проходит

## 11. backend, persistence: `getSections` и фрагменты транскрипции
> track: backend
> depends: 2, 3, 4
> specs: vocal-ai-speech-analytics → «Карточка звонка по разделам»
> arch: Services/SlonikCallAnalyticsRepository; Services/CallAnalyticsQueryPort
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sections.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sections.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-transcript.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-transcript.query.spec.ts
> frames: —

- [x] 11.1 TDD: `getSections(connection, callId, spec)` возвращает только запрошенные разделы (метрики с названиями и баллами, группы, теги, саммари, поля, транскрипция); звонок не найден → `null`; детализация не загружена (`detail_synced_at IS NULL`) → `transcript: 'not_loaded'`. Тесты: `analytics-sections.query.spec.ts` (DB-тест: «только метрики», «детализация ещё не загружена»). Реализация: `analytics-sections.query.ts`. Готово, когда тесты green и typecheck проходит
- [x] 11.2 TDD: режимы транскрипции: `full` (до 400 реплик с усечением и признаком), `around_metric` (реплики по `citations` метрики `±window`, окна объединяются, до 60 реплик), `around_query` (реплики, найденные `websearch_to_tsquery` по `text_tsv`, `±window`). Тесты: `analytics-transcript.query.spec.ts` (DB-тест: фрагмент вокруг цитат метрики, фрагмент вокруг слова из запроса, пересекающиеся окна). Реализация: `analytics-transcript.query.ts`. Готово, когда тесты green и typecheck проходит

## 12. backend, persistence: `findEmployees` и `lookupReference`
> track: backend
> depends: 3, 4
> specs: vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Сотрудники и группы сотрудников»
> arch: Services/SlonikCallAnalyticsRepository; Services/CallAnalyticsQueryPort
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-lookup.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-lookup.query.spec.ts
> frames: —

- [x] 12.1 TDD: `findEmployees(connection, query, limit)` ищет по `vocal_ai_calls` точным совпадением без учёта регистра и ё/е, иначе по всем токенам `ILIKE`, и возвращает `EmployeeCandidate` (`key`, `fullName`, `managerId`, `projects`, `calls`, тёзки — отдельными кандидатами); `lookupReference(connection, kind, query, projectId?, limit)` ищет метрики, группы метрик, теги и значения, типы саммари, поля проектов, проекты (≤ 20). Тесты: `analytics-lookup.query.spec.ts` (DB-тест: найти значение тега, найти сотрудника по части ФИО, тёзки; синтетические имена). Реализация: `analytics-lookup.query.ts`. Готово, когда тесты green и typecheck проходит

## 13. backend, persistence: `SlonikCallAnalyticsRepository` — READ ONLY и `statement_timeout`
> track: backend
> depends: 3, 6, 9, 10, 11, 12
> specs: vocal-ai-speech-analytics → «Только чтение локального хранилища»; vocal-ai-speech-analytics → «Бюджет размера ответа»
> arch: Services/SlonikCallAnalyticsRepository; Services/CallAnalyticsQueryPort
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/slonik-call-analytics.repository.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/slonik-call-analytics.repository.spec.ts
> frames: —

- [x] 13.1 TDD: `SlonikCallAnalyticsRepository` реализует `CallAnalyticsQueryPort`, делегируя модулям групп 9–12; каждый вызов идёт в транзакции `READ ONLY` с `SET LOCAL statement_timeout = VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS`; превышение времени → `AnalyticsQueryTimeoutError` с подсказкой «запрос слишком тяжёлый, сузьте период или фильтр»; попытка записи внутри транзакции отклоняется БД. Тесты: `slonik-call-analytics.repository.spec.ts` — DB-тест (таймаут через `pg_sleep` при малом значении, запись отклонена, все методы порта возвращают данные; пропускается без `PROGRAMS_ETL_TEST_ADMIN_URL`, иначе обязателен green). Реализация: `slonik-call-analytics.repository.ts`. Готово, когда тесты green и typecheck проходит

## 14. backend, application: `ResolveCallFilterUseCase`
> track: backend
> depends: 3
> specs: vocal-ai-speech-analytics → «Сотрудники и группы сотрудников»; vocal-ai-speech-analytics → «Отделы через оргструктуру»; vocal-ai-speech-analytics → «Единый фильтр звонков»
> arch: Services/ResolveCallFilterUseCase
> files: backend/src/modules/vocal-ai/application/analytics/resolve-call-filter.use-case.ts; backend/src/modules/vocal-ai/application/analytics/resolve-call-filter.use-case.spec.ts; backend/src/modules/vocal-ai/application/analytics/analytics-test-doubles.ts
> frames: —

- [x] 14.1 TDD: ФИО и `managerId` → `EmployeeKey`: группа из трёх ФИО даёт три ключа; 0 кандидатов → `not_found`, более одного → `ambiguous` с кандидатами (`managerId` в ответе), запрос не выполняется. Тесты: `resolve-call-filter.use-case.spec.ts` (test doubles `CallAnalyticsQueryPort` и `OrgStructurePort` из `analytics-test-doubles.ts`, синтетические сотрудники). Реализация: `application/analytics/resolve-call-filter.use-case.ts`. Готово, когда тесты green и typecheck проходит
- [x] 14.2 TDD: отделы (id или название) → email через `OrgStructurePort`, затем `EmployeeKey`; неизвестный отдел → `not_found`; пустая оргструктура → `org_structure_missing`; `metricId`, `tagValueId`, `summaryTypeId` проверяются по справочникам (неизвестный → `not_found`), их названия попадают в `FilterEcho`; на выходе `{ kind: 'ok', filter: CallFilter, echo }`. Тесты: тот же файл. Реализация: тот же файл. Готово, когда тесты green и typecheck проходит

## 15. backend, application: `AggregateCallsUseCase`, `SearchCallsUseCase`, `GetCallSectionsUseCase`, `LookupReferenceUseCase`
> track: backend
> depends: 3, 14
> specs: vocal-ai-speech-analytics → «Серверная агрегация с группировкой»; vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Карточка звонка по разделам»; vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Проблемный звонок по правилу проекта»
> arch: Services/AggregateCallsUseCase; Services/SearchCallsUseCase; Services/GetCallSectionsUseCase; Services/LookupReferenceUseCase
> files: backend/src/modules/vocal-ai/application/analytics/aggregate-calls.use-case.ts; backend/src/modules/vocal-ai/application/analytics/aggregate-calls.use-case.spec.ts; backend/src/modules/vocal-ai/application/analytics/search-calls.use-case.ts; backend/src/modules/vocal-ai/application/analytics/search-calls.use-case.spec.ts; backend/src/modules/vocal-ai/application/analytics/get-call-sections.use-case.ts; backend/src/modules/vocal-ai/application/analytics/get-call-sections.use-case.spec.ts; backend/src/modules/vocal-ai/application/analytics/lookup-reference.use-case.ts; backend/src/modules/vocal-ai/application/analytics/lookup-reference.use-case.spec.ts
> frames: —

- [x] 15.1 TDD: `AggregateCallsUseCase.execute(input, spec)` разрешает фильтр (`ambiguous` / `org_structure_missing` / `not_found` возвращаются сразу, запрос к порту не выполняется), берёт `OrgSnapshot` только если отдел есть в фильтре или группировке, вызывает `aggregate`, добавляет `unsupportedProblemRuleProjects` и `echo`. Тесты: `aggregate-calls.use-case.spec.ts` (test doubles из группы 14). Реализация: `aggregate-calls.use-case.ts`. Готово, когда тесты green и typecheck проходит
- [x] 15.2 TDD: `SearchCallsUseCase.execute(input, spec)` — тот же путь разрешения фильтра, результат `calls[]`, `total`, `echo`; ранний ответ при ошибках разрешения. Тесты: `search-calls.use-case.spec.ts`. Реализация: `search-calls.use-case.ts`. Готово, когда тесты green и typecheck проходит
- [x] 15.3 TDD: `GetCallSectionsUseCase.execute(callId, spec)` — `CallNotFoundError` для неизвестного звонка, `transcript: 'not_loaded'` для звонка без детализации; `LookupReferenceUseCase.execute(kind, query, projectId?)` — для `employee` использует `findEmployees`, для `department` — `OrgStructurePort` (с числом сопоставленных сотрудников), для остальных видов — `lookupReference`; результат ≤ 20 записей. Тесты: `get-call-sections.use-case.spec.ts`, `lookup-reference.use-case.spec.ts`. Реализация: соответствующие файлы. Готово, когда тесты green и typecheck проходит

## 16. backend, interface: `ToolResponseBudget`
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Бюджет размера ответа»
> arch: Services/ToolResponseBudget
> files: backend/src/modules/vocal-ai/interface/agent/tool-response-budget.ts; backend/src/modules/vocal-ai/interface/agent/tool-response-budget.spec.ts
> frames: —

- [x] 16.1 TDD: `ToolResponseBudget.fit(payload, maxChars)` сериализует ответ компактным JSON (короткие ключи, числа округлены до 0,1); если длина больше `maxChars`, целиком отбрасывает хвостовые строки/записи, выставляет `truncated: true`, `total` и `hint` (сузить период/фильтр, увеличить `limit` не предлагать сверх максимума); длина результата никогда не превышает `maxChars`; ответ в бюджете не меняется. Тесты: `interface/agent/tool-response-budget.spec.ts` (слишком много строк агрегации, ответ в пределах бюджета). Реализация: `interface/agent/tool-response-budget.ts`. Готово, когда тесты green и typecheck проходит

## 17. backend, interface: четыре тула агента на zod
> track: backend
> depends: 3, 15, 16
> specs: vocal-ai-speech-analytics → «Единый фильтр звонков»; vocal-ai-speech-analytics → «Серверная агрегация с группировкой»; vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Карточка звонка по разделам»; vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Бюджет размера ответа»; vocal-ai-agent-tools → «Список звонков с фильтрацией из локального хранилища»; vocal-ai-agent-tools → «Агрегированная статистика по звонкам»; vocal-ai-agent-tools → «Детали звонка без транскрипции»
> arch: Services/VocalAiTools
> files: backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.spec.ts; backend/src/modules/vocal-ai/interface/agent/analytics-tool-schemas.ts; backend/src/modules/vocal-ai/interface/agent/analytics-tool-schemas.spec.ts
> frames: —

- [x] 17.1 TDD: zod-схемы `CallFilterInput` (`strict`, enum для измерений/показателей/режимов, массивы ≤ 50, ограничения длины строк) и входов `vocal_ai_lookup`, `vocal_ai_aggregate`, `vocal_ai_search_calls`, `vocal_ai_get_call`; ошибка валидации превращается в читаемый текст с подсказкой (какое поле, что допустимо), лишнее поле отклоняется; несовместимый показатель (`AggregationSpec`) даёт текст ошибки домена. Тесты: `interface/agent/analytics-tool-schemas.spec.ts`. Реализация: `interface/agent/analytics-tool-schemas.ts`. Готово, когда тесты green и typecheck проходит
- [x] 17.2 TDD: в `vocal-ai-tools.ts` тулы `vocal_ai_lookup`, `vocal_ai_aggregate`, `vocal_ai_search_calls`, `vocal_ai_get_call` вызывают use cases группы 15 и отдают ответ через `ToolResponseBudget.fit` (лимит `VOCAL_AI_TOOL_RESPONSE_MAX_CHARS`); `ambiguous`, `not_found`, `org_structure_missing`, `AnalyticsQueryTimeoutError`, `CallNotFoundError` превращаются в читаемый ответ модели без падения тула; описание тула содержит описание фильтра и пример; внешний `VocalAiGatewayPort` не вызывается. Тесты: `interface/agent/vocal-ai-tools.spec.ts` (use cases — test doubles, проверка нулевого числа вызовов gateway). Реализация: `interface/agent/vocal-ai-tools.ts`. Готово, когда тесты green и typecheck проходит
- [x] 17.3 Удалить из `vocal-ai-tools.ts` тулы `list_calls`, `get_call`, `get_call_transcript`, `get_call_stats` и их тесты (BREAKING для промпта: старые тулы не остаются рядом). Тесты: `vocal-ai-tools.spec.ts` — проверка, что список имён тулов равен ровно четырём новым. Реализация: `interface/agent/vocal-ai-tools.ts`. Готово, когда тесты green и typecheck проходит

## 18. backend, сборка: удаление старых use cases, промпт, capability и DI
> track: backend
> depends: 5, 6, 13, 17
> specs: vocal-ai-agent-tools → «Список звонков с фильтрацией из локального хранилища»; vocal-ai-agent-tools → «Агрегированная статистика по звонкам»; vocal-ai-agent-tools → «Детали звонка без транскрипции»; vocal-ai-speech-analytics → «Только чтение локального хранилища»
> arch: Services/VocalAiAgentCapability; Services/ListCallsUseCase; Services/GetCallStatsUseCase; Services/GetCallDetailUseCase; Services/GetCallTranscriptUseCase; Services/AuthModule
> files: backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.spec.ts; backend/src/modules/vocal-ai/vocal-ai.module.ts; backend/src/modules/vocal-ai/application/use-cases/list-calls.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/get-call-stats.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/get-call-detail.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/get-call-transcript.use-case.ts
> frames: —

- [x] 18.1 TDD: новый `VOCAL_AI_AGENT_SYSTEM_PROMPT` и описание capability: порядок «lookup → aggregate → search_calls → get_call», запрет перебора звонков ради статистики, «несколько сотрудников = группа, разбивка — `groupBy employee`», действия при `ambiguous` и `org_structure_missing`, напоминание про проценты и проблемные звонки; в них нет названий старых тулов. Тесты: `interface/agent/vocal-ai-agent.capability.spec.ts` (содержит имена четырёх новых тулов и ключевые правила, не содержит `list_calls`, `get_call_stats`, `get_call_transcript`). Реализация: `vocal-ai-agent.capability.ts`. Готово, когда тесты green и typecheck проходит
- [x] 18.2 Удалить поглощённые use cases `ListCallsUseCase`, `GetCallStatsUseCase`, `GetCallDetailUseCase`, `GetCallTranscriptUseCase` вместе со спеками; из `CallRepositoryPort` и `CallRepository` убрать методы чтения, которыми больше никто не пользуется (`findByFilter`, `aggregateStats`, `findById` — только если нет других потребителей, проверить поиском по модулю; иначе оставить и указать в отчёте). Без тестов: удаление мёртвого кода, проверка — `npx vitest run src/modules/vocal-ai` green и `npm run typecheck` без ссылок на удалённые файлы
- [x] 18.3 Собрать DI в `vocal-ai.module.ts`: импорт `AuthModule`, провайдеры `AuthOrgStructureAdapter` (под `OrgStructurePort`), `SlonikCallAnalyticsRepository` (под `CallAnalyticsQueryPort`), use cases группы 14–15, `ToolResponseBudget`; значения `VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS` и `VOCAL_AI_TOOL_RESPONSE_MAX_CHARS` из конфига; убрать провайдеры удалённых use cases. Без тестов: сборка DI без собственной логики. Проверка: приложение поднимается локально без ошибок DI, `npm run typecheck` и `npm run lint` проходят

## 19. Интеграционная проверка и документация
> track: integration
> depends: 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18
> specs: vocal-ai-speech-analytics → «Серверная агрегация с группировкой»; vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Карточка звонка по разделам»; vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Только чтение локального хранилища»
> arch: —
> files: backend/.env.example; backend/src/modules/vocal-ai/vocal-ai.analytics.integration.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-performance.bench.ts
> frames: —

- [x] 19.1 Описать `VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS` (5000) и `VOCAL_AI_TOOL_RESPONSE_MAX_CHARS` (12000) в `backend/.env.example` с комментариями, без тестов: документация конфига. Готово, когда typecheck проходит
- [x] 19.2 Сквозной сценарий на тестовой БД (`vocal-ai.analytics.integration.spec.ts`; оргструктура — test double, данные синтетические): `vocal_ai_lookup` (сотрудник, значение тега) → `vocal_ai_aggregate` по сотруднику и тегу (средний балл, `FilterEcho`) → `vocal_ai_search_calls` с текстовым запросом и сниппетами → `vocal_ai_get_call` с `around_metric`; плюс `ambiguous` для тёзок и ответ `org_structure_missing` для отдела. Пропускается без `PROGRAMS_ETL_TEST_ADMIN_URL`, иначе обязателен green
- [x] 19.3 Замер производительности на синтетическом объёме (≈ 200 тыс. звонков, по 16 оценок метрик на звонок, транскрипции) на тестовой БД скриптом `analytics-performance.bench.ts` (запуск вручную, не входит в `npm test`): `EXPLAIN (ANALYZE, BUFFERS)` ключевых запросов (aggregate по сотруднику и метрике за месяц, aggregate по отделу, search с текстом по саммари и по транскрипции, `around_query`), цель p95 < 2 с. В отчёт задачи записать объём данных, p95 и планы запросов; если цель не достигнута — вывод о нужных предагрегатах (**сами предагрегаты не реализовывать**). Готово, когда отчёт с цифрами приложен
- [x] 19.4 Прогнать `npx vitest run src/modules/vocal-ai` → `npx vitest run src/database/postgres` → `npm run typecheck` → `npm run lint` → полный `npm test` один раз в конце; всё green

## 20. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19

- [x] 20.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`) — 2 раунда ревью workflow
- [x] 20.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная — оставшийся major (усечение `echo` в `ToolResponseBudget`) исправлен в `a63b08c`; полная регрессия с БД: 529 файлов, 5473 теста green

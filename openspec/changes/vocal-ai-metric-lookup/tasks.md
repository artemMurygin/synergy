# Tasks: vocal-ai-metric-lookup

Сокращения: `vocal-ai/` = `backend/src/modules/vocal-ai/`. Тексты для модели — на русском. Правила кода — `.claude/rules/code-style.md` (без `as`, `any`, лишних комментариев). Внешний VocalAI API не вызывается, миграций нет. Решения — `design.md` (D1–D5).

## 1. vocal-ai: ранжирование метрик в справочнике
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Справочник для разрешения имён»
> arch: Value Objects/MetricCandidate; Services/rankMetricCandidates; Services/LookupReferenceUseCase; Services/CallAnalyticsQueryPort; Services/SlonikCallAnalyticsRepository; Method Signatures/rankMetricCandidates; Method Signatures/CallAnalyticsQueryPort.findMetricCandidates; Method Signatures/LookupReferenceUseCase.execute
> files: backend/src/modules/vocal-ai/domain/analytics/analytics-results.ts; backend/src/modules/vocal-ai/domain/analytics/metric-lookup-ranking.ts; backend/src/modules/vocal-ai/domain/analytics/metric-lookup-ranking.spec.ts; backend/src/modules/vocal-ai/domain/ports/call-analytics-query.port.ts; backend/src/modules/vocal-ai/application/analytics/lookup-reference.use-case.ts; backend/src/modules/vocal-ai/application/analytics/lookup-reference.use-case.spec.ts; backend/src/modules/vocal-ai/application/analytics/analytics-test-doubles.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-lookup.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-lookup.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/slonik-call-analytics.repository.ts
> frames: —

- [x] 1.1 TDD: `rankMetricCandidates(query, candidates, limit)` (D1): tier 0 — точное совпадение нормализованного названия или id; 1 — все токены целыми словами (разбиение по `/[^\p{L}\p{N}]+/u`); 2 — все токены подстрокой; 3+ — fallback по числу совпавших токенов (меньше совпало — ниже). При равном tier архивные (`[old]`/`(old)`) и метрики с `scores = 0` ниже, затем `scores` по убыванию, затем `title`, `metricId`. Нормализация: регистр, `ё→е`, пробелы. `extra`: `projectId`, `projectTitle`, `groupId`, `scores`, `archived: 'yes'` только у архивных. Кейсы: «ЦИ» среди 41 метрики с «ци» внутри слова — «Продажа ЦИ» с оценками первыми, `[OLD] Продажа ЦИ` после рабочих; «приветствие» — «Приветствие» выше «Приветствие и представление» при меньшем числе оценок; обрезка до `limit`. Тесты: `vocal-ai/domain/analytics/metric-lookup-ranking.spec.ts`. Реализация: `metric-lookup-ranking.ts`, тип `MetricCandidate` в `analytics-results.ts`. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD (DB): `findMetricCandidates(query, projectId, match: 'all' | 'any', limit)` в `analytics-lookup.query.ts` и репозитории: совпадение по id или токенам (`all` — все через AND, `any` — любой через OR, ILIKE с экранированием, `ё=е`), фильтр по `projectId`, `scores` = число строк `vocal_ai_call_metric_scores`, `project_title` из `vocal_ai_projects` (LEFT JOIN), окно `METRIC_CANDIDATES_LIMIT = 200` с `ORDER BY scores DESC, metric_id`. Ветку `metric` убрать из `lookupReference`, тип `kind` порта сузить. Тесты: `analytics-lookup.query.spec.ts` (число оценок, режим `any`, окно отдаёт метрики с оценками при переполнении, `projectId`). Реализация: `analytics-lookup.query.ts`, `slonik-call-analytics.repository.ts`, `call-analytics-query.port.ts`. Готово, когда тесты green и typecheck проходит
- [x] 1.3 TDD: `LookupReferenceUseCase` для `kind: metric` (D2): кандидаты `all` → если пусто и токенов больше одного, кандидаты `any` → `rankMetricCandidates` с `LOOKUP_LIMIT`; остальные виды без изменений. Кейс «озвучивание ЦИ» — ответ не пустой, «Продажа ЦИ» первой; однословный пустой запрос повторно не выполняется. Тесты: `lookup-reference.use-case.spec.ts`. Реализация: `lookup-reference.use-case.ts`, `findMetricCandidates` в `analytics-test-doubles.ts`. Готово, когда тесты green и typecheck проходит

## 2. vocal-ai: набор метрик в агрегации
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Серверная агрегация с группировкой»
> arch: Value Objects/AggregationSpec; Method Signatures/AggregationSpec.create; Method Signatures/toAggregationSpec; Services/analytics-aggregate.query.ts
> files: backend/src/modules/vocal-ai/domain/analytics/aggregation-spec.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/aggregation-spec.value-object.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-aggregate.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-aggregate.query.spec.ts; backend/src/modules/vocal-ai/interface/agent/analytics-tool-schemas.ts; backend/src/modules/vocal-ai/interface/agent/analytics-tool-schemas.spec.ts
> frames: —

- [x] 2.1 TDD: `AggregationSpec.create` принимает `metricId?` и `metricIds?` (D4): оба сразу — `ArgumentInvalidError` «передайте metricId или metricIds, не оба»; пустой `metricIds` или больше 50 — ошибка; хранит `metricIds: readonly string[]` (`metricId` → `[metricId]`, без дублей), публичного `metricId` нет; `hasMetricScope` и ошибка «Неподходящий показатель» учитывают `metricIds`. Тесты: `aggregation-spec.value-object.spec.ts`. Реализация: `aggregation-spec.value-object.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD (DB): агрегация по `spec.metricIds` — `metricCondition` через `ms.metric_id = ANY(${sql.array(ids, 'int8')})`, `loadTotals` и `dedupeGroups` проверяют `metricIds.length > 0`. Кейсы: рейтинг по сотрудникам по двум метрикам разных проектов (`metric_avg_pct`, `metric_fail_share`, `minCalls`, сортировка asc) с итогом по набору; `metricIds` из одного id совпадает с прежним `metricId`; прежние тесты агрегации green. Тесты: `analytics-aggregate.query.spec.ts`. Реализация: `analytics-aggregate.query.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.3 TDD: `AggregateInput.metricIds` (`numericId[]`, 1..50) и проброс в `toAggregationSpec`; конфликт с `metricId` возвращается модели текстом через `describeDomainError`. Тесты: `analytics-tool-schemas.spec.ts`. Реализация: `analytics-tool-schemas.ts`. Готово, когда тесты green и typecheck проходит

## 3. vocal-ai: промпт и описания инструментов
> track: backend
> depends: 1, 2
> specs: vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Серверная агрегация с группировкой»
> arch: Services/analytics-tool-schemas.ts, vocal-ai-tools.ts, vocal-ai-agent.capability.ts
> files: backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.spec.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.spec.ts
> frames: —

- [x] 3.1 TDD: `vocal_ai_lookup` для метрик возвращает порядок и `extra` из use case (`scores`, `projectTitle`, `archived`); `vocal_ai_aggregate` принимает `metricIds` и отклоняет конфликт с `metricId` понятным текстом без запроса к хранилищу. Тесты: `vocal-ai-tools.spec.ts`. Реализация: `vocal-ai-tools.ts`. Готово, когда тесты green и typecheck проходит
- [x] 3.2 Тексты для модели (D5): `LOOKUP_DESCRIPTION` — метрики отсортированы по релевантности и числу оценок, поля `extra`; `AGGREGATE_DESCRIPTION` — `metricIds` для одной метрики в нескольких проектах и пример рейтинга сотрудников (`groupBy: ["employee"]`, `measures: ["calls","metric_avg_pct","metric_fail_share"]`, `sort asc`, `minCalls`); `VOCAL_AI_AGENT_SYSTEM_PROMPT` — искать метрику по ключевому слову или аббревиатуре, а не по фразе («озвучивание», «работа с», «продажа» могут отсутствовать в названии), выбирать `scores > 0` и не архивные, одноимённые метрики разных проектов передавать вместе в `metricIds`, при сомнении показать кандидатов. Тесты: `vocal-ai-agent.capability.spec.ts` проверяет наличие ключевых правил в промпте (как для существующих правил). Готово, когда тесты green и typecheck проходит

## 4. Интеграционная проверка и документация
> track: integration
> depends: 1, 2, 3
> specs: vocal-ai-speech-analytics → «Справочник для разрешения имён»; vocal-ai-speech-analytics → «Серверная агрегация с группировкой»
> arch: —
> files: backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-performance.bench.ts; openspec/changes/vocal-ai-metric-lookup/test-cases.md
> frames: —

- [x] 4.1 Замер lookup метрик (окно 200 кандидатов с подсчётом оценок) и агрегации с `metricIds` из 4 id в `analytics-performance.bench.ts`, без тестов: бенчмарк; прогнать при доступной БД и указать числа в notes
- [x] 4.2 Сквозная проверка на локальной БД (`POSTGRES_URL` из `backend/.env`): `vocal_ai_lookup {kind: metric, query: "ЦИ"}` и `"озвучивание ЦИ"` — первыми метрики «Продажа ЦИ» с оценками (`10753`, `14067`, `16135`, `9965`); `vocal_ai_aggregate` с этими `metricIds`, `groupBy employee` — непустой рейтинг. Без тестов: ручная проверка, вывод приложить в отчёт
- [x] 4.3 `test-cases.md` для ручной проверки агента: исходный вопрос «Какие сотрудники хуже всего работают с озвучиванием ЦИ» (за период и без), вопрос по одному проекту, вопрос с несуществующей метрикой (агент показывает кандидатов). Без тестов: документация

## 5. Code review
> track: review
> depends: 1, 2, 3, 4

- [ ] 5.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 5.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

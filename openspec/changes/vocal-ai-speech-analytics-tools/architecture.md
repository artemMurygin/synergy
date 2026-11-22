# Architecture: vocal-ai-speech-analytics-tools

## Scope
Бэкенд: модуль `backend/src/modules/vocal-ai` (запросы речевой аналитики, четыре новых тула агента, промпт) и экспорт двух use cases из `backend/src/modules/auth`. Фронтенда нет.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `Call` | existing | да | без изменений | Источник данных; аналитика читает его через отдельный query-порт, не через агрегат |
| `ReferenceProject` | existing | да | `settings.problemCall` | Правило проблемного звонка для формул |

Новых сущностей с жизненным циклом нет: change — read-side (CQRS-запросы). Модель запроса выражена value objects.

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | Новых агрегатов нет; инварианты запросов держат VO ниже |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `CallFilter` (`domain/analytics/call-filter.value-object.ts`) | `projectIds`, `employeeKeys`, `period {from,to,by}`, `callTypes`, `durationSeconds`, `scorePercent`, `score`, `problem`, `metrics[]`, `metricGroups[]`, `tags {anyOf,allOf,noneOf}`, `fields`, `hasTranscript`, `text {query,in,summaryTypeIds}` | Разрешённый фильтр (id, не имена); проверяет диапазоны `min ≤ max`, `from < to`, непустой `text.in`, лимиты длины массивов |
| `EmployeeKey` (`domain/analytics/employee-key.value-object.ts`) | `value` (`email` или `name:<фио>`) | Единый ключ сотрудника; `fromCall(managerExternalId, manager)` |
| `AggregationSpec` (`domain/analytics/aggregation-spec.value-object.ts`) | `groupBy: Dimension[≤2]`, `measures: Measure[]`, `metricId?`, `tagId?`, `having[]`, `sort`, `limit`, `minCalls` | Проверяет совместимость: показатели метрики требуют `groupBy metric` или `metricId`, `groupBy tag` требует `tagId`, `having`/`sort` — только по запрошенным показателям |
| `Dimension` / `Measure` (`domain/analytics/dimensions.ts`) | enum | Закрытые списки, из которых строится SQL |
| `SearchSpec` (`domain/analytics/search-spec.value-object.ts`) | `include[]`, `sort`, `limit`, `offset` | Лимиты (≤ 100) и допустимые разделы |
| `CallSectionsSpec` (`domain/analytics/call-sections-spec.value-object.ts`) | `sections[]`, `transcript {mode, metricId?, query?, window}` | `around_metric` требует `metricId`, `around_query` — `query`, окно 0..10 |
| `FilterEcho` (`domain/analytics/filter-echo.ts`) | читаемые имена сотрудников, отделов, метрик, тегов, значений, периода | Описание применённого фильтра для ответа |
| `OrgSnapshot` (`domain/analytics/org-snapshot.ts`) | `departments[]`, `departmentByEmail: Map` | Снимок оргструктуры; `isEmptyFor(employeeKeys)` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `CallAnalyticsQueryPort` (`domain/ports/call-analytics-query.port.ts`) | domain (порт), new | `aggregate`, `search`, `getSections`, `lookup*`, `resolveEmployees` |
| `SlonikCallAnalyticsRepository` (`infrastructure/persistence/analytics/slonik-call-analytics.repository.ts`) | infrastructure, new | Сборка SQL из whitelist, `READ ONLY` + `statement_timeout`, FTS и сниппеты |
| `CallFilterSqlBuilder` (`infrastructure/persistence/analytics/call-filter-sql.ts`) | infrastructure, new | `CallFilter` → `WHERE`-фрагменты |
| `AnalyticsSqlCatalog` (`infrastructure/persistence/analytics/analytics-sql-catalog.ts`) | infrastructure, new | Словари `DIMENSIONS` и `MEASURES` → SQL-выражения |
| `OrgStructurePort` (`domain/ports/org-structure.port.ts`) | domain (порт), new | `snapshot(): Promise<OrgSnapshot>` |
| `AuthOrgStructureAdapter` (`infrastructure/org-structure/auth-org-structure.adapter.ts`) | infrastructure, new | `ListDepartmentsUseCase` + `ListEmployeesUseCase` из `auth`, кэш 5 минут |
| `ResolveCallFilterUseCase` (`application/analytics/resolve-call-filter.use-case.ts`) | application, new | Вход агента → `CallFilter` + `FilterEcho` или `ambiguous` / `org_structure_missing` / `not_found` |
| `AggregateCallsUseCase` (`application/analytics/aggregate-calls.use-case.ts`) | application, new | Разрешение фильтра, оргснимок для отделов, вызов порта, список проектов с неподдержанным правилом |
| `SearchCallsUseCase` (`application/analytics/search-calls.use-case.ts`) | application, new | Поиск с выбором полей и сниппетами |
| `GetCallSectionsUseCase` (`application/analytics/get-call-sections.use-case.ts`) | application, new | Карточка по разделам, фрагменты транскрипции |
| `LookupReferenceUseCase` (`application/analytics/lookup-reference.use-case.ts`) | application, new | Поиск по справочникам и сотрудникам |
| `ToolResponseBudget` (`interface/agent/tool-response-budget.ts`) | interface, new | Компактная сериализация, усечение по строкам, `truncated/total/hint` |
| `VocalAiTools` (`interface/agent/vocal-ai-tools.ts`) | interface, existing, переписывается | Тулы `vocal_ai_lookup`, `vocal_ai_aggregate`, `vocal_ai_search_calls`, `vocal_ai_get_call`; zod-схемы входа |
| `VocalAiAgentCapability` (`interface/agent/vocal-ai-agent.capability.ts`) | interface, existing | Новый промпт и описание |
| `ListCallsUseCase`, `GetCallStatsUseCase`, `GetCallDetailUseCase`, `GetCallTranscriptUseCase` | application, existing | Удаляются (поглощаются новыми use cases) |
| `AuthModule` (`modules/auth/auth.module.ts`) | existing | + экспорт `ListEmployeesUseCase`, `ListDepartmentsUseCase` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `ResolveCallFilterUseCase.execute` | `input: CallFilterInput` | `Promise<ResolvedFilterResult>` = `{ kind: 'ok', filter: CallFilter, echo: FilterEcho } \| { kind: 'ambiguous', name, candidates[] } \| { kind: 'not_found', what, values[] } \| { kind: 'org_structure_missing' }` | Имена → id |
| `AggregateCallsUseCase.execute` | `input: CallFilterInput, spec: AggregationSpec` | `Promise<AggregateResult \| ResolveFailure>` (`rows[]`, `totals`, `totalRows`, `unsupportedProblemRuleProjects[]`, `echo`) | Агрегация |
| `SearchCallsUseCase.execute` | `input: CallFilterInput, spec: SearchSpec` | `Promise<SearchResult \| ResolveFailure>` (`calls[]`, `total`, `echo`) | Поиск |
| `GetCallSectionsUseCase.execute` | `callId: CallId, spec: CallSectionsSpec` | `Promise<CallSections>` | `CallNotFoundError`; `transcript: 'not_loaded'` |
| `LookupReferenceUseCase.execute` | `kind: LookupKind, query: string, projectId?: string` | `Promise<LookupItem[]>` (≤ 20) | Справочник |
| `CallAnalyticsQueryPort.aggregate` | `filter: CallFilter, spec: AggregationSpec, org: OrgSnapshot \| null` | `Promise<{ rows: AggregateRow[]; totals: AggregateRow; totalRows: number }>` | SQL-агрегация |
| `CallAnalyticsQueryPort.search` | `filter: CallFilter, spec: SearchSpec` | `Promise<{ calls: CallSearchItem[]; total: number }>` | SQL-поиск + `ts_headline` для страницы |
| `CallAnalyticsQueryPort.getSections` | `callId: CallId, spec: CallSectionsSpec` | `Promise<CallSections \| null>` | Разделы карточки |
| `CallAnalyticsQueryPort.findEmployees` | `query: string, limit: number` | `Promise<EmployeeCandidate[]>` (`key`, `fullName`, `managerId`, `projects`, `calls`) | Для lookup и разрешения ФИО |
| `CallAnalyticsQueryPort.lookupReference` | `kind, query, projectId?, limit` | `Promise<LookupItem[]>` | Метрики, теги, значения, типы саммари, поля, проекты |
| `CallAnalyticsQueryPort.unsupportedProblemRuleProjects` | `filter: CallFilter` | `Promise<{ projectId; title }[]>` | Проекты набора с невычисляемым правилом |
| `OrgStructurePort.snapshot` | — | `Promise<OrgSnapshot>` | Отделы и `email → отдел` |
| `ToolResponseBudget.fit` | `payload: TruncatableResponse, maxChars: number` | `string` | Сериализация с усечением |

---

## Frontend — UI Model

Не затрагивается: изменение только бэкенда.

### Паттерны, которые нужно учесть при проектировании
- N/A — фронтенда нет.

---

## Diagrams

Доска: https://miro.com/app/board/uXjVENAqLog=/ (общая доска изменений VocalAI). Исходники — [diagrams.md](diagrams.md).

### 1. Domain Entity Interaction
Value objects запроса (`CallFilter` из `EmployeeKey` и условий, `AggregationSpec` из `Dimension`/`Measure`, `SearchSpec`, `CallSectionsSpec`), `FilterEcho`, `OrgSnapshot`; они читают данные агрегатов `Call` и справочников (`ReferenceProject`, `Metric`, `Tag`/`TagValue`, `SummaryType`) только через `CallAnalyticsQueryPort`.

Miro link: https://miro.com/app/board/uXjVENAqLog=/?moveToWidget=3458764691197582473

### 2. External Modules Interaction
`assistant` → тулы `vocal-ai` (sync) → use cases → `CallAnalyticsQueryPort` (PostgreSQL, read-only) и `OrgStructurePort` → публичные use cases модуля `auth` (сотрудники и отделы). Внешний VocalAI API не вызывается.

Miro link: https://miro.com/app/board/uXjVENAqLog=/?moveToWidget=3458764691197582474

### 3. Layer Interaction — от тула до ответа
`vocal_ai_aggregate` (zod) → `AggregateCallsUseCase` → `ResolveCallFilterUseCase` (имена → id; `ambiguous` / `org_structure_missing` — ранний ответ) → `OrgStructurePort.snapshot` (если отдел в фильтре или группировке) → `SlonikCallAnalyticsRepository.aggregate` (`READ ONLY`, `statement_timeout`; таймаут → подсказка сузить запрос) → `ToolResponseBudget.fit` → JSON модели.

Miro link: https://miro.com/app/board/uXjVENAqLog=/?moveToWidget=3458764691197582475

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — N/A, фронтенда нет
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

# Architecture: vocal-ai-metric-lookup

## Scope
Только backend, модуль `backend/src/modules/vocal-ai`: поиск метрик в справочнике агента (`vocal_ai_lookup`, `kind: metric`), набор метрик в агрегации (`vocal_ai_aggregate.metricIds`), промпт и описания инструментов агента. Клиенты, БД-схема и синхронизация с VocalAI не меняются.

---

## Backend — Domain Model

### Entities
Новых сущностей нет. Используются существующие строки справочника `vocal_ai_metrics` и `vocal_ai_call_metric_scores` (только чтение).

### Aggregates
Не затрагиваются.

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `AggregationSpec` (existing, `domain/analytics/aggregation-spec.value-object.ts`) | `metricId?` → заменяется на `metricIds: readonly string[]` (вход `create` принимает `metricId?` и `metricIds?`) | Уже VO; добавляется инвариант «не оба поля сразу», нормализация к массиву без дублей, предел 50 |
| `MetricCandidate` (new, тип в `domain/analytics/analytics-results.ts`) | `metricId`, `title`, `projectId`, `projectTitle \| null`, `groupId \| null`, `scores` | Плоская неизменяемая запись кандидата из хранилища для ранжирования |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `rankMetricCandidates` (new, `domain/analytics/metric-lookup-ranking.ts`) | domain (чистая функция) | Нормализация запроса/названий, tier совпадения (точное / целые слова / подстрока / fallback по числу слов), признак `archived`, сортировка, обрезка до лимита, сборка `LookupItem` |
| `LookupReferenceUseCase` (existing, `application/analytics/lookup-reference.use-case.ts`) | application | Для `metric`: кандидаты `all` → при пустом результате и >1 токене кандидаты `any` → `rankMetricCandidates`; остальные виды без изменений |
| `CallAnalyticsQueryPort` (existing, `domain/ports/call-analytics-query.port.ts`) | domain (порт) | + `findMetricCandidates`; `lookupReference` больше не принимает `metric` |
| `SlonikCallAnalyticsRepository` (existing, `infrastructure/persistence/analytics/slonik-call-analytics.repository.ts`) + `analytics-lookup.query.ts` | infrastructure | SQL кандидатов метрик с числом оценок и названием проекта, режимы `all`/`any`, окно 200 с `ORDER BY scores DESC` |
| `analytics-aggregate.query.ts` (existing) | infrastructure | `metricCondition`, `loadTotals`, `dedupeGroups` — по `spec.metricIds` (`= ANY(int8[])`) |
| `analytics-tool-schemas.ts`, `vocal-ai-tools.ts`, `vocal-ai-agent.capability.ts` (existing) | interface | `AggregateInput.metricIds`, описания `LOOKUP_DESCRIPTION`/`AGGREGATE_DESCRIPTION`, `VOCAL_AI_AGENT_SYSTEM_PROMPT` |
| `InMemory`-дублёр порта (existing, `application/analytics/analytics-test-doubles.ts`) | test-support | + `findMetricCandidates` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `rankMetricCandidates` | `query: string, candidates: readonly MetricCandidate[], limit: number` | `LookupItem[]` | Ранжирование по D1 design.md; `extra`: `projectId`, `projectTitle`, `groupId`, `scores`, `archived: 'yes'` (только у архивных) |
| `CallAnalyticsQueryPort.findMetricCandidates` | `query: string, projectId: string \| undefined, match: 'all' \| 'any', limit: number` | `Promise<MetricCandidate[]>` | Совпадение id или токенов (все / любой) по `title`, с `scores`; при переполнении окна — метрики с бóльшим числом оценок |
| `LookupReferenceUseCase.execute` | `kind: LookupKind, query: string, projectId?: string` | `Promise<LookupItem[]>` | Сигнатура прежняя; ветка `metric` — через кандидатов и ранжирование |
| `AggregationSpec.create` | `props: AggregationSpecProps` (+ `metricIds?: string[]`) | `AggregationSpec` | Ошибка при `metricId` и `metricIds` одновременно, при пустом или >50 `metricIds`; поле `metricIds` всегда массив |
| `toAggregationSpec` | `input: z.infer<typeof AggregateInput>` | `AggregationSpec` | Пробрасывает `metricIds` |

---

## Frontend — UI Model

Изменений нет: change затрагивает только инструменты агента на backend. Pages, features, компоненты и хуки не добавляются и не меняются.

---

## Diagrams
Изменение локально в одном модуле и не меняет связей между модулями и слоями, поэтому диаграммы в Miro не создавались. Если нужны — создам по запросу.

### 1. Domain Entity Interaction
`AggregationSpec` (VO) → `metricIds[]`; `MetricCandidate` → `rankMetricCandidates` → `LookupItem`.
Miro link: не создавалась

### 2. External Modules Interaction
Без изменений: `assistant` (оркестратор) → `VocalAiAgentCapability` (fork) → инструменты `vocal-ai` → read-only PostgreSQL. Внешний VocalAI API не вызывается.
Miro link: не создавалась

### 3. Layer Interaction — от вызова инструмента до ответа
`vocal_ai_lookup {kind: metric}` → zod `LookupInput` → `LookupReferenceUseCase` → `findMetricCandidates('all')` → (пусто и >1 токена) `findMetricCandidates('any')` → `rankMetricCandidates` → JSON.
`vocal_ai_aggregate {metricIds}` → zod `AggregateInput` → `toAggregationSpec` (`ArgumentInvalidError` → текст ошибки модели) → `AggregateCallsUseCase` → `aggregateCalls` (`ms.metric_id = ANY(...)`) → rows/totals/echo.
Miro link: не создавалась

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронта в change нет)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (Miro-диаграммы не нужны — согласовано)
- [x] Пользователь подтвердил переход к tasks.md

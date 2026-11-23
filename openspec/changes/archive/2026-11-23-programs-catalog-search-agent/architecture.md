# Architecture: programs-catalog-search-agent

## Scope

Backend:
- модуль `price-policy-rag`: перенос экзаменов и `source_id` в загрузчике, поиск, детали, реранкинг, возможность агента каталога, Nest-модуль;
- модуль `assistant`: оркестратор веб-чата подключает агента каталога вместо `sheets_qa`;
- миграция `052`;
- CLI эталонного замера.

Фронтенда нет.

---

## Backend — Domain Model

### Entities
Таблицы каталога описаны в спеке `programs-catalog-core`. Ниже — только новое и изменяемое в плане загрузки и в моделях чтения поиска.

| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `CatalogPlan` (`domain/catalog-plan.ts`) | existing | да (план загрузки) | + `programExams` | план записи каталога; добавляются испытания |
| `ProgramRow` (`domain/catalog-plan.ts`) | existing | нет | `id` (случайный), `sourceId` | `sourceId` теперь пишется в `programs.source_id` |
| `CourseRow` (`domain/catalog-plan.ts`) | existing | нет | `id` (случайный), `sourceIds` | `source_id` = `sourceIds[0]` |
| `ProgramExamRow` (`domain/catalog-plan.ts`) | new | нет | `id`, `programId`, `admissionBaseCode \| null`, `kind`, `text` | строка `program_exams` |
| `CatalogCard` (`domain/search/catalog-card.ts`) | new | нет | `kind`, `sourceId`, `title`, `subtitle`, `organisation`, `formats`, `price`, `why` | карточка выдачи поиска |
| `CatalogDetailsRecord` (`domain/details/catalog-details.ts`) | new | нет | `entity`, `id`, `sections` | запись ответа `get_details` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| План загрузки | `CatalogPlan` | строки таблиц, включая `ProgramExamRow` | уникальность «программа, база, вид» у испытаний; уникальность `source_id` |

Поиск и детали — модели чтения (query side), агрегатов не меняют.

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `CatalogFilter` (`domain/search/catalog-filter.ts`) | `kind`, фильтры сущности, фильтры варианта | проверяет совместимость фильтров с `kind`, выводит эффективный тип и пометку `skippedKind` |
| `FormatGroup` (`domain/search/format-groups.ts`) | код группы → коды форм | справочник групп, полнота проверяется тестом по seed `048` |
| `RankedCandidate` (`domain/search/rrf.ts`) | `kind`, `id`, `rrfScore`, `summary` | результат слияния рангов |
| `RelaxHints` (`domain/search/relax-hints.ts`) | `withoutFilter`, `unknownValues` | только заданные фильтры, выдаются при `total < 3` |
| `SearchOutcome` (`domain/search/search-outcome.ts`) | `results`, `total`, `facets`, `relaxHints?`, `skippedKind?`, `degraded` | ответ поиска |
| `DetailsSection` (`domain/details/details-sections.ts`) | перечни разделов по сущности | источник enum разделов для схемы инструмента |
| `CatalogId` (`domain/catalog-id.ts`) | `sourceId` | разбор идентификатора `ПРГ-…`/`КРС-…`, тип записи по префиксу |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `mapProgramExams` (`application/map-program-exams.ts`) | application | колонки `exam.*` → `ProgramExamRow[]`, правило «нет» |
| `buildSearchDocuments` (`domain/search-document.ts`) | domain, existing | + блок «Вступительные испытания» |
| `CatalogStore` (`infrastructure/persistence/catalog-store.ts`) | infrastructure, existing | + запись `program_exams` и `source_id`, `TRUNCATE` новой таблицы |
| `SearchCatalogUseCase` (`application/use-cases/search-catalog.use-case.ts`) | application | конвейер поиска D5, деградация, `why`, сборка `SearchOutcome` |
| `GetCatalogDetailsUseCase` (`application/use-cases/get-catalog-details.use-case.ts`) | application | разбор id, выборка разделов, `not_found`, порядок `ids` |
| `CatalogSearchQueryPort` → `CatalogSearchQuery` (`domain/ports/catalog-search-query.port.ts`, `infrastructure/persistence/catalog-search-query.ts`) | domain → infrastructure | SQL: кандидаты с RRF, выборка без запроса, фасеты, карточки, подсказки |
| `CatalogDetailsQueryPort` → `CatalogDetailsQuery` (`domain/ports/catalog-details-query.port.ts`, `infrastructure/persistence/catalog-details-query.ts`) | domain → infrastructure | SQL разделов деталей пакетно по `ids` |
| `RerankerPort` → `Reranker` (`domain/ports/reranker.port.ts`, `infrastructure/openrouter/reranker.ts`) | domain → infrastructure | `POST /rerank` OpenRouter, тайм-аут, zod-проверка ответа |
| `EmbeddingClientPort` → `EmbeddingClient` (existing) | domain → infrastructure | + `AbortSignal` для тайм-аута эмбеддинга запроса |
| `createCatalogTools` (`interface/agent/catalog-tools.ts`) | interface | инструменты `search_catalog`, `get_details` (zod-схемы в `catalog-tool-schemas.ts`), бюджет ответа (`catalog-tool-budget.ts`) |
| `CatalogAgentCapability` (`interface/agent/catalog-agent.capability.ts`) | interface | `AgentCapability` `catalog`, `isolated`, `createAgent`, лимиты шагов и времени |
| `PricePolicyRagModule` (`price-policy-rag.module.ts`) | module | провайдеры портов и возможности, экспорт `CATALOG_AGENT_CAPABILITY` |
| `AgentProfileFactory` (`assistant/infrastructure/agent-profile-factory.ts`) | infrastructure, existing | зависимость `sheetsQa` → `catalog` |
| `buildOrchestratorPrompt` (`assistant/infrastructure/orchestrator-prompt.ts`) | infrastructure, existing | правила про программы и курсы, передача id |
| `runSearchEval` (`scripts/catalog-search-eval/cli.ts`) | CLI | замер hit@8, MRR, задержек |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `mapProgramExams` | `record: SheetRecord, programId: string` | `ProgramExamRow[]` | испытания одной строки листа |
| `SearchCatalogUseCase.execute` | `input: SearchCatalogInput` | `Promise<SearchOutcome>` | весь конвейер поиска |
| `CatalogSearchQueryPort.findCandidates` | `filter: CatalogFilter, query: string, queryVector: readonly number[] \| null, embeddingModel: string, limit: number` | `Promise<RankedCandidate[]>` | фильтр, BM25, вектор, RRF в одном запросе |
| `CatalogSearchQueryPort.findFiltered` | `filter: CatalogFilter, sort: 'price_asc' \| 'title', limit: number` | `Promise<CandidateRef[]>` | выборка без запроса |
| `CatalogSearchQueryPort.countFacets` | `filter: CatalogFilter` | `Promise<{ total: number; facets: Facets }>` | `total` и фасеты отфильтрованного множества |
| `CatalogSearchQueryPort.loadCards` | `refs: readonly CandidateRef[], filter: CatalogFilter` | `Promise<CardData[]>` | данные карточек с подходящими вариантами |
| `CatalogSearchQueryPort.countRelaxHints` | `filter: CatalogFilter` | `Promise<RelaxHints>` | `count(*) FILTER` по предикатам |
| `RerankerPort.rerank` | `query: string, documents: readonly string[], topN: number, signal: AbortSignal` | `Promise<RerankScore[]>` | `[{ index, score }]` |
| `EmbeddingClientPort.embed` | `texts: readonly string[], signal?: AbortSignal` | `Promise<EmbedResult>` | existing + тайм-аут |
| `GetCatalogDetailsUseCase.execute` | `input: { entity, ids, fields }` | `Promise<{ records: CatalogDetailsRecord[]; notFound: string[] }>` | детали по разделам |
| `CatalogDetailsQueryPort.resolveIds` | `entity, ids: readonly CatalogId[]` | `Promise<Map<string, string>>` | `source_id` → внутренний `id` |
| `CatalogDetailsQueryPort.loadSections` | `entity, ids: readonly string[], groups: readonly SectionGroup[]` | `Promise<SectionsById>` | пакетная выборка групп разделов |
| `CatalogAgentCapability.buildAgent` | `ctx: AgentRunContext, options?: BuildAgentOptions` | `CapabilityAgent` | агент с лимитами |
| `runSearchEval` | `argv: readonly string[]` | `Promise<number>` | код выхода, отчёт JSON |

---

## Frontend — UI Model

Фронтенд не меняется. Агент работает внутри существующего чата ассистента, контракт AG-UI и маршруты не меняются.

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| — | — | — | — | — |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| — | — | — | — |

### Паттерны, которые нужно учесть при проектировании
Неприменимо: фронтенда нет.

---

## Diagrams

Доска Miro не создавалась: агент не создаёт внешние артефакты без подтверждения пользователя, как в `programs-catalog-core` и `programs-catalog-load`. Исходники Mermaid лежат в [`diagrams.md`](diagrams.md). После подтверждения их нужно перенести на доску и заменить ссылки ниже.

### 1. Domain Entity Interaction
`CatalogPlan` с `ProgramExamRow`. `CatalogFilter` → `RankedCandidate` → `CatalogCard` → `SearchOutcome` с `RelaxHints`. `CatalogDetailsRecord` с `DetailsSection`.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 1](diagrams.md#1-domain-entity-interaction)

### 2. External Modules Interaction
Чат → `assistant` (оркестратор) → `CatalogAgentCapability` → OpenRouter (чат-модель, `/embeddings`, `/rerank`) и PostgreSQL (ParadeDB, pgvector). Загрузчик: Google Sheets → PostgreSQL.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 2](diagrams.md#2-external-modules-interaction)

### 3. Layer Interaction — от Controller до Response
HTTP-контроллеров нет. Путь: инструмент агента (`interface/agent`) → use case → порты → адаптеры → БД и OpenRouter → `SearchOutcome` → бюджет ответа → модель.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 3](diagrams.md#3-layer-interaction)

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронта нет)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (Mermaid в diagrams.md, перенос на Miro после подтверждения)
- [x] Пользователь подтвердил переход к tasks.md

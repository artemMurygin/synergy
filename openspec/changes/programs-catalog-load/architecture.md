# Architecture: programs-catalog-load

## Scope

Только backend. Разовый загрузчик каталога: доменная логика, application и адаптеры в `backend/src/modules/price-policy-rag/`, точка входа CLI и адаптер Google Sheets в `backend/scripts/catalog-load/`, необязательное поле `links` в `readGrid` из `scripts/programs-unified`. Схема БД, HTTP и фронтенд не меняются (design.md D1).

Пути ниже даны относительно `backend/src/modules/price-policy-rag/` (дальше `M/`), если не указано иначе.

---

## Backend — Domain Model

### Entities

| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| CatalogPlan | new | да | organisations, qualificationProjects, programInfos, programs, programOffers, offerPrices, courseInfos, courses, courseOffers, coursePrices, searchDocuments, warnings | весь план загрузки: строки всех таблиц с UUID из приложения. Файл `M/domain/catalog-plan.ts` |
| SourceRecord | new | нет | sourceId (ПРГ-/КРС-), cells: Map<fieldId, SourceCell>, labels | строка листа, разобранная по ID строки 5. `M/domain/catalog-source.ts` |
| SearchDocumentDraft | new | нет | ownerType, ownerId, summary, contentHash | поисковый документ. `M/domain/search-document.ts` |
| LoadReport | new | нет | mode, startedAt, tableCounts (planned/written), reconciliation, unrecognized, glueConflicts, possibleDuplicates, errors, embeddings | отчёт прогона. `M/domain/load-report.ts` |

Строки таблиц внутри `CatalogPlan` — простые readonly-записи с полями таблиц из `programs-catalog-core` design.md D5, ссылки на справочники — по `code`. Типы: `OrganisationRow`, `QualificationProjectRow`, `ProgramInfoRow`, `ProgramRow`, `ProgramOfferRow`, `OfferPriceRow`, `CourseInfoRow`, `CourseRow`, `CourseOfferRow`, `CoursePriceRow` в `M/domain/catalog-plan.ts`.

### Aggregates

| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| CatalogPlan | CatalogPlan | строки таблиц, SearchDocumentDraft, CatalogWarning | уникальности схемы, FK внутри плана, суммы и часы в допустимых границах, коды справочников из seed, непустые обязательные поля (`validateCatalogPlan`, design.md D8) |

### Value Objects

| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| SourceCell | value: string; links: readonly { text, url }[] | ячейка источника с текстом и ссылками (D3). `M/domain/catalog-source.ts` |
| SourceGrid | rows: SourceCell[][] | сырой лист. Контракт порта источника |
| ParsedPrice | `{ kind: 'amount', amount, note? }` или `{ kind: 'unparsed', raw }` | результат правила N2/N2a. `M/domain/normalization/price.ts` |
| CatalogWarning | kind: 'price' / 'level' / 'course_kind' / 'format' / 'direction_code' / 'offer_flag' / 'qualification_link' / 'untitled_program' / 'org_about' / 'unknown_column' и др.; value; sourceIds | нераспознанное значение для отчёта |
| CatalogValidationError | rule, message, sourceIds | блокирующая ошибка (D8). `M/domain/errors.ts` |
| CatalogLoadMode | 'load' / 'dry-run' / 'replace' / 'embeddings-only' + skipEmbeddings | режим прогона |

### Services

| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| normalization (функции) | domain, `M/domain/normalization/*.ts` | N1–N9: `normalizeEmpty`, `parsePrice`, `normalizeDirectionCode`, `mapProgramLevel`, `mapCourseKind`, `mapCourseFormat`, `formatMaterialLinks`, `buildNotes` |
| CatalogDictionaryCodes | domain, `M/domain/catalog-dictionary-codes.ts` | `CATALOG_DICTIONARY_CODES` — копия кодов seed `048` (D8) |
| parseSheet / parseQualificationSheet | application, `M/application/parse-sheet.ts` | SourceGrid → SourceRecord[] по ID строки 5 / по заголовкам; «Демо-доступ» отбрасывается (D4) |
| OrganisationRegistry, IdGenerator | application, `M/application/organisation-registry.ts`, `M/application/id-generator.ts` | общий реестр организаций программ и курсов по имени, генератор UUID (детерминированный в тестах) |
| mapPrograms | application, `M/application/map-programs.ts` | организации, программы, `program_info`, варианты и цены, `notes` |
| mapQualificationProjects / linkQualificationProject | application, `M/application/map-qualification-projects.ts` | проекты «Квалификация» и связь с программой (D7) |
| mapCourses / glueShortCourses | application, `M/application/map-courses.ts`, `M/application/glue-short-courses.ts` | склейка реестра (D6), курсы, `course_info`, варианты и цены |
| validateCatalogPlan | application, `M/application/validate-catalog-plan.ts` | блокирующие ошибки и предупреждения (D8) |
| buildSearchDocuments | domain, `M/domain/search-document.ts` | `summary` по шаблону и `content_hash` (D10) |
| buildLoadReport | application, `M/application/build-load-report.ts` | отчёт: счётчики, сверка, нераспознанные значения |
| LoadCatalogUseCase | application, `M/application/use-cases/load-catalog.use-case.ts` | оркестрация пайплайна D2 для режимов load / dry-run / replace |
| ComputeEmbeddingsUseCase | application, `M/application/use-cases/compute-embeddings.use-case.ts` | батчи, запись, остановка на сбое (D11) |
| CatalogSourcePort | domain, `M/domain/ports/catalog-source.port.ts` | чтение трёх листов в SourceGrid |
| CatalogStorePort | domain, `M/domain/ports/catalog-store.port.ts` | пустота, запись плана в транзакции, выборка и запись эмбеддингов |
| EmbeddingClientPort | domain, `M/domain/ports/embedding-client.port.ts` | эмбеддинги батча текстов |
| CatalogStore | infrastructure, `M/infrastructure/persistence/catalog-store.ts` | Slonik-реализация CatalogStorePort (D9) |
| EmbeddingClient | infrastructure, `M/infrastructure/openrouter/embedding-client.ts` | OpenRouter `POST /embeddings`, повторы, проверка размерности (D11) |
| SheetCatalogSource | scripts, `backend/scripts/catalog-load/sheet-catalog-source.ts` | CatalogSourcePort на `GoogleSheetsGateway` (D3) |
| GoogleSheetsGateway.readGrid (existing) | scripts, `backend/scripts/programs-unified/google-sheets-gateway.ts` | + `links` из `textFormatRuns` и `chipRuns` |
| catalog-load CLI | scripts, `backend/scripts/catalog-load/cli.ts`, `args.ts` | разбор флагов, env, сборка зависимостей, отчёт в файл, код выхода (D12) |

### Method Signatures (ключевые, по каждому сервису)

| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| parsePrice | raw: string | ParsedPrice / null | null — пусто (N1) |
| normalizeDirectionCode | raw: string | { code: string / null; warning?: CatalogWarning } | N3/N3a/N3b |
| mapCourseFormat | raw: string | { codes: string[]; note?: string } / { unknown: string } | 0, 1 или 3 кода (N8) |
| formatMaterialLinks | cell: SourceCell; columnLabel: string | string / null | правило 9 (D3) |
| buildNotes | entries: { label, value }[] | string / null | «подпись: значение» через `\n` |
| parseSheet | grid: SourceGrid; sheet: SheetSpec | { records: SourceRecord[]; unknownColumns: string[] } | бросает `MissingColumnsError` |
| parseQualificationSheet | grid: SourceGrid | SourceRecord[] | без «Демо-доступ» |
| mapPrograms | records, qualificationProjects, ids: IdGenerator | ProgramsPart (строки + предупреждения) | |
| glueShortCourses | records: SourceRecord[] | { groups: SourceRecord[][]; conflicts; possibleDuplicates } | D6 |
| mapCourses | groups, organisations, ids | CoursesPart | |
| validateCatalogPlan | plan: CatalogPlan | { errors: CatalogValidationError[]; warnings: CatalogWarning[] } | D8 |
| buildSearchDocuments | plan: CatalogPlan | SearchDocumentDraft[] | D10, детерминированно |
| contentHashOf | summary: string | string | SHA-256 hex |
| buildLoadReport | input: { mode, plan, sourceCounts, validation, written?, embeddings? } | LoadReport | |
| LoadCatalogUseCase.execute | { mode: 'load' / 'dry-run' / 'replace'; skipEmbeddings: boolean } | Promise<LoadReport> | бросает `CatalogNotEmptyError`, `CatalogValidationFailedError` (отчёт внутри) |
| ComputeEmbeddingsUseCase.execute | { model: string } | Promise<EmbeddingsSummary> (reused, computed, remaining, totalTokens, error?) | |
| CatalogSourcePort.readPrograms / readCourses / readQualificationProjects | — | Promise<SourceGrid> | |
| CatalogStorePort.writePlan | plan: CatalogPlan; options: { replace: boolean; embeddingModel: string } | Promise<{ written: TableCounts; reusedEmbeddings: number }> | одна транзакция, advisory lock, `CatalogNotEmptyError` |
| CatalogStorePort.countCatalogRows | — | Promise<TableCounts> | |
| CatalogStorePort.findDocumentsWithoutEmbedding | model: string | Promise<{ ownerType, ownerId, summary, contentHash }[]> | |
| CatalogStorePort.saveEmbeddings | model: string; items: { ownerType, ownerId, contentHash, vector }[] | Promise<number> | `WHERE content_hash = $hash` |
| EmbeddingClientPort.embed | texts: readonly string[] | Promise<{ vectors: number[][]; totalTokens: number }> | |
| SheetCatalogSource (constructor) | gateways: { summary, qualification }: GridReader | — | `GridReader` = `{ readGrid(sheet) }`, совместим с `GoogleSheetsGateway` |
| runCatalogLoad (cli) | argv: string[]; deps: CliDeps | Promise<number> | код выхода |

### Tests (new)

| Файл | Что проверяет |
|---|---|
| `M/domain/normalization/*.spec.ts` | N1–N9 на значениях из снимка |
| `M/application/parse-sheet.spec.ts` | разбор по ID строки 5, перестановка колонок, нет колонки, «Демо-доступ» |
| `M/application/map-programs.spec.ts`, `map-qualification-projects.spec.ts` | программы, варианты, цены, связь с проектом |
| `M/application/glue-short-courses.spec.ts`, `map-courses.spec.ts` | склейка, слияние полей, варианты и цены курсов |
| `M/application/validate-catalog-plan.spec.ts`, `M/domain/search-document.spec.ts`, `M/application/build-load-report.spec.ts` | валидация, summary/хеш, отчёт |
| `M/application/use-cases/*.use-case.spec.ts` | режимы и ошибки use cases на doubles |
| `M/infrastructure/persistence/catalog-store.spec.ts` | ParadeDB: транзакция, отказ, `--replace`, перенос эмбеддингов, advisory lock |
| `M/infrastructure/openrouter/embedding-client.spec.ts` | запрос, ответ, повторы, размерность — мок `fetch` |
| `M/load-catalog.integration.spec.ts` | фикстуры → use case → ParadeDB, эмбеддинги через double |
| `backend/scripts/programs-unified/google-sheets-gateway.spec.ts` (existing) | + `links` |
| `backend/scripts/catalog-load/*.spec.ts` | адаптер источника, флаги, коды выхода |

---

## Frontend — UI Model

Не затрагивается: в change нет UI.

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

Доска Miro не создавалась: агент не создаёт внешние артефакты без подтверждения пользователя (как в `programs-catalog-core`). Исходники Mermaid — в [`diagrams.md`](diagrams.md). Их нужно перенести на доску и заменить ссылки ниже.

### 1. Domain Entity Interaction
CatalogPlan и его строки, SearchDocumentDraft, LoadReport.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 1](diagrams.md#1-domain-entity-interaction)

### 2. External Modules Interaction
CLI → Google Sheets API (чтение) → загрузчик → PostgreSQL (ParadeDB + pgvector) → OpenRouter `/embeddings`.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 2](diagrams.md#2-external-modules-interaction)

### 3. Layer Interaction — от Controller до Response
HTTP нет. Путь: CLI → LoadCatalogUseCase → порты → адаптеры → БД / OpenRouter → отчёт и код выхода.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 3](diagrams.md#3-layer-interaction)

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы (таблицы и поля — утверждённая схема `programs-catalog-core`; новые имена — только типы загрузчика)
- [x] Названия и сигнатуры ключевых методов сервисов согласованы (по постановке задачи: CLI `catalog:load`, флаги, пайплайн)
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронта нет)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (Mermaid в diagrams.md, перенос на Miro после подтверждения)
- [x] Пользователь подтвердил переход к tasks.md (задача пользователя требует сразу подготовить tasks.md для `apply-openspec-change`)

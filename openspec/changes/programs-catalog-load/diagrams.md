# Диаграммы programs-catalog-load

Исходники для переноса на Miro (architecture.md, раздел Diagrams).

## 1. Domain Entity Interaction

```mermaid
classDiagram
    CatalogPlan *-- OrganisationRow
    CatalogPlan *-- QualificationProjectRow
    CatalogPlan *-- ProgramInfoRow
    CatalogPlan *-- ProgramRow
    CatalogPlan *-- ProgramOfferRow
    CatalogPlan *-- OfferPriceRow
    CatalogPlan *-- CourseInfoRow
    CatalogPlan *-- CourseRow
    CatalogPlan *-- CourseOfferRow
    CatalogPlan *-- CoursePriceRow
    CatalogPlan *-- SearchDocumentDraft
    CatalogPlan *-- CatalogWarning
    ProgramRow --> OrganisationRow : organizationId
    ProgramRow --> QualificationProjectRow : qualificationProjectId
    ProgramRow --> ProgramInfoRow : programInfoId
    ProgramOfferRow --> ProgramRow
    OfferPriceRow --> ProgramOfferRow
    CourseRow --> OrganisationRow
    CourseRow --> CourseInfoRow
    CourseOfferRow --> CourseRow
    CoursePriceRow --> CourseOfferRow
    SearchDocumentDraft ..> ProgramRow : ownerId
    SearchDocumentDraft ..> CourseRow : ownerId
    SourceRecord ..> CatalogPlan : map
    LoadReport ..> CatalogPlan : counts
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    U[Пользователь: npm run catalog:load] --> CLI[scripts/catalog-load/cli.ts]
    CLI --> SRC[SheetCatalogSource]
    SRC --> GW[GoogleSheetsGateway.readGrid]
    GW -->|только чтение| GS[(Google Sheets: сводная + МБ квалификация)]
    CLI --> UC[LoadCatalogUseCase]
    UC --> ST[CatalogStore / Slonik]
    ST --> PG[(PostgreSQL ParadeDB + pgvector)]
    CLI --> EUC[ComputeEmbeddingsUseCase]
    EUC --> EC[EmbeddingClient]
    EC -->|POST /embeddings| OR[(OpenRouter через OPENROUTER_BASE_URL)]
    EUC --> ST
    CLI --> REP[отчёт JSON + консоль]
```

## 3. Layer Interaction

```mermaid
sequenceDiagram
    participant CLI as cli.ts
    participant UC as LoadCatalogUseCase
    participant S as CatalogSourcePort
    participant D as domain/application (parse, map, validate, summary)
    participant DB as CatalogStorePort
    participant E as ComputeEmbeddingsUseCase
    participant OR as EmbeddingClientPort
    CLI->>UC: execute(mode, skipEmbeddings)
    UC->>S: readPrograms / readCourses / readQualificationProjects
    UC->>D: parse → map → validate → buildSearchDocuments
    alt есть блокирующие ошибки
        UC-->>CLI: CatalogValidationFailedError(report) → код 1
    else dry-run
        UC-->>CLI: report → код 0
    else запись
        UC->>DB: writePlan(plan, replace) [одна транзакция]
        DB-->>UC: CatalogNotEmptyError → код 2 | written, reused
        UC-->>CLI: report
        CLI->>E: execute(model) (если нет --skip-embeddings)
        loop батчи по 32
            E->>DB: findDocumentsWithoutEmbedding
            E->>OR: embed(texts) [повторы]
            E->>DB: saveEmbeddings (WHERE content_hash)
        end
        E-->>CLI: summary → код 0 или 1
    end
```

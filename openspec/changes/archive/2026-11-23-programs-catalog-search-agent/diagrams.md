# Диаграммы programs-catalog-search-agent

Исходники для переноса на Miro (architecture.md, раздел Diagrams).

## 1. Domain Entity Interaction

```mermaid
classDiagram
    CatalogPlan *-- ProgramRow
    CatalogPlan *-- CourseRow
    CatalogPlan *-- ProgramExamRow
    ProgramRow "1" <-- "0..*" ProgramExamRow : programId
    class ProgramExamRow {
      admissionBaseCode?
      kind: required|choice|all|audition
      text
    }
    class SearchOutcome {
      results: CatalogCard[]
      total
      facets
      relaxHints?
      skippedKind?
      degraded[]
    }
    CatalogFilter --> FormatGroup : format_group
    CatalogFilter ..> RankedCandidate : фильтрует
    RankedCandidate ..> CatalogCard : после rerank
    SearchOutcome *-- CatalogCard
    SearchOutcome *-- RelaxHints
    CatalogDetailsRecord *-- DetailsSection
    CatalogId ..> CatalogDetailsRecord : source_id
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    Chat[Веб-чат CC/MH] -->|AG-UI| Assistant[assistant: оркестратор]
    Assistant -->|task, isolated| Agent[price-policy-rag: CatalogAgentCapability]
    Agent -->|чат-модель| OR[(OpenRouter)]
    Agent -->|search_catalog / get_details| UC[use cases]
    UC -->|/embeddings запроса| OR
    UC -->|/rerank| OR
    UC -->|SQL: BM25, vector, фильтры| PG[(PostgreSQL ParadeDB + pgvector)]
    SheetsQa[sheets-qa] -. не подключён к оркестратору .- Assistant
    CLI[catalog:load] -->|Sheets API| GS[(Google Sheets)]
    CLI -->|program_exams, source_id, summary| PG
    CLI -->|/embeddings| OR
    Eval[catalog:search-eval] --> UC
```

## 3. Layer Interaction

```mermaid
sequenceDiagram
    participant M as Модель агента
    participant T as interface/agent: search_catalog
    participant U as SearchCatalogUseCase
    participant E as EmbeddingClient
    participant Q as CatalogSearchQuery
    participant R as Reranker
    M->>T: query, kind, filters
    T->>T: zod-проверка, ошибка → текст ошибки модели
    T->>U: execute(input)
    U->>U: CatalogFilter (совместимость с kind)
    par
        U->>E: embed(query), тайм-аут
        U->>Q: countFacets(filter)
    end
    E-->>U: вектор или сбой → degraded: embedding
    U->>Q: findCandidates(filter, query, vector?)
    Q-->>U: top-30 по RRF
    U->>R: rerank(query, summaries), тайм-аут
    R-->>U: оценки или сбой → degraded: rerank
    U->>Q: loadCards(top-limit)
    opt total < 3
        U->>Q: countRelaxHints(filter)
    end
    U-->>T: SearchOutcome
    T->>T: бюджет размера ответа
    T-->>M: JSON
```

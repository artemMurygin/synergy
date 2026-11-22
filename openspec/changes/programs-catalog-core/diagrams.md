# Диаграммы programs-catalog-core

Исходники для переноса на Miro (architecture.md, раздел Diagrams).

## 1. Domain Entity Interaction

```mermaid
erDiagram
    organisation ||--o{ programs : organization_id
    organisation ||--o{ courses : "organization_id (nullable)"
    program_levels ||--o{ programs : program_level_id
    qualification_project ||--o{ programs : qualification_project_id
    program_info ||--o{ programs : program_info_id
    programs ||--o{ program_offers : "program_id, CASCADE"
    study_formats ||--o{ program_offers : study_format_id
    admission_bases ||--o{ program_offers : "admission_base_id (nullable)"
    program_offers ||--o{ offer_prices : "offer_id, CASCADE"
    course_kinds ||--o{ courses : course_kind_id
    course_info ||--o{ courses : course_info_id
    courses ||--o{ course_offers : "course_id, CASCADE"
    study_formats ||--o{ course_offers : study_format_id
    course_offers ||--o{ course_prices : "course_offer_id, CASCADE"
    programs ||--o| search_documents : "owner_type=program (без FK)"
    courses ||--o| search_documents : "owner_type=course (без FK)"
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    GS[Google Sheets: сводная таблица, МБ квалификация] -->|следующий change: загрузчик| L[price-policy-rag loader]
    L -->|upsert ядра, summary, content_hash| PG[(PostgreSQL 17 + pg_search + pgvector)]
    L -->|эмбеддинги при смене content_hash| OR[OpenRouter embeddings]
    OR --> L
    A[агент подбора, будущий гибридный поиск] -->|BM25 + HNSW| PG
```

## 3. Layer Interaction

```mermaid
sequenceDiagram
    participant App as NestJS старт (PostgresModule)
    participant M as migrator.migrate()
    participant DB as PostgreSQL (ParadeDB)
    App->>M: migrate(POSTGRES_URL)
    M->>DB: pg_advisory_lock, schema_migrations
    loop 044..048
        M->>DB: BEGIN; SQL файла; INSERT schema_migrations; COMMIT
        DB-->>M: ошибка (нет pg_search) → ROLLBACK, старт падает
    end
    M-->>App: готово
```

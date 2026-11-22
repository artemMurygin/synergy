# Architecture: programs-catalog-core

## Scope

Только слой хранения backend: миграции PostgreSQL `044`–`048` для ядра каталога и поисковых документов, расширения `vector` и `pg_search`, образ dev-БД. Кода приложения (domain, application, infrastructure, interface) в этом change нет: таблицы пишет и читает загрузчик следующего change в модуле `backend/src/modules/price-policy-rag/` (design.md D2).

---

## Backend — Domain Model

В этом change доменных сущностей, агрегатов, value objects и сервисов нет: у таблиц пока нет потребителя в коде. Их появление — задача change загрузчика, форму задаст сценарий загрузки. Ниже — модель хранения: tasks.md ссылается на неё как `Tables/<имя>`.

### Tables (persistence, все new)

| Name | Status | Миграция (файл) | Ключевые поля | Назначение |
|---|---|---|---|---|
| program_levels | new | `backend/db/migrations/045_catalog_dictionaries.sql` | id, code, name | уровни программ (seed 6) |
| study_formats | new | `045_catalog_dictionaries.sql` | id, code, name | формы обучения программ и курсов (seed 12 + 12) |
| admission_bases | new | `045_catalog_dictionaries.sql` | id, code, name | базы поступления (seed 4) |
| course_kinds | new | `045_catalog_dictionaries.sql` | id, code, name | виды курсов (seed 10) |
| organisation | new | `backend/db/migrations/046_catalog_programs.sql` | id, name, notes | вузы и держатели курсов |
| qualification_project | new | `046_catalog_programs.sql` | id, faculty, name, price, … , notes | курсы проекта «Квалификация» |
| program_info | new | `046_catalog_programs.sql` | id + 15 разделов | описание программы |
| programs | new | `046_catalog_programs.sql` | id, organization_id, program_level_id, …, program_info_id, notes | программа |
| program_offers | new | `046_catalog_programs.sql` | id, program_id, study_format_id, admission_base_id, duration, notes | вариант обучения |
| offer_prices | new | `046_catalog_programs.sql` | id, offer_id, period, kind, amount | цена варианта |
| course_info | new | `backend/db/migrations/047_catalog_courses.sql` | id + 11 разделов | описание курса |
| courses | new | `047_catalog_courses.sql` | id, organization_id, course_kind_id, name, …, course_info_id, notes | курс |
| course_offers | new | `047_catalog_courses.sql` | id, course_id, tariff, study_format_id, duration, hours, notes | тариф/вариант курса |
| course_prices | new | `047_catalog_courses.sql` | id, course_offer_id, kind, amount | цена варианта курса |
| search_documents | new | `backend/db/migrations/048_catalog_search_documents.sql` | (owner_type, owner_id) PK, summary, content_hash, search_tsv, embedding vector(1536), embedding_model, updated_at | поисковый документ, индексы ParadeDB и HNSW |
| extensions vector, pg_search | new | `backend/db/migrations/044_catalog_extensions.sql` | — | расширения поиска |

Полные определения колонок — design.md D5, D7.

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | нет в этом change |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | инварианты обеспечивает схема: FK, CHECK, UNIQUE (design.md D5) |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| — | — | нет в этом change |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| migrator (existing) | infrastructure (`backend/src/database/postgres/migrator.ts`) | применяет новые SQL-миграции, не меняется |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| migrate (existing) | connectionString, dir? | Promise<void> | без изменений |

### Tests (new)

| Файл | Что проверяет |
|---|---|
| `backend/src/database/postgres/catalog-extensions-migration.spec.ts` | расширения, идемпотентность мигратора |
| `backend/src/database/postgres/catalog-dictionaries-migration.spec.ts` | справочники, seed, уникальность кода |
| `backend/src/database/postgres/catalog-programs-migration.spec.ts` | программы, варианты, цены, ограничения и каскады |
| `backend/src/database/postgres/catalog-courses-migration.spec.ts` | курсы, тарифы, цены, ограничения и каскады |
| `backend/src/database/postgres/catalog-search-documents-migration.spec.ts` | search_documents, BM25 по словоформе, HNSW, размерность |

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

Доска Miro для change не создавалась: агент работал без подтверждения пользователя на создание внешних артефактов. Исходники лежат в [`diagrams.md`](diagrams.md) (Mermaid). Перенести на доску после подтверждения и заменить ссылки ниже.

### 1. Domain Entity Interaction
ER-диаграмма таблиц ядра.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 1](diagrams.md#1-domain-entity-interaction)

### 2. External Modules Interaction
Google Sheets → загрузчик (следующий change) → PostgreSQL (ParadeDB + pgvector); OpenRouter для эмбеддингов.
Miro link: `ожидает переноса` — исходник: [diagrams.md → 2](diagrams.md#2-external-modules-interaction)

### 3. Layer Interaction — от Controller до Response
В этом change HTTP-слоя нет: путь «старт приложения → migrator → SQL-миграции → PostgreSQL».
Miro link: `ожидает переноса` — исходник: [diagrams.md → 3](diagrams.md#3-layer-interaction)

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы (в change только таблицы, названия — из файла решений пользователя)
- [x] Названия и сигнатуры ключевых методов сервисов согласованы (новых методов нет)
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронта нет)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

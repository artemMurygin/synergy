## Why

Каталог программ и курсов сейчас живёт только в сводной Google-таблице (`1uHnEo8FusfoCwIveHuWWb1SmYrv00---xwj_2vkhE9Q`, листы «Программы (новая шапка)» и «Курсы и ДПО (новая шапка)»). Агенту подбора нужен поиск по нему в PostgreSQL: точные фильтры по полям и гибридный поиск (BM25 и векторы). Пользователь утвердил сущности ядра в `openspec/explore/catalog-core-decisions.md`. Этот change создаёт под них схему БД и расширения, чтобы следующий change мог сразу писать загрузчик.

## What Changes

- Миграции PostgreSQL (`backend/db/migrations/047`–`051`) для таблиц ядра. Состав таблиц и полей взят из файла решений без добавлений:
  - `organisation`;
  - `programs`, `program_info`, `qualification_project`, `program_offers` → `offer_prices`;
  - `courses`, `course_info`, `course_offers` → `course_prices`;
  - справочники `program_levels`, `study_formats` (общий для программ и курсов), `admission_bases`, `course_kinds` с seed-значениями;
  - `search_documents`: одна строка на программу или курс.
- Первая миграция ставит расширения `vector` (pgvector) и `pg_search` (ParadeDB). Для `search_documents` создаются индекс ParadeDB (BM25) по `summary`, HNSW-индекс pgvector по `embedding` и уникальность `(owner_type, owner_id)`.
- В dev-окружении (`backend/docker-compose.yml`) образ `pgvector/pgvector:pg17` меняется на образ ParadeDB на PostgreSQL 17. Он содержит `pg_search` и pgvector. Данные переезжают на новый volume.
- Артефакт `field-mapping.md`: «колонка листа (ID в строке 5) → таблица.поле», что уходит в `notes`, что не переносится и почему, правила нормализации для загрузчика.
- В design.md зафиксирован контракт для загрузчика: шаблон `summary` и правило пересчёта эмбеддингов по `content_hash`.
- Требования к локальной тестовой БД (порт 5432) и проду: расширения ставит инфраструктура до применения миграции 047.

### Non-goals (следующие change)

- Загрузчик из Google Sheets и сборка `summary`. Это следующий, быстрый change: он реализует контракт из design.md (D9, D10) и правила `field-mapping.md`.
- Гибридный поиск (запросы BM25 + вектор, слияние рангов) и его API для агента.
- Синхронизация раз в час.
- Экзамены (`exam.*`), особые цены (`price.*`), альтернативы (`program.addon.alternative`, курсы-альтернативы колледжа), лист «Справочники (новая шапка)».
- Доменные сущности, репозитории и модуль NestJS для каталога. В этом change нет кода приложения: таблицы читает и пишет только будущий загрузчик (design.md D2).

## Capabilities

### New Capabilities

- `programs-catalog-core`: хранение ядра каталога: организации, программы с описанием и проектом «Квалификация», варианты обучения программ с ценами, курсы с описанием, тарифами и ценами, справочники уровней, форм обучения, баз поступления и видов курсов, заметки `notes`.
- `programs-search-documents`: поисковый документ на каждую программу и курс (`summary`, `content_hash`, эмбеддинг, модель), индексы BM25 и HNSW, обязательные расширения `vector` и `pg_search`.

### Modified Capabilities

Нет. Существующие спеки `programs-catalog`, `programs-content-index`, `programs-reference-data`, `programs-source-tracking` описывают старую схему. Её код и миграции 004–011 удалены коммитом `56b3f8f`. Этот change их не меняет, вопрос об их выводе — в design.md, Open Questions.

## Impact

- `backend/db/migrations/047_catalog_extensions.sql` … `051_catalog_search_documents.sql` — новые миграции. Они применяются при старте приложения во всех окружениях.
- `backend/src/database/postgres/catalog-*-migration.spec.ts` — тесты миграций на реальной БД.
- `backend/docker-compose.yml` — сервис `postgres`: образ ParadeDB, новый volume.
- `backend/CLAUDE.md` — требование к БД (ParadeDB, расширения) и описание таблиц каталога.
- **BREAKING (инфраструктура).** После миграции 047 приложение и все DB-тесты (`PROGRAMS_ETL_TEST_ADMIN_URL`) запускаются только на PostgreSQL, где доступны `vector` и `pg_search`. Без них миграция падает и приложение не стартует. Локальную БД на 5432 и прод нужно подготовить заранее (design.md D6, Migration Plan).
- Зависимости npm не меняются.

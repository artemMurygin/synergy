## 1. backend, окружение: dev-БД на ParadeDB и проверка тестовой БД
> track: backend
> depends: —
> specs: programs-search-documents → «Расширения поиска»
> arch: Tables/extensions vector, pg_search
> files: backend/docker-compose.yml
> frames: —

- [x] 1.1 В `backend/docker-compose.yml` у сервиса `postgres` заменить образ `pgvector/pgvector:pg17` на `paradedb/paradedb:<последняя 0.26.x>-pg17`. Тег закрепить, `latest` не использовать. Существование тега проверить через `docker manifest inspect`. Volume заменить на `pgdata_paradedb:<PGDATA образа>`, путь взять из `docker image inspect` (для pg17 ожидается `/var/lib/postgresql/data`). В секции `volumes` заменить `pgdata` на `pgdata_paradedb`. `POSTGRES_*`, порт и healthcheck не менять (design.md D11). Без тестов: конфигурация. Готово, когда выполнено всё ниже:
  - `docker compose config` проходит;
  - `docker compose up -d postgres` поднимает контейнер на новом volume;
  - `psql` на `localhost:5433` (`audit`/`audit`) возвращает обе строки на `SELECT name FROM pg_available_extensions WHERE name IN ('vector','pg_search')`;
  - `SHOW shared_preload_libraries` содержит `pg_search`.
- [x] 1.2 Проверить локальную тестовую БД на 5432 (`PROGRAMS_ETL_TEST_ADMIN_URL` из context-pack) запросом `SELECT name, default_version FROM pg_available_extensions WHERE name IN ('vector','pg_search')` и `SHOW shared_preload_libraries`. Расширения не устанавливать и сервер не перенастраивать: это делает инфраструктура (design.md D6). Если `pg_search` недоступен, вернуть `partial` с вопросом «на 5432 нет pg_search — нужна установка ParadeDB той же мажорной версии и `shared_preload_libraries = 'pg_search'`». Группы 2–6 тогда прогоняют DB-тесты на dev-БД из 1.1 (`postgresql://audit:audit@localhost:5433/postgres`). Без тестов: проверка окружения. Готово, когда результат проверки (версии расширений или их отсутствие) записан в notes

## 2. backend, persistence: миграция `047_catalog_extensions`
> track: backend
> depends: 1
> specs: programs-search-documents → «Расширения поиска»
> arch: Tables/extensions vector, pg_search
> files: backend/db/migrations/047_catalog_extensions.sql; backend/src/database/postgres/catalog-extensions-migration.spec.ts
> frames: —

- [x] 2.1 TDD.
  - Тест: после `migrate()` на чистой базе в `pg_extension` есть `vector` и `pg_search`. Повторный `migrate()` проходит без ошибок, число строк `schema_migrations` не меняется.
  - Тесты: `backend/src/database/postgres/catalog-extensions-migration.spec.ts`. Шаблон: своя БД через `PROGRAMS_ETL_TEST_ADMIN_URL`, `describe.skipIf`, как в `vocal-ai-calls-migration.spec.ts`.
  - Реализация: `backend/db/migrations/047_catalog_extensions.sql`. Шапка-комментарий с назначением и откатом. `CREATE EXTENSION IF NOT EXISTS vector;`, затем `CREATE EXTENSION IF NOT EXISTS pg_search;` — порядок важен: `pg_search` зависит от pgvector (design.md D1, D6).
  - Готово, когда тесты green и typecheck проходит

## 3. backend, persistence: миграция `048_catalog_dictionaries` (справочники и seed)
> track: backend
> depends: 2
> specs: programs-catalog-core → «Справочники каталога с начальными значениями»
> arch: Tables/program_levels; Tables/study_formats; Tables/admission_bases; Tables/course_kinds
> files: backend/db/migrations/048_catalog_dictionaries.sql; backend/src/database/postgres/catalog-dictionaries-migration.spec.ts
> frames: —

- [x] 3.1 TDD: таблицы `program_levels`, `study_formats`, `admission_bases`, `course_kinds`.
  - Колонки: `id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`, `code TEXT NOT NULL UNIQUE`, `name TEXT NOT NULL` (design.md D3).
  - Тест: вставка повторного `code` (`pko` в `study_formats`) отклоняется с кодом ошибки `23505`.
  - Тесты: `backend/src/database/postgres/catalog-dictionaries-migration.spec.ts`. Реализация: `backend/db/migrations/048_catalog_dictionaries.sql`.
  - Готово, когда тесты green и typecheck проходит
- [x] 3.2 TDD: seed в той же миграции, `INSERT` по `code`, значения строго из design.md D4. Тест проверяет точные наборы `code`:
  - `program_levels` — 6 записей: АСП, БАК, МАГ, СПО, СПЦ, ОРД;
  - `admission_bases` — 4: `grade9`, `grade11`, `spo`, `vo`;
  - `study_formats` — 24: 12 кодов программ (`pko` … `pzo`) и 12 кодов курсов `course_*`;
  - `course_kinds` — 10: ПП, ПК, ДПО, MBA, ПО, ДО, лагерь, курс, пакет, мастер-класс;
  - выборочно `name`: `pko` = «ПКО — программа классического обучения», `grade9` = «9 кл.».
  - Тесты: тот же spec. Реализация: тот же SQL.
  - Готово, когда тесты green и typecheck проходит

## 4. backend, persistence: миграция `049_catalog_programs`
> track: backend
> depends: 3
> specs: programs-catalog-core → «Организации»; programs-catalog-core → «Программы»; programs-catalog-core → «Описание программы»; programs-catalog-core → «Проект «Квалификация»»; programs-catalog-core → «Варианты обучения программы и цены»; programs-catalog-core → «Заметки сущностей»
> arch: Tables/organisation; Tables/qualification_project; Tables/program_info; Tables/programs; Tables/program_offers; Tables/offer_prices
> files: backend/db/migrations/049_catalog_programs.sql; backend/src/database/postgres/catalog-programs-migration.spec.ts
> frames: —

- [x] 4.1 TDD: `organisation` (3 поля), `qualification_project` (11 полей), `program_info` (16 полей) — колонки и ограничения строго по design.md D5. Тесты:
  - повтор `organisation.name` даёт `23505`; пустое имя отклоняется;
  - повтор `(faculty, name)` проекта даёт `23505`, в том числе при `faculty IS NULL` (`NULLS NOT DISTINCT`);
  - `price = -1` отклоняется (`23514`);
  - `program_info` сохраняется с двумя разделами.
  - Тесты: `backend/src/database/postgres/catalog-programs-migration.spec.ts`. Реализация: `backend/db/migrations/049_catalog_programs.sql` (шапка с назначением и откатом).
  - Готово, когда тесты green и typecheck проходит
- [x] 4.2 TDD: `programs` (15 полей, design.md D5). Тесты:
  - программа только с `direction` и `profile` сохраняется, `has_government_support = false`;
  - несуществующий `program_level_id` даёт `23503`;
  - удаление `program_info` обнуляет `programs.program_info_id`, то же для `qualification_project`;
  - удаление `organisation` с программой отклоняется (`23503`);
  - индексы под FK `organization_id`, `program_level_id`, `qualification_project_id` существуют (`pg_indexes`).
  - Тесты: тот же spec. Реализация: тот же SQL.
  - Готово, когда тесты green и typecheck проходит
- [x] 4.3 TDD: `program_offers` (6 полей) и `offer_prices` (5 полей), design.md D5. Тесты:
  - повтор «программа, `pko`, `grade11`» даёт `23505`;
  - повтор «программа, `tf`, база NULL» даёт `23505`;
  - `study_format_id IS NULL` отклоняется;
  - `period = 'third_year'` и `kind = 'vip'` отклоняются (`23514`);
  - повтор «вариант, `first_year`, `standard`» даёт `23505`;
  - удаление программы удаляет её варианты и цены;
  - удаление формы обучения, на которую ссылается вариант, отклоняется (`23503`).
  - Тесты: тот же spec. Реализация: тот же SQL.
  - Готово, когда тесты green и typecheck проходит

## 5. backend, persistence: миграция `050_catalog_courses`
> track: backend
> depends: 4
> specs: programs-catalog-core → «Курсы и описание курса»; programs-catalog-core → «Тарифы курса и цены»; programs-catalog-core → «Заметки сущностей»; programs-catalog-core → «Организации»
> arch: Tables/course_info; Tables/courses; Tables/course_offers; Tables/course_prices
> files: backend/db/migrations/050_catalog_courses.sql; backend/src/database/postgres/catalog-courses-migration.spec.ts
> frames: —

- [x] 5.1 TDD: `course_info` (12 полей) и `courses` (10 полей), design.md D5. Тесты:
  - курс только с `name` сохраняется (`organization_id`, `course_kind_id` NULL);
  - пустое `name` отклоняется;
  - удаление `course_info` обнуляет `courses.course_info_id`;
  - удаление `organisation` с курсом отклоняется;
  - индекс `courses (organization_id)` существует.
  - Тесты: `backend/src/database/postgres/catalog-courses-migration.spec.ts`. Реализация: `backend/db/migrations/050_catalog_courses.sql` (шапка с назначением и откатом).
  - Готово, когда тесты green и typecheck проходит
- [x] 5.2 TDD: `course_offers` (7 полей) и `course_prices` (4 поля), design.md D5. Тесты:
  - `tariff = 'vip'` отклоняется;
  - `hours = 0` отклоняется;
  - повтор «курс, `default`, форма NULL» даёт `23505`;
  - повтор «вариант, `full`» даёт `23505`;
  - `kind = 'student'` отклоняется;
  - `amount = -1` отклоняется;
  - удаление курса удаляет варианты и цены;
  - вариант курса ссылается на форму `course_online` из общего `study_formats`.
  - Тесты: тот же spec. Реализация: тот же SQL.
  - Готово, когда тесты green и typecheck проходит

## 6. backend, persistence: миграция `051_catalog_search_documents`
> track: backend
> depends: 5
> specs: programs-search-documents → «Поисковый документ программы или курса»; programs-search-documents → «Полнотекстовый индекс BM25»; programs-search-documents → «Векторный индекс»
> arch: Tables/search_documents
> files: backend/db/migrations/051_catalog_search_documents.sql; backend/src/database/postgres/catalog-search-documents-migration.spec.ts
> frames: —

- [x] 6.1 TDD: таблица `search_documents` (8 полей, design.md D7): `PRIMARY KEY (owner_type, owner_id)`, `CHECK owner_type IN ('program','course')`, непустые `summary` и `content_hash`, `search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('russian', summary)) STORED`, `embedding vector(1536) NULL`, `CHECK (embedding IS NULL OR embedding_model IS NOT NULL)`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Тесты:
  - повтор `(owner_type, owner_id)` даёт `23505`;
  - `owner_type = 'faculty'` отклоняется;
  - `embedding` без `embedding_model` отклоняется;
  - документ без эмбеддинга сохраняется, `search_tsv` непустой.
  - Тесты: `backend/src/database/postgres/catalog-search-documents-migration.spec.ts`. Реализация: `backend/db/migrations/051_catalog_search_documents.sql` (шапка с назначением и откатом).
  - Готово, когда тесты green и typecheck проходит
- [x] 6.2 TDD: индекс ParadeDB `search_documents_bm25_idx ON search_documents USING paradedb (owner_id, (summary::pdb.simple('stemmer=russian')))`. Синтаксис сверить с документацией ParadeDB 0.26 через context7 `/websites/paradedb`, раздел Create Index / Stemming. Тесты:
  - индекс существует, метод доступа `paradedb` (или алиас `bm25`) по `pg_indexes` / `pg_am`;
  - документ со словом «дизайнеры» находится запросом `WHERE summary ||| 'дизайнер'`.
  - Тесты: тот же spec. Реализация: тот же SQL.
  - Готово, когда тесты green и typecheck проходит
- [x] 6.3 TDD: `search_documents_embedding_hnsw_idx ON search_documents USING hnsw (embedding vector_cosine_ops)`. Тесты:
  - вектор размерности 3 отклоняется (`expected 1536 dimensions`);
  - из трёх документов с векторами 1536 запрос `ORDER BY embedding <=> $1 LIMIT 1` возвращает ближайший;
  - индекс есть в `pg_indexes` с `USING hnsw`.
  - Тесты: тот же spec. Реализация: тот же SQL.
  - Готово, когда тесты green и typecheck проходит

## 7. Интеграционная проверка на чистой БД ParadeDB и документация
> track: integration
> depends: 6
> specs: programs-search-documents → «Расширения поиска»; programs-catalog-core → «Справочники каталога с начальными значениями»
> arch: Tables/search_documents; Tables/programs; Tables/courses
> files: backend/CLAUDE.md
> frames: —

- [x] 7.1 Проверка на чистой ParadeDB. Без тестов: прогон существующих тестов. Шаги:
  - `docker compose down` и удалить volume `pgdata_paradedb`, затем `docker compose up -d postgres` (новый кластер из образа группы 1);
  - с `PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://audit:audit@localhost:5433/postgres` прогнать `npx vitest run src/database/postgres` в `backend/`. Все `*-migration.spec.ts`, включая 5 новых `catalog-*`, должны быть green, ни один не skipped;
  - прогнать мигратор дважды на одной новой базе (`migrate()` из `src/database/postgres/migrator.ts`): второй запуск ничего не применяет;
  - если на 5432 есть `pg_search` (задача 1.2), повторить прогон и там.
  Готово, когда в отчёте есть команды и итоговые строки vitest для обоих запусков
- [x] 7.2 Документация в `backend/CLAUDE.md`. Без тестов: документация. Добавить:
  - раздел «Каталог программ (`price-policy-rag`)»: таблицы миграций 047–051 одной строкой, ссылка на `openspec/changes/programs-catalog-core/design.md` и `field-mapping.md`, строка отката из design.md, Migration Plan;
  - в раздел «Тесты» — требование: тестовой PostgreSQL нужны расширения `vector` и `pg_search` (ParadeDB) и `shared_preload_libraries = 'pg_search'`; dev-БД из `docker compose` их содержит.
  Готово, когда изменения в файле и в нём нет ссылок на несуществующие пути

## 8. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7

- [x] 8.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 8.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

## Итог проверки (22.11)

- ParadeDB `paradedb/paradedb:v0.26.8-pg17` на 5433: `vector 0.8.6`, `pg_search 0.26.8`, в `shared_preload_libraries` есть `pg_search`.
- `vitest run src/database/postgres` с `PROGRAMS_ETL_TEST_ADMIN_URL=…5433/postgres`: 34/34 файлов, 340/340 тестов.
- Полный `vitest run` backend: 490 passed, 2 skipped; 5095 тестов passed.
- 1.2: на локальной БД 5432 есть только `vector 0.8.1`, `pg_search` нет. Миграции 044+ там не применятся, пока расширение не поставят. Прод — то же требование.
- Ревью: 2 раунда, blocking и major нет. Единственное minor (лишняя аннотация типа в catalog-search-documents spec) исправлено.

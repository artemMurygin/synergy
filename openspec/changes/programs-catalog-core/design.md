## Context

- Зачем нужен change — см. proposal.md, раздел Why. Состав сущностей и полей — `openspec/explore/catalog-core-decisions.md` (дальше «файл решений»). Этот документ его не меняет, а переводит в схему PostgreSQL.
- Миграции: `backend/db/migrations/NNN_<name>.sql`, последняя — `043`. Мигратор (`src/database/postgres/migrator.ts`) применяет каждый файл в своей транзакции (`BEGIN … COMMIT`) через `pg` при старте приложения во всех окружениях, включая прод. Сиды из `db/seeds` применяются только вне production.
- Тесты миграций: `src/database/postgres/*-migration.spec.ts`. Тест создаёт свою базу через `PROGRAMS_ETL_TEST_ADMIN_URL` (локальная PostgreSQL на 5432) и прогоняет `migrate()` целиком или `migrateBefore()`. Около 50 тестов применяют все миграции. Значит, после `044` им всем нужен сервер с `vector` и `pg_search`.
- Миграции 004–011 старого programs ETL (таблицы `organization`, `program`, `offer`, `price`, `content_chunk` с `vector(1536)` и др.) удалены коммитом `56b3f8f`. На базах, где их когда-то применили, эти таблицы и расширение `vector` могут остаться. Имена новых таблиц с ними не пересекаются.
- `backend/src/modules/price-policy-rag/` сейчас содержит только исследование источников (`schema-proposal.md`, `tabels-links/`). NestJS-модуля там нет.
- Dev-БД в `backend/docker-compose.yml`: `pgvector/pgvector:pg17`, volume `pgdata`, порт 5433.
- Документация, сверенная через context7:
  - ParadeDB `/websites/paradedb`, версии 0.25–0.26. `pg_search` с 0.25 требует pgvector: `CREATE EXTENSION pg_search CASCADE` или сначала `vector`. Метод индекса — `USING paradedb`, `USING bm25` остаётся алиасом. Токенизатор задаётся приведением типа, например `(description::pdb.simple('stemmer=english'))`, стеммер `russian` поддерживается. `key_field` устарел, уникальная первая колонка не нужна. При self-hosted установке нужен `shared_preload_libraries = 'pg_search'`. Образ ParadeDB настраивает его сам. Теги образа имеют вид `<версия>-pg<major>`, например `0.26.2-pg18`.
  - pgvector `/pgvector/pgvector`. HNSW и IVFFlat требуют колонку с фиксированной размерностью, иначе ошибка `column does not have dimensions`. Колонку `vector` без размерности можно индексировать только выражением с приведением и частичным индексом по модели: `USING hnsw ((embedding::vector(3)) vector_l2_ops) WHERE (model_id = 123)`.

## Goals / Non-Goals

**Goals:**
- Все таблицы ядра из файла решений с типами, PK/FK, NOT NULL по данным листов, справочниками с seed и полем `notes` по правилу пользователя.
- Расширения `vector` и `pg_search`, индексы BM25 и HNSW на `search_documents`.
- Dev-окружение на ParadeDB и чёткие требования к тестовой БД и проду.
- Контракт для загрузчика: маппинг колонок (`field-mapping.md`), шаблон `summary`, правило пересчёта эмбеддингов.

**Non-Goals:**
- Код приложения: доменные сущности, репозитории, модуль NestJS, use cases (D2).
- Естественные ключи и upsert-стратегия загрузчика (Open Questions 6).
- Триггеры и функции в БД, кроме вычисляемой колонки `search_tsv`.
- Изменение существующих спек старой схемы (Open Questions 7).

## Decisions

### D1. Пять миграций, номера 044–048

| Файл | Содержимое |
|---|---|
| `044_catalog_extensions.sql` | `CREATE EXTENSION IF NOT EXISTS vector;` затем `CREATE EXTENSION IF NOT EXISTS pg_search;` (сначала `vector`, потому что `pg_search` от него зависит) |
| `045_catalog_dictionaries.sql` | 4 справочника и seed (D4) |
| `046_catalog_programs.sql` | `organisation`, `qualification_project`, `program_info`, `programs`, `program_offers`, `offer_prices` |
| `047_catalog_courses.sql` | `course_info`, `courses`, `course_offers`, `course_prices` |
| `048_catalog_search_documents.sql` | `search_documents`, индекс ParadeDB, HNSW |

Почему не одна миграция: расширения отделены, как просил пользователь («первая миграция ядра»). Остальное разбито по сущностям, чтобы группы tasks.md были маленькими и проверялись своим тестом. В шапке каждого файла — комментарий с назначением и строкой отката (`-- Откат: DROP TABLE …`), как в существующих миграциях.

Альтернатива — одна большая миграция. Отвергнута: один огромный тест и один исполнитель на весь change.

### D2. Код приложения не создаётся. Будущий модуль — `price-policy-rag`

В этом change нет потребителя таблиц в коде: читать и писать их будет загрузчик из следующего change. Типы, репозитории и порты без потребителя станут мёртвым кодом, а их форму задаёт сценарий загрузки. Поэтому change ограничен SQL, тестами миграций и docker-compose.

Модуль для следующего change: `backend/src/modules/price-policy-rag/` со структурой DDD/hexagonal из `backend/CLAUDE.md`. Каталог уже существует и посвящён этой теме, ветка называется так же, исследование источников лежит там. Новый модуль `catalog` отвергнут: он раздробит одну тему на два места. Таблицы без префикса модуля: имена утвердил пользователь, конфликтов в схеме нет.

### D3. Типы и ключи

- Ключи сущностей — `UUID PRIMARY KEY DEFAULT gen_random_uuid()`, как в большинстве таблиц проекта (`012`, `029`). ID сводной таблицы (ПРГ-, КРС-) не хранятся (решение 4).
- Ключи справочников — `SMALLINT GENERATED ALWAYS AS IDENTITY`, плюс `code TEXT NOT NULL UNIQUE` и `name TEXT NOT NULL`. Загрузчик и seed ссылаются на запись по `code`, а не по числовому id.
- Перечисления внутри таблиц (`period`, `kind`, `tariff`, `owner_type`) — `TEXT` с `CHECK (… IN (…))`, как `status` в `037_portal_bugs.sql`. Отдельный справочник для 2–4 фиксированных значений избыточен.
- Суммы — `NUMERIC(12,2)` с `CHECK (amount >= 0)`. Цены в рублях встречаются с копейками (`159 500`, `82 404`).
- Сроки (`duration`) — `TEXT` как в источнике: «3 г 10 мес», «13 нед», «10 дн». Единицы разные, перевод в месяцы потерял бы дни и недели (Open Questions 3).
- Часы курса — `INTEGER` с `CHECK (hours > 0)`. В данных все значения числовые.
- Ссылки на материалы (`curriculum`, `product_presentation`, `presentation`, `brief`) — `TEXT`. Формат значения — в `field-mapping.md`.
- Уникальности с nullable-колонкой — `UNIQUE NULLS NOT DISTINCT` (PostgreSQL 15+). Иначе две строки «ТФ без базы» у одной программы не считаются дублем.
- `ON DELETE`. Ссылки на справочники и `organisation` — `RESTRICT` (по умолчанию). Дочерние варианты и цены — `CASCADE`. Ссылки на `program_info`, `course_info`, `qualification_project` — `SET NULL`.
- Индексы под FK, не покрытые уникальностями: `programs (organization_id)`, `programs (program_level_id)`, `programs (qualification_project_id)`, `courses (organization_id)`.

### D4. Справочники и seed — в миграции, не в `db/seeds`

Seed нужен и в проде: без него загрузчик не свяжет вариант с формой обучения. `db/seeds` в production не применяется, поэтому `INSERT` лежат в `045`.

**program_levels** (code — name):
АСП — Аспирантура; БАК — Бакалавриат; МАГ — Магистратура; СПО — Среднее профессиональное образование; СПЦ — Специалитет; ОРД — Ординатура.
Код совпадает со значением `program.level` листа.

**admission_bases** (code — name): `grade9` — 9 кл.; `grade11` — 11 кл.; `spo` — СПО; `vo` — ВО.
Код совпадает с сегментом ID колонки (`offer.<format>.<base>.*`).

**study_formats — формы программ** (code — name, как в файле решений, без пояснений):

| code | name |
|---|---|
| pko | ПКО — программа классического обучения |
| pko_online | ПКО онлайн |
| pvo_full | ПВО очная — программа вечернего обучения |
| pvo_mixed | ПВО очно-заочная |
| pvd_full | ПВД очная — программа выходного дня |
| pvd_mixed | ПВД очно-заочная |
| distance | Очно-заочная (дистанционная) — ДО |
| distance_tutor | Очно-заочная с поддержкой преподавателя (дистанционная) |
| hybrid | Гибридная |
| tf | Форма не указана (ТФ) |
| pvdr | ПВДр — программа выходного дня с трудоустройством |
| pzo | ПЗО — программа заочного обучения |

**study_formats — формы курсов.** В `product.format` 19 разных строк. Часть из них — одна форма с разным регистром или с описанием вместо названия. Сводим их к 12 кодам. Полная таблица «строка источника → code» — в `field-mapping.md`, раздел «Формы обучения курсов». Это решение исполнителя, Open Questions 2.

| code | name |
|---|---|
| course_do | ДО |
| course_do_self | ДО: самостоятельное изучение |
| course_online | Онлайн |
| course_online_recorded | Онлайн-обучение в записи |
| course_online_live | Live-формат (прямые трансляции) |
| course_online_3_modules | Онлайн + 3 очных модуля |
| course_offline | Очно |
| course_correspondence | Заочная |
| course_non_academic_online | Неакадемический товар, онлайн |
| course_family_attached | Семейная с прикреплением |
| course_family_unattached | Семейная без прикрепления |
| course_self_education | Самообразование |

Префикс `course_` отделяет формы курсов от форм программ в общем справочнике: «очно» у курса и `pvo_full` у программы — разные сущности.

**course_kinds** (code — name). Это все значения `product.kind`:
ПП — Профессиональная переподготовка; ПК — Повышение квалификации; ДПО — Дополнительное профессиональное образование; MBA — MBA; ПО — Профессиональное обучение; ДО — ДО; лагерь — Лагерь; курс — Курс; пакет — Пакет; мастер-класс — Мастер-класс.
В источнике «МВА» набрано кириллицей. Код — латиницей `MBA`, как в файле решений, загрузчик нормализует. Расшифровка «ДО» не подтверждена (Open Questions 2).

### D5. Таблицы

Колонки — в порядке файла решений. «NULL» — колонка допускает пустое значение.

**organisation** (3): `id` UUID PK; `name` TEXT NOT NULL UNIQUE, `CHECK (btrim(name) <> '')`; `notes` TEXT NULL.

**qualification_project** (11): `id` UUID PK; `faculty` TEXT NULL; `name` TEXT NOT NULL `CHECK (btrim(name) <> '')`; `intro_speech` TEXT NULL; `price` NUMERIC(12,2) NULL `CHECK (price >= 0)`; `payment_options` TEXT NULL; `duration` TEXT NULL; `presentation` TEXT NULL; `curriculum` TEXT NULL; `brief` TEXT NULL; `notes` TEXT NULL.
Уникальность — `UNIQUE NULLS NOT DISTINCT (faculty, name)`: это ключ связи с программой. Колонки «Демо-доступ» нет: логины и пароли не храним (решение пользователя, «без секретов»). Лист «МБ квалификация» не выгружен в сводную, поэтому `faculty` nullable, пока данные не проверены (Open Questions 5).

**program_info** (16): `id` UUID PK; TEXT NULL — `about`, `teachers`, `disciplines`, `practice`, `careers`, `alumni`, `study_process`, `graduation`, `teaching_career`, `advantages`, `extra`, `facilities`, `freshman_kit`, `academic_degree`, `goals`. Поля `notes` нет: у сущности нет помеченных колонок вне списка (D8).

**programs** (15): `id` UUID PK;
`organization_id` UUID NULL → organisation;
`program_level_id` SMALLINT NULL → program_levels;
`has_government_support` BOOLEAN NOT NULL DEFAULT false;
`specialization`, `direction`, `profile`, `faculty`, `direction_code`, `qualification_diploma` — TEXT NULL;
`qualification_project_id` UUID NULL → qualification_project ON DELETE SET NULL;
`product_presentation`, `curriculum` — TEXT NULL;
`program_info_id` UUID NULL → program_info ON DELETE SET NULL;
`notes` TEXT NULL.
- `organization_id` и `program_level_id` nullable по данным: 12 программ листа (пачка `10-intl`) без вуза, 4 программы Синергии Дубай без уровня (Executive MBA и три строки без названия). Open Questions 4.
- `program_info_id` не уникален: разные программы ссылаются на одну строку МБ (`content.mb_ref`). Загрузчик может переиспользовать одно описание.

**program_offers** (6): `id` UUID PK; `program_id` UUID NOT NULL → programs ON DELETE CASCADE; `study_format_id` SMALLINT NOT NULL → study_formats; `admission_base_id` SMALLINT NULL → admission_bases; `duration` TEXT NULL; `notes` TEXT NULL.
`UNIQUE NULLS NOT DISTINCT (program_id, study_format_id, admission_base_id)`. База nullable: у колонок `offer.tf.*` нет базы.

**offer_prices** (5): `id` UUID PK; `offer_id` UUID NOT NULL → program_offers ON DELETE CASCADE; `period` TEXT NOT NULL `CHECK (period IN ('first_year','next_years'))`; `kind` TEXT NOT NULL `CHECK (kind IN ('standard','job_guarantee'))`; `amount` NUMERIC(12,2) NOT NULL `CHECK (amount >= 0)`.
`UNIQUE (offer_id, period, kind)`. Коды `standard` и `job_guarantee` — английские имена значений «обычная» и «гарантия трудоустройства» (решение 6 об английских именах).

**course_info** (12): `id` UUID PK; TEXT NULL — `about`, `advantages`, `study_process`, `disciplines`, `audience`, `practice`, `teachers`, `goals`, `alumni`, `admission_documents`, `faq`. Поля `notes` нет (D8).

**courses** (10): `id` UUID PK; `organization_id` UUID NULL → organisation; `course_kind_id` SMALLINT NULL → course_kinds; `name` TEXT NOT NULL `CHECK (btrim(name) <> '')`; `direction`, `document`, `curriculum`, `product_presentation` — TEXT NULL; `course_info_id` UUID NULL → course_info ON DELETE SET NULL; `notes` TEXT NULL.
Уникальности по названию нет. В листе 417 разных названий, а курсов после склейки около 460: одно название встречается у разных организаций. Open Questions 6.

**course_offers** (7): `id` UUID PK; `course_id` UUID NOT NULL → courses ON DELETE CASCADE; `tariff` TEXT NOT NULL `CHECK (tariff IN ('default','basic','optima','premium'))`; `study_format_id` SMALLINT NULL → study_formats; `duration` TEXT NULL; `hours` INTEGER NULL `CHECK (hours > 0)`; `notes` TEXT NULL.
`UNIQUE NULLS NOT DISTINCT (course_id, tariff, study_format_id)`. Форма nullable: `product.format` заполнен у 78% строк.

**course_prices** (4): `id` UUID PK; `course_offer_id` UUID NOT NULL → course_offers ON DELETE CASCADE; `kind` TEXT NOT NULL `CHECK (kind IN ('full','installment','lump_sum'))`; `amount` NUMERIC(12,2) NOT NULL `CHECK (amount >= 0)`.
`UNIQUE (course_offer_id, kind)`.

**Справочники** (3 поля каждый): `id`, `code`, `name` (D3, D4).

**search_documents** (8): см. D7.

### D6. Расширения и окружения

- Миграция `044` создаёт расширения, но установить их бинарники она не может. Требования по окружениям:

| Окружение | Что нужно | Кто делает |
|---|---|---|
| dev (`docker-compose`, 5433) | образ ParadeDB (D11) | этот change |
| локальная тестовая БД (5432, `PROGRAMS_ETL_TEST_ADMIN_URL`) | на сервере установлены pgvector и `pg_search` (ParadeDB той же мажорной версии PostgreSQL), `shared_preload_libraries` содержит `pg_search`, сервер перезапущен | разработчик или инфраструктура, до применения `044` |
| прод | то же: пакеты pgvector и `pg_search`, `shared_preload_libraries = 'pg_search'`, перезапуск. Роль мигратора может выполнить `CREATE EXTENSION` (суперпользователь), либо расширения заранее создаёт администратор | инфраструктура, до деплоя |

- Проверка готовности на любом сервере: `SELECT name, default_version FROM pg_available_extensions WHERE name IN ('vector','pg_search');` — нужны обе строки, плюс `SHOW shared_preload_libraries;`.
- `CREATE EXTENSION IF NOT EXISTS` не падает, если расширения уже созданы администратором. Поэтому миграция безопасна и там, где у роли приложения нет прав суперпользователя, но расширения поставлены заранее.

### D7. `search_documents`, размерность вектора и индексы

Колонки (8):
- `owner_type` TEXT NOT NULL `CHECK (owner_type IN ('program','course'))`;
- `owner_id` UUID NOT NULL;
- `summary` TEXT NOT NULL `CHECK (btrim(summary) <> '')`;
- `content_hash` TEXT NOT NULL;
- `search_tsv` tsvector `GENERATED ALWAYS AS (to_tsvector('russian', summary)) STORED`;
- `embedding` vector(1536) NULL;
- `embedding_model` TEXT NULL;
- `updated_at` TIMESTAMPTZ NOT NULL DEFAULT now().

Ограничения и индексы:
- `PRIMARY KEY (owner_type, owner_id)` — это и есть требуемая уникальность. Суррогатный `id` не добавлен: его нет в списке полей пользователя.
- `CHECK (embedding IS NULL OR embedding_model IS NOT NULL)`.
- FK на владельца нет: ссылка полиморфная. Удалить документ вместе с программой или курсом — обязанность загрузчика, в той же транзакции (D10).
- Индекс ParadeDB: `CREATE INDEX search_documents_bm25_idx ON search_documents USING paradedb (owner_id, (summary::pdb.simple('stemmer=russian')));`. Синтаксис ParadeDB 0.26. Стеммер `russian` даёт поиск по словоформам. Запрос в будущем поиске: `WHERE summary ||| 'запрос'`.
- HNSW: `CREATE INDEX search_documents_embedding_hnsw_idx ON search_documents USING hnsw (embedding vector_cosine_ops);`. Косинусное расстояние — стандарт для текстовых эмбеддингов.

**Размерность — рекомендация: `vector(1536)` и HNSW сразу.**
- Варианты:
  - **A.** `embedding vector` без размерности. HNSW создаётся позже, после выбора модели, частичным индексом по выражению `((embedding::vector(N)) vector_cosine_ops) WHERE embedding_model = '<model>'`. Так рекомендует pgvector для нескольких моделей.
  - **B.** `vector(1536)` и HNSW в этой миграции.
- Выбран B:
  - HNSW входит в объём этого change, а при A индекс в нём создать нельзя: pgvector отвечает `column does not have dimensions`;
  - строка одна на владельца, поэтому несколько моделей одновременно не хранятся и главное преимущество A не нужно;
  - 1536 — размерность `openai/text-embedding-3-small`. `text-embedding-3-large` и ряд других моделей через OpenRouter умеют отдавать 1536 через параметр `dimensions`. Лимит HNSW для `vector` — 2000 измерений, 1536 в него укладывается;
  - если выберут модель с другой размерностью без усечения, хватит одной миграции. Документов около 1000 (≈580 программ и ≈460 курсов), поэтому перестройка дешёвая: `DROP INDEX`, `UPDATE … SET embedding = NULL, embedding_model = NULL`, `ALTER COLUMN embedding TYPE vector(N)`, `CREATE INDEX`. Загрузчик пересчитает эмбеддинги по D10.
- Вопрос остаётся открытым до выбора модели (Open Questions 1).

**`search_tsv`.** Поле есть в списке пользователя, поэтому сохранено. Оно вычисляется из `summary` и не требует работы от загрузчика. Индекса на нём нет: BM25 строит ParadeDB по `summary`. Нужна ли колонка вообще — Open Questions 8.

### D8. Поле `notes`

По правилу файла решений `notes` получает сущность, у которой есть колонки, помеченные ею, но не вошедшие в список полей. Такие колонки есть у `organisation`, `programs`, `qualification_project`, `program_offers`, `courses`, `course_offers`, и у всех шести `notes` есть в списке пользователя.
У `program_info`, `course_info`, `offer_prices`, `course_prices`, справочников и `search_documents` таких колонок нет, и в файле решений `notes` у них не указано. Поле не добавлено, чтобы не придумывать лишних полей. Пометки к ценам («(год)», «плюс 40 000 ко всем годам») уходят в `program_offers.notes` или `course_offers.notes`. Какая колонка куда уходит — в `field-mapping.md`.

### D9. Контракт для загрузчика: шаблон `summary`

Загрузчик собирает `summary` для каждой программы и курса. В шаблон входят только непустые строки, порядок фиксирован, `notes` не входят (решение пользователя). Значения справочников подставляются по `name`.

Программа:
```
Программа: {specialization | direction}{, профиль: profile}
Уровень: {program_levels.name}
Вуз: {organisation.name}
Направление: {direction}; код: {direction_code}
Специальность: {specialization}
Факультет: {faculty}
Квалификация: {qualification_diploma}
Учёная степень: {program_info.academic_degree}
Варианты обучения:
- {study_formats.name}, база {admission_bases.name}, срок {duration}, цена {min}–{max} ₽   (по строке на вариант)
Цены: от {min(amount)} до {max(amount)} ₽
О программе: {program_info.about}
Дисциплины: {disciplines}
Практика: {practice}
Кем работать: {careers}
Преподаватели: {teachers}
… остальные разделы program_info в порядке D5, с русскими заголовками
```

Курс:
```
Курс: {name}
Вид: {course_kinds.name}
Организация: {organisation.name}
Направление: {direction}
Документ: {document}
Варианты:
- тариф {tariff}, {study_formats.name}, срок {duration}, {hours} ч, цена {full} ₽   (по строке на вариант)
Цены: от {min(amount)} до {max(amount)} ₽
О курсе: {course_info.about}
… остальные разделы course_info в порядке D5, с русскими заголовками
```

Диапазон цен для программ считается по всем `offer_prices` программы, для курсов — по `course_prices` вида `full`. Если цен нет, строки «Цены» нет.

### D10. Контракт для загрузчика: `content_hash` и пересчёт эмбеддингов

- `content_hash` = SHA-256 (hex, нижний регистр) от `summary` в UTF-8 после нормализации: переводы строк `\n`, без хвостовых пробелов.
- При загрузке документ делает upsert по `(owner_type, owner_id)`.
  - Если `content_hash` не изменился и `embedding_model` совпадает с настроенной моделью, `summary`, `embedding` и `updated_at` не трогаются.
  - Если `content_hash` изменился, обновляются `summary`, `content_hash`, `updated_at`, а `embedding` и `embedding_model` сбрасываются в NULL.
- Эмбеддинг считается для строк, где `embedding IS NULL` или `embedding_model` не равен настроенной модели. Запись `embedding` и `embedding_model` идёт одним `UPDATE`.
- При удалении программы или курса загрузчик удаляет его `search_documents` в той же транзакции.

### D11. Dev-окружение: образ ParadeDB

- `backend/docker-compose.yml`, сервис `postgres`:
  - `image: paradedb/paradedb:<версия>-pg17`, тег закреплён, не `latest`. Целевая версия — последняя 0.26.x с тегом `-pg17`. Исполнитель проверяет тег в Docker Hub (`docker manifest inspect`) и наличие в образе pgvector;
  - volume `pgdata_paradedb:/var/lib/postgresql/data` вместо `pgdata`. Путь проверить по `PGDATA` образа (`docker image inspect`): в pg17-образах это `/var/lib/postgresql/data`, в pg18 путь другой;
  - переменные `POSTGRES_*`, порт и healthcheck не меняются.
- Почему PostgreSQL 17: та же мажорная версия, что сейчас в dev. Дамп и восстановление между dev-базами проходят без конвертации.
- Почему новый volume: см. Risks, первый пункт. Старый volume `pgdata` остаётся в Docker. Его можно удалить вручную, когда данные больше не нужны.
- `PDB_TUNE` не трогаем. Автотюнинг ParadeDB для dev допустим.

## Risks / Trade-offs

- **[Совместимость volume]** На текущем volume `pgdata` кластер создан образом `pgvector/pgvector:pg17`.
  - В его `postgresql.conf` нет `shared_preload_libraries = 'pg_search'`: образ ParadeDB настраивает это при initdb, то есть только для нового кластера.
  - Версии `vector` в двух образах могут не совпасть. Если в старой базе стоит более новая версия, `CREATE EXTENSION`/`ALTER EXTENSION` упадёт.
  - Другая glibc в базовом образе даёт предупреждения о версии collation.
  - → Новый volume `pgdata_paradedb` (D11). Dev-данные при этом не переносятся. Если нужны — `pg_dump` со старого контейнера и `pg_restore` в новый.
- **[Все DB-тесты зависят от `pg_search`]** После `044` около 50 тестов миграций и репозиториев падают на сервере без `pg_search`.
  - → Задача 1.2 проверяет локальную БД на 5432 до написания миграций. Если расширений нет, группа блокируется, требование уходит инфраструктуре (D6).
  - → Финальная группа прогоняет все DB-тесты на чистом ParadeDB.
- **[Прод не стартует]** Мигратор применяет `044` при старте приложения. Без пакетов на сервере старт падает на миграции.
  - → Migration Plan, шаг 1: расширения ставятся до деплоя, готовность проверяется запросом из D6.
- **[Синтаксис ParadeDB зависит от версии]** `USING paradedb` и приведение `::pdb.simple(...)` появились в 0.25–0.26. На старом `pg_search` миграция `048` упадёт.
  - → Тег образа закреплён (D11). Требование к проду и 5432 — та же или более новая версия `pg_search`. Тест `048` проверяет поиск по словоформе.
- **[Индексы внутри транзакции мигратора]** `CREATE INDEX … USING paradedb` и `USING hnsw` выполняются внутри `BEGIN`.
  - → Обычный (не `CONCURRENTLY`) `CREATE INDEX` в транзакции допустим. Таблица новая и пустая. Тест прогоняет мигратор как есть.
- **[Нет естественных ключей]** ПРГ- и КРС-идентификаторы не хранятся, уникальности по названию нет. Повторная загрузка без своей стратегии сопоставления создаст дубли.
  - → Open Questions 6, решает change загрузчика.
- **[Нет FK у `search_documents`]** Документ удалённой программы может остаться и попасть в поиск.
  - → Контракт D10: загрузчик удаляет документ в той же транзакции. Триггеры отложены, чтобы не добавлять логику в БД раньше потребителя.
- **[Размерность 1536]** Выбранная модель может иметь другую размерность.
  - → Одна миграция пересоздания колонки и индекса, данных мало (D7).

## Migration Plan

1. **Инфраструктура (до мержа):**
   - локальная БД 5432 и прод получают pgvector и `pg_search` с `shared_preload_libraries = 'pg_search'` и перезапуском;
   - проверка — запрос из D6;
   - на проде расширения можно создать заранее под суперпользователем, тогда `044` пройдёт как no-op.
2. **Dev:** `docker compose up -d postgres` поднимает ParadeDB на новом volume. Приложение при старте применяет `001`–`048`.
3. **Деплой:** миграции `044`–`048` применяются при старте. Таблицы пустые до первого запуска загрузчика.
4. **Откат:** приложение откатывается на предыдущую версию. Затем вручную:
   - `DROP TABLE search_documents, course_prices, course_offers, courses, course_info, offer_prices, program_offers, programs, program_info, qualification_project, organisation, course_kinds, admission_bases, study_formats, program_levels;`
   - `DELETE FROM schema_migrations WHERE name BETWEEN '044' AND '049';`
   - расширения можно оставить: на них никто больше не опирается. `DROP EXTENSION pg_search; DROP EXTENSION vector;` — только если на базе нет других пользователей `vector`.

## Open Questions

1. **Модель эмбеддингов и размерность.** Схема закладывает `vector(1536)` (D7). Когда модель через OpenRouter будет выбрана, проверить её размерность. Если 1536 недоступна (и нет параметра `dimensions`), нужна миграция смены типа колонки и пересоздания HNSW. На спеки и задачи это не влияет.
2. **Значения справочников, решённые исполнителем.**
   - Сведение 19 строк `product.format` к 12 кодам форм курсов (D4, `field-mapping.md`): «ДО» и «ДО: самостоятельное изучение» оставлены разными формами; комбинированная строка «Семейная с прикреплением/ Семейная без прикрепления/ Самообразование» раскладывается на три варианта.
   - Расшифровка вида курса «ДО» не подтверждена: оставлено «ДО».
   - Коды `standard` и `job_guarantee` для видов цен программ.
   Пользователь подтверждает или правит. Правка — только seed и маппинг.
3. **Срок как текст.** `duration` хранится строкой («3 г 10 мес»). Если для фильтра «срок не больше N месяцев» понадобится число, его можно добавить отдельным change вычисляемым полем. Сейчас поля в списке пользователя нет.
4. **Программы без вуза и без уровня.**
   - 12 программ пачки `10-intl` (международные) без `org.name`: нужен ли вуз по умолчанию или так и оставить NULL?
   - 4 программы Синергии Дубай без уровня, три из них без названия: переносить ли пустые строки?
   Схема допускает NULL, решение — за загрузчиком.
5. **Лист «МБ квалификация».** Данных листа нет в выгрузке сводной таблицы, заполненность колонок не проверена. `faculty` оставлено nullable. Факультет в программах записан с адресом («ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол …»), поэтому правило сопоставления с проектом нечёткое (`field-mapping.md`). Уточнить на реальных 38 строках в change загрузчика.
6. **Ключи сопоставления при повторной загрузке.** Без ПРГ- и КРС-ID и без уникальности названий загрузчику нужна стратегия: полная перезаливка в транзакции или естественный ключ (например, организация + уровень + направление + профиль + код). Решает change загрузчика. Если выберут естественный ключ, понадобится миграция с уникальным индексом.
7. **Старые спеки.** `openspec/specs/programs-catalog`, `programs-content-index`, `programs-reference-data`, `programs-source-tracking` описывают удалённую схему (`56b3f8f`). Предлагается вывести их отдельным docs-change (REMOVED) после принятия этого.
8. **`search_tsv`.** Поле сохранено как вычисляемое из `summary`. BM25 строит индекс ParadeDB, поэтому `search_tsv` сейчас никем не используется. Удалить или оставить для запасного поиска через `ts_rank` — решение пользователя.
9. **Расхождение в написании.** Таблица `organisation` (британское написание, как в файле решений), а ссылки — `organization_id`. Сохранено как утверждено. Если правильным считается одно написание (решение 6), переименование нужно сделать до первого релиза миграций.
10. **Тариф `product.tariff`.** Колонка (6 строк: «Базовый», «Оптимальный», «Расширенный») помечена как `product_tariffs.tariff`, но значения не совпадают с кодами `basic`/`optima`/`premium`. Сейчас строка листа даёт вариант `default`, а значение колонки уходит в `course_offers.notes` (`field-mapping.md`). Уточнить у пользователя соответствие.

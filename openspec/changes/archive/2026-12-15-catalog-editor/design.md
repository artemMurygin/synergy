## Context

Зачем это нужно — см. proposal.md, раздел «Why». Требования — `specs/programs-catalog-editor`, `specs/access-control`, `specs/programs-catalog-core`, `specs/programs-catalog-search`, `specs/programs-catalog-load`.

Что есть сейчас:

- **Каталог.** Модуль `price-policy-rag` подключён в `AppModule`. Таблицы — миграции `047`–`052`. Объём: 581 программа, 460 курсов, 1442 варианта программ, 3044 цены программ, 599 вариантов курсов.
- **Запись каталога.** Каталог пишет `CatalogStore.writePlan`: одна транзакция, `pg_advisory_xact_lock(hashtext('catalog-load'))`, `TRUNCATE` при `--replace`. UUID строк при перезаливке создаются заново, стабилен только `source_id` записей.
- **Поисковый документ** собирает чистая функция `buildSearchDocuments(plan)` по строкам плана, повторяющим колонки таблиц.
- **Справочники продублированы в коде** `price-policy-rag`:
  - `CATALOG_DICTIONARY_CODES` (`domain/catalog-dictionary-codes.ts`) — копия seed `048`. По нему работают нормализация листа (`domain/normalization/dictionary-values.ts`), проверка плана (`validate-catalog-plan.ts`) и `z.enum` фильтров `level`, `admission_base`, `course_kind` (`interface/agent/catalog-tool-schemas.ts`);
  - `*_NAMES` в `domain/search-document.ts` — названия и порядок для `summary` (`FORMAT_ORDER`, `BASE_ORDER`);
  - `FORMAT_GROUPS` (`domain/search/format-groups.ts`) — состав групп для `format_group` в SQL поиска (`catalog-search-sql.ts`, `catalog-search-query.ts`) и для `shortFormats`.
  - Чтение деталей и цен (`catalog-details-query.ts`, `catalog-offers-query.ts`) уже берёт названия из БД JOIN'ом.
- **Эмбеддинги.** `ComputeEmbeddingsUseCase` досчитывает недостающие. `saveEmbeddings` пишет вектор, только если `content_hash` не изменился.
- **Права, авторизация, очереди** — как в существующих модулях: `site-monitor` для порта права, `essay-check` для очереди, refresh-cookie `mh_refresh` на `path=/auth`.

Ограничения:
- **Откат редактора** — без правок `price-policy-rag`: proposal, What Changes.
- **Справочники — правда в БД**, поиск и агент не расходятся с ними. Это постоянное изменение `price-policy-rag`, и оно не откатывается вместе с редактором.

## Goals / Non-Goals

**Goals:**
- **Простой откат редактора:**
  1. убрать модуль из `AppModule`;
  2. удалить его папки;
  3. откатить миграцию `060`.

  Данные каталога и чтение справочников из БД при этом остаются.
- **Справочники в БД — единственный источник** названий, порядка, кодов и групп форм для поиска, документа, агента и загрузчика.
- **Без лишней инфраструктуры:** ни нового сервиса, ни сборки фронтенда, ни изменений в portal, CC и MH.
- **Одна функция сборки документа** для загрузчика и редактора.
- **Правка не теряется** ни при одновременном редактировании, ни при перезаливке.

**Non-Goals:**
- Новые группы форм: их четыре, они зафиксированы в схеме инструмента агента и в подписях.
- Журнал изменений с откатом, обратная выгрузка в Google-таблицы.
- Правка справочных листов `programs-reference-data`.
- Совместное редактирование в реальном времени, мобильная вёрстка.
- Смена формы ответов агента и `GET /catalog/records/:sourceId/offers`.

## Decisions

### D1. Два слоя изменений: модуль `catalog-editor` и справочники в `price-policy-rag`
- **`catalog-editor`** (`backend/src/modules/catalog-editor/`, одна строка в `AppModule`) — всё, что относится к редактору: страница, API, use case'ы правки, свои отметки и версии, свои задачи очереди.
- **`price-policy-rag`** получает постоянное улучшение: справочники читаются из БД (D12). Оно нужно и без редактора: снимает дублирование кода и seed.

Из `price-policy-rag` редактор импортирует только:
- чистые функции и типы: `buildSearchDocuments`, `CatalogPlan` и строки плана, `SearchDocumentDraft`, тип справочников `CatalogDictionaries`;
- классы для фоновых задач: `ComputeEmbeddingsUseCase`, `CatalogStore`, `EmbeddingClient`, `PRICE_POLICY_RAG_CONFIG`, `CatalogDictionaryReader` (D12). Модуль собирает их в своей DI-фабрике, как CLI загрузчика.

`CatalogEditorModule` импортирует `PricePolicyRagModule` и берёт из него один новый экспорт — `ComputeEmbeddingsUseCase` (без ключа OpenRouter провайдер равен `null`). Чтение справочников в транзакции редактора — функция `readCatalogDictionaries(connection)` из `price-policy-rag`. Её подставляет в `CatalogEditorStore` модуль при сборке (параметр `CatalogDictionariesLoader`), адаптеры редактора чужую инфраструктуру не импортируют. Цена решения: редактор поднимается только вместе с `PricePolicyRagModule`.

SQL к таблицам каталога (записи, варианты, цены, испытания, описания, организации, проекты, справочники, `search_documents`) живёт в инфраструктуре редактора. Это осознанный выход за границу модуля: порты записи в `price-policy-rag` сделали бы откат правкой чужого модуля. Связность по схеме закрывают интеграционные тесты редактора на реальных миграциях.

### D2. Страница — статика из backend, таблица на Tabulator
- **Файлы** в `backend/static/catalog-editor/`: `index.html`, ES-модули без сборки, `styles.css`, вендоренный Tabulator (MIT) с `vendor/VERSION`.
- **Модули:**
  - `app.js` — каркас и разделы;
  - `auth.js`, `api.js`, `commands.js`;
  - таблицы `records-grid.js`, `organisations-grid.js`, `qualification-grid.js`, `dictionaries-grid.js`;
  - `columns.js`, `dialogs.js`.
- **Раздача:** `CatalogEditorPageController` модуля, `GET /catalog-editor` и `GET /catalog-editor/assets/:file`, `@Public()`, белый список файлов, `Cache-Control: no-cache`.

Почему Tabulator: правка ячеек, редакторы-списки, вложенные таблицы, удалённые пагинация и фильтры, и всё без сборки. AG Grid Community не даёт master/detail, Handsontable платный.

### D3. Вход страницы — существующий auth без изменений
`POST /auth/login`, токен только в памяти, один повтор через `POST /auth/refresh` на 401, `GET /auth/me` для проверки `catalog.edit`.

### D4. Право `catalog.edit` и порт доступа
- **В `auth`:** `catalog.edit` добавляется в `PERMISSIONS` и `UNSCOPED_PERMISSIONS`.
- **Выдачу `admin`** делает миграция `060` редактора.
- **В модуле:** `CatalogEditAccessPort.canEdit(userId)` поверх `ACCESS_SCOPE_RESOLVER`. Право проверяется первым шагом каждого use case. Отказ → 403.

### D5. Таблица отметок и версий `catalog_editor_marks`
```sql
CREATE TABLE catalog_editor_marks (
    entity_type TEXT NOT NULL CHECK (entity_type IN ('program','course','organisation',
        'qualification_project','program_level','study_format','admission_base','course_kind')),
    entity_key  TEXT NOT NULL,
    version     INTEGER NOT NULL CHECK (version >= 2),
    updated_at  TIMESTAMPTZ NOT NULL,
    updated_by  UUID REFERENCES auth_users(id) ON DELETE SET NULL,
    is_deleted  BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (entity_type, entity_key)
);
```
- **Ключ:**
  - для записей — `source_id`, он стабилен;
  - для организаций и проектов — `id` (UUID; после перезаливки отметки всё равно очищаются, D10);
  - для справочников — `id` значения (SMALLINT строкой): код может меняться.
- **Нет строки** — версия 1, отметок нет. Удалённая сущность оставляет строку с `is_deleted`: это признак ручной правки для загрузчика.
- **FK на таблицы каталога нет**, чтобы `TRUNCATE` загрузчика не упирался в чужую таблицу.
- **Проверка версии:** строка сущности берётся `FOR UPDATE`, затем `INSERT ... ON CONFLICT DO UPDATE SET version = version + 1 ... WHERE version = $expected`. Ноль строк — `CatalogEditConflictError` → 409.

Отказались от колонок в таблицах каталога: откат превратился бы в `ALTER TABLE` чужих таблиц.

### D6. Единая сборка документа: мини-план из БД
`CatalogEditorStore.loadRecordPlan(ownerType, ownerId)` возвращает `CatalogPlan` одной записи: запись, варианты, цены, испытания, описание, организация. Документ — `buildSearchDocuments(plan, dictionaries)[0]`, где `dictionaries` прочитаны в той же транзакции (D12).

Тест эквивалентности: записать фикстурный план через `CatalogStore.writePlan`, затем для каждой записи сравнить `loadRecordPlan → buildSearchDocuments` с документом в `search_documents`. У курса в мини-плане `sourceIds = [source_id]`: `summary` от них не зависит, и тест это проверяет.

### D7. Транзакция правки записи
`EditCatalogRecordUseCase` выполняет команду одной транзакцией:
1. `pg_advisory_xact_lock_shared(hashtext('catalog-load'))`: правки не мешают друг другу, но ждут загрузчика.
2. Загрузить агрегат по `source_id` (`FOR UPDATE`) и его отметку. Нет записи → 404.
3. `applyCatalogEdit(record, command, dictionaries)` — чистая проверка, возвращает изменение.
4. Записать изменение. `23505` → `CatalogEditDuplicateError` (409).
5. Поднять версию и отметку (D5).
6. Пересобрать документ (D6), обновить `search_documents`, очистить эмбеддинг при смене хеша.
7. После коммита, если хеш изменился, поставить задачу эмбеддингов.

Команды — discriminated union `CatalogEditCommand`:
- `update-record` (поля и описание);
- `add-offer`, `update-offer`, `remove-offer`;
- `add-price`, `update-price`, `remove-price`;
- `add-exam`, `update-exam`, `remove-exam`.

Создание и удаление записи — отдельные use case'ы (D14).

### D8. Очередь редактора
Очередь BullMQ `catalog-editor`, две задачи:
- **`refresh-embeddings`:** постоянный `jobId`, задержка 5 с, `attempts: 5`, экспоненциальная пауза 30 с. Вызывает `ComputeEmbeddingsUseCase`.
- **`rebuild-documents`:** `{ entityType, entityId }`, `jobId` = `rebuild:<entityType>:<entityId>`, повтор безопасен. Подробности — D13.

Без `OPENROUTER_API_KEY` задачи эмбеддингов не ставятся, в лог пишется `warn`. Пересборка документов выполняется всегда.

### D9. API
Префикс `/catalog/editor`. Схемы Zod — `interface/http/*.schemas.ts`, ответы — `*.responses.ts`, коды ошибок — `interface/catalog-editor-error-status.ts`.

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/records` | список (D9a) |
| POST | `/records` | создать запись |
| GET / PATCH / DELETE | `/records/:sourceId` | запись целиком / поля и описание / удалить |
| POST | `/records/:sourceId/offers` | добавить вариант |
| PATCH / DELETE | `/records/:sourceId/offers/:offerId` | вариант |
| POST | `/records/:sourceId/offers/:offerId/prices` | добавить цену |
| PATCH / DELETE | `/records/:sourceId/offers/:offerId/prices/:priceId` | цена |
| POST | `/records/:sourceId/exams` | добавить испытание |
| PATCH / DELETE | `/records/:sourceId/exams/:examId` | испытание |
| GET / POST | `/organisations` | список с числом ссылок / создать |
| PATCH / DELETE | `/organisations/:id` | переименовать / удалить |
| GET / POST | `/qualification-projects` | список / создать |
| PATCH / DELETE | `/qualification-projects/:id` | изменить / удалить |
| GET | `/dictionaries` | все справочники с `usageCount` и группами форм, организации, допустимые значения перечислений |
| POST | `/dictionaries/:dictionary` | добавить значение (`program-levels`, `study-formats`, `admission-bases`, `course-kinds`) |
| PATCH / DELETE | `/dictionaries/:dictionary/:id` | изменить / удалить |
| GET | `/impact?entity=&id=` | сколько программ и курсов затронет правка |

**D9a. Список записей** — один SQL с агрегатами, `LEFT JOIN catalog_editor_marks`, `count(*) OVER ()` и `ILIKE`. Индексы при ~1000 записях не нужны. Суммы приходят числом в рублях, `NUMERIC` читается строкой и разбирается Zod. Изменяющие запросы возвращают сущность целиком.

### D10. Защита загрузчика
`CatalogStore.writePlan` при `replace`, после эксклюзивной блокировки:
1. Проверяет `to_regclass('catalog_editor_marks')`.
2. Если таблица есть и в ней есть строки, без `overwriteEdits` бросает `CatalogHasManualEditsError(count)` → код 2.
3. С флагом очищает отметки организаций, проектов и записей. Отметки справочников остаются: загрузчик справочники не трогает.

Флаг `--overwrite-edits` разбирается в `scripts/catalog-load/args.ts`, без `--replace` даёт код 1. Без таблицы редактора проверки нет.

Отметки справочников в счётчик для отказа не входят: правка справочника не конфликтует с перезаливкой, расхождение кодов с листом видно в отчёте (D12).

### D11. Размещение модуля
```
backend/src/modules/catalog-editor/
  catalog-editor.module.ts, catalog-editor.tokens.ts, catalog-editor.config.ts, README.md
  domain/catalog-record.ts, catalog-edit.ts, organisation.ts, qualification-project.ts,
         dictionary-entry.ts, entity-mark.ts, errors.ts
  domain/ports/catalog-editor-store.port.ts, catalog-editor-query.port.ts,
         catalog-reference-store.port.ts, catalog-edit-access.port.ts, catalog-editor-queue.port.ts
  application/use-cases/edit-catalog-record, create-catalog-record, delete-catalog-record,
         list-catalog-records, get-catalog-record, manage-organisations, manage-qualification-projects,
         manage-dictionaries, get-catalog-dictionaries, get-edit-impact,
         rebuild-search-documents, refresh-catalog-embeddings (*.use-case.ts)
  infrastructure/persistence/catalog-editor-store.ts, catalog-editor-query.ts, catalog-reference-store.ts
  infrastructure/auth/catalog-edit-access.ts
  infrastructure/queue/catalog-editor.queue.ts, catalog-editor.worker.ts, catalog-editor-queue.module.ts
  interface/http/catalog-records.controller.ts, catalog-reference.controller.ts,
         catalog-editor-page.controller.ts, *.schemas.ts, *.responses.ts
  interface/catalog-editor-error-status.ts
  spec/...
backend/static/catalog-editor/...
backend/db/migrations/060_catalog_editor.sql
```

### D12. Справочники из БД в `price-policy-rag`
Миграция `059_catalog_dictionaries_editable.sql`:
- **`sort_order`:** колонка `INTEGER NOT NULL DEFAULT 0` у `program_levels`, `study_formats`, `admission_bases`, `course_kinds`. Заполняется по порядку seed (порядок констант `*_NAMES`, по которому сейчас сортируются варианты).
- **`study_format_groups`:**
  ```sql
  CREATE TABLE study_format_groups (
      study_format_id SMALLINT NOT NULL REFERENCES study_formats(id) ON DELETE CASCADE,
      group_code TEXT NOT NULL CHECK (group_code IN ('distance','offline','part_time','evening_weekend')),
      PRIMARY KEY (study_format_id, group_code)
  );
  ```
  Заполняется из текущего `FORMAT_GROUPS` по кодам.
- **Названия:** если в seed они расходятся с `*_NAMES` (`summary` использует `*_NAMES`), миграция приводит БД к значениям `*_NAMES`. Так `content_hash` всех документов после миграции не меняется и эмбеддинги не пересчитываются. Тест миграции сверяет это.

Код:
- **`CatalogDictionaries`** (domain): по каждому справочнику список `{ id, code, name, sortOrder }`, у форм ещё `groups`. Плюс производные `codes`, `nameByCode`, `orderByCode` и `formatGroups: Record<FormatGroup, code[]>`.
- **`CatalogDictionaryReaderPort` и адаптер `CatalogDictionaryReader`:** читает четыре справочника и группы одним запросом. Кеш в памяти на `dictionaryCacheTtlMs` (30 с в `price-policy-rag.config.ts`). `readFresh()` читает без кеша через пул. Внутри транзакции (загрузчик, редактор) справочники читает функция `readCatalogDictionaries(connection)` того же файла: порт домена не зависит от типов соединения slonik.
- **`buildSearchDocuments(plan, dictionaries)`:** названия и порядок берутся из `dictionaries` вместо `*_NAMES`, `FORMAT_ORDER`, `BASE_ORDER`. Константы `*_NAMES` удаляются. `TARIFF_NAMES` и названия видов цен остаются в коде: это не справочники БД.
- **Поиск:** `catalog-search-sql.ts`, `catalog-search-query.ts` и `shortFormats` получают `formatGroups` из ридера. `FORMAT_GROUPS`, `UNGROUPED_FORMATS` удаляются. `FORMAT_GROUP_CODES` и `FORMAT_GROUP_LABELS` остаются.
- **Инструмент агента:** `level`, `admission_base`, `course_kind` в `catalog-tool-schemas.ts` становятся `z.array(z.string())`. Проверку по текущим кодам делает `SearchCatalogUseCase` и отвечает прежней ошибкой с перечнем допустимых значений. В описании инструмента перечислены примеры, а не полный список: схема инструмента строится один раз при старте.
- **Загрузчик:**
  - нормализация (`dictionary-values.ts`) получает коды параметром: `mapProgramLevel(raw, codes)`, `mapCourseKind(raw, codes)`; таблица форм курсов проверяет, что код есть в `codes`;
  - `validate-catalog-plan` проверяет по переданным кодам;
  - CLI в режимах `load` и `replace` читает справочники из БД до разбора (`readCatalogDictionaries` в транзакции записи), при `--dry-run` строит `CatalogDictionaries` из `CATALOG_DICTIONARY_CODES` и `*_SEED_NAMES`. Константы переезжают в `domain/catalog-dictionary-seed.ts`: это копия seed, тест сверяет её с SQL.

Отказались от кеша с инвалидацией по событию (`LISTEN/NOTIFY` или вызов из редактора): это связь редактора с `price-policy-rag`. TTL 30 с укладывается в требование «не позже 60 секунд».

### D13. Массовая пересборка документов
`GetEditImpactUseCase` и `RebuildSearchDocumentsUseCase` используют один запрос «записи, которые ссылаются на сущность»:
- уровень — `programs.program_level_id`;
- вид курса — `courses.course_kind_id`;
- форма — варианты программ и курсов;
- основа — варианты и испытания программ;
- организация — программы и курсы.

Задача `rebuild-documents` берёт список `source_id` и пересобирает документы партиями по 50. Каждая партия — транзакция с shared advisory lock, чтение справочников в этой транзакции (`readDictionaries`), `loadRecordPlan`, обновлением `search_documents`. После всех партий, если изменился хоть один хеш, ставится `refresh-embeddings`. Повтор задачи пересобирает всё заново: результат детерминирован, повтор безопасен.

Ставится после коммита:
- смены названия или порядка значения справочника;
- переименования организации.

Смена кода и групп формы документы не меняет: `summary` не содержит кодов и групп, задача не ставится.

Отказались от пересборки в HTTP-транзакции: 300 записей — это секунды блокировки, а запрос рискует таймаутом.

### D14. Создание и удаление записи
- **`CreateCatalogRecordUseCase`:**
  1. транзакция и `pg_advisory_xact_lock(hashtext('catalog-editor:source-id:' || kind))`;
  2. `max(source_id)` по префиксу (`ПРГ-`, `КРС-`), номер + 1 с ведущими нулями до 4 знаков;
  3. вставка записи и описания;
  4. сборка документа;
  5. отметка `version = 2`. Ответ отдаёт `version` 2 как версию после первой правки.
- **`DeleteCatalogRecordUseCase`:** проверка версии, удаление вариантов и цен (каскад FK), испытаний, документа, затем записи и её описания (описание по `program_info_id` без каскада — отдельным `DELETE`). Отметка `is_deleted`.

### D15. Организации, проекты, справочники
`ManageOrganisationsUseCase`, `ManageQualificationProjectsUseCase` и `ManageDictionariesUseCase` устроены одинаково:
1. право;
2. транзакция;
3. `FOR UPDATE` сущности;
4. проверка версии по `catalog_editor_marks`;
5. доменная проверка (`organisation.ts`, `qualification-project.ts`, `dictionary-entry.ts`);
6. запись;
7. отметка;
8. после коммита — задача `rebuild-documents`, если нужна (D13).

Удаление используемой сущности ловится заранее подсчётом ссылок и даёт 409 `CATALOG_ENTITY_IN_USE` с числом. Подстраховка — `23503` от FK.

Смена кода справочника — `UPDATE ... SET code`, связи по `id` не меняются. Порядок `sort_order` правится числом. Страница двигает значение кнопками «выше» и «ниже», которые меняют `sort_order` двух соседей одним запросом `PATCH` с `{ sortOrder }`.

### D16. Страница: разделы и подтверждения
- **Шапка:** вкладки «Программы», «Курсы», «Организации», «Квалификация», «Справочники».
- **Записи:**
  - раскрытая строка с вкладками «Поля и цены» и «Описание»;
  - на вкладке «Описание» многострочные поля разделов, сохранение по кнопке, а не по ячейке;
  - кнопки «Новая программа» / «Новый курс» открывают диалог с обязательными полями;
  - удаление через диалог подтверждения с названием записи.
- **Массовая правка:** при смене названия или порядка значения справочника и названия организации страница сначала вызывает `/impact` и показывает «Изменятся описания N записей в поиске».

## Risks / Trade-offs

- **[Связность по схеме таблиц каталога]** Редактор пишет SQL к таблицам `price-policy-rag`. → Интеграционные тесты на реальных миграциях. README модуля требует прогона тестов редактора при изменении схемы каталога.
- **[Стоимость массовой правки]** Переименование популярного значения пересчитывает эмбеддинги сотен документов. → Подтверждение с числом записей. Порядка центов на OpenRouter.
- **[Дрейф с листом]** Смена кода справочника делает значение листа неизвестным при загрузке. → Отчёт загрузки показывает неизвестные значения. Загрузчик теперь только для первичного импорта.
- **[TTL кеша справочников]** До 30 с поиск может работать со старыми группами и кодами. → Укладывается в требование 60 с. Редактор и загрузчик читают справочники без кеша.
- **[Изменение `price-policy-rag`]** Удаляются константы, меняются сигнатуры `buildSearchDocuments` и нормализации. → Тесты `price-policy-rag` обновляются в той же группе задач. Миграция `059` сохраняет `content_hash` всех документов, это проверяет тест.
- **[UUID меняются при перезаливке]** Открытая страница держит устаревшие `offerId`. → Отметки записей очищаются, версия 1, запрос со старой версией получает 409.
- **[Удаление записи]** Восстановить нельзя (журнала нет). → Диалог подтверждения с названием. Перед массовыми правками нужен снимок `catalog:snapshot export` (README).
- **[XSS через данные каталога]** → Только `textContent` и экранирующие форматтеры. Проверяется в ревью.

## Migration Plan

1. Деплой. При старте применяются:
   - `059`: `sort_order`, `study_format_groups`, выравнивание названий; `content_hash` не меняется;
   - `060`: `catalog_editor_marks`, `catalog.edit` у `admin`.
2. Проверка: `npm run catalog:search-eval -- --no-rerank` на нескольких вопросах. Выдача по `format_group` не должна измениться.
3. Администратор создаёт роль «Редактор каталога» с `catalog.edit`.
4. Google-таблицы объявляются архивом.
5. Откат редактора: убрать `CatalogEditorModule`, удалить папки, затем `DROP TABLE catalog_editor_marks; DELETE FROM auth_role_permissions WHERE permission = 'catalog.edit'; DELETE FROM schema_migrations WHERE name = '060';`. Справочники из БД (`059`) остаются.
6. Откат `059` (только вместе с откатом кода `price-policy-rag` на прежнюю версию): `DROP TABLE study_format_groups; ALTER TABLE ... DROP COLUMN sort_order` для четырёх справочников; `DELETE FROM schema_migrations WHERE name = '059';`. Изменённые в редакторе коды и названия прежний код не увидит: перед откатом их нужно вернуть к seed.

## Open Questions

- Выдавать ли `catalog.edit` ещё какой-то системной роли, кроме `admin`. Решается назначением ролей после деплоя.

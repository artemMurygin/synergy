## Context

Зачем это нужно — см. proposal.md, раздел «Why». Что должно работать — см. `specs/programs-catalog-editor/spec.md`, `specs/access-control/spec.md` и `specs/programs-catalog-load/spec.md`.

Что есть сейчас:

- **Каталог.** Модуль `price-policy-rag` (DDD/hexagonal) подключён в `AppModule`. Таблицы каталога — миграции `049`–`052`. Объём: 581 программа, 460 курсов, 1442 варианта программ, 3044 цены программ, 599 вариантов курсов.
- **Запись каталога.** Каталог пишет `CatalogStore.writePlan`: одна транзакция, `pg_advisory_xact_lock(hashtext('catalog-load'))`, `TRUNCATE` при `--replace`. UUID всех строк при каждой перезаливке создаются заново. Стабилен только `source_id` записей (`ПРГ-NNNN`, `КРС-NNNN`, `UNIQUE`).
- **Поисковый документ.** Его собирает чистая функция `buildSearchDocuments(plan: CatalogPlan)` в `price-policy-rag/domain/search-document.ts` по строкам плана: `ProgramRow`, `ProgramOfferRow`, `OfferPriceRow`, `ProgramExamRow`, `ProgramInfoRow`, `CourseRow` и т. д. Строки плана один в один повторяют колонки таблиц, коды справочников уже разрешены. Поэтому документ одной записи пересобирается из БД так: прочитать её строки в мини-план и вызвать ту же функцию.
- **Эмбеддинги.** `ComputeEmbeddingsUseCase` (порт `CatalogStorePort` и `EmbeddingClientPort`) досчитывает эмбеддинги всех документов без эмбеддинга текущей модели. `saveEmbeddings` пишет вектор, только если `content_hash` не изменился. CLI загрузчика собирает этот use case сам, из `CatalogStore` и `EmbeddingClient`. `PricePolicyRagModule` наружу отдаёт только `CATALOG_AGENT_CAPABILITY`.
- **Права.** Каталог прав — `auth/domain/access/permission.ts` и `permission-catalog.ts`. Модули проверяют право через свой порт и адаптер поверх `AccessScopeResolver.effective(userId)`. Образец — `site-monitor`.
- **Авторизация.** `POST /auth/login` возвращает access token. Refresh-cookie `mh_refresh` имеет `path=/auth` и `sameSite=strict`: страница с того же origin обновляет токен без доработок auth.
- **Очереди.** BullMQ, образец — `essay-check/infrastructure/queue`.

Главное ограничение — простой откат (proposal.md, раздел «What Changes»). Редактор живёт в отдельном модуле, а все его данные — в отдельной таблице.

## Goals / Non-Goals

**Goals:**
- **Откат за три шага, данные каталога не трогаются:**
  1. убрать модуль из `AppModule`;
  2. удалить папки модуля и статики;
  3. откатить одну миграцию.
- **Без лишней инфраструктуры:** ни нового сервиса, ни сборки фронтенда, ни изменений в portal, CC и MH.
- **Одна функция сборки документа** для загрузчика и редактора: при одинаковых данных результат одинаков.
- **Правка не теряется:** ни при одновременном редактировании, ни при перезаливке загрузчиком.

**Non-Goals:**
- **Вне объёма:**
  - правка `program_info` и `course_info`, организаций, проектов «Квалификация», справочников;
  - создание и удаление программ и курсов;
  - журнал изменений с откатом.
- Обратная выгрузка БД → Google Sheets.
- Совместное редактирование в реальном времени: конфликт решается ответом 409.
- Мобильная вёрстка: редактор рассчитан на десктоп.
- Рефакторинг `price-policy-rag` ради редактора: его код используется как есть.

## Decisions

### D1. Отдельный модуль `catalog-editor` и граница с `price-policy-rag`
Модуль `backend/src/modules/catalog-editor/` подключается одной строкой в `AppModule`. Из `price-policy-rag` он импортирует только:
- чистые функции и типы домена: `buildSearchDocuments`, `CatalogPlan` и строки плана, `SearchDocumentDraft`;
- классы для фоновой задачи эмбеддингов: `ComputeEmbeddingsUseCase`, `CatalogStore`, `EmbeddingClient` и `PRICE_POLICY_RAG_CONFIG` (модель и параметры). Модуль собирает их в своей DI-фабрике так же, как CLI загрузчика.

Сам `PricePolicyRagModule` не меняется и новых экспортов не получает.

SQL к таблицам каталога (чтение записи, правка вариантов и цен, обновление `search_documents`) живёт в инфраструктуре редактора. Это осознанный выход за границу модуля: альтернатива — новые порты записи в `price-policy-rag` — сделала бы откат правкой чужого модуля. Цена решения — связность по схеме таблиц. Её закрывают интеграционные тесты редактора на реальных миграциях: изменение схемы каталога ломает их сразу.

Отказались от правки внутри `price-policy-rag`: удаление редактора тогда означало бы точечные правки модуля поиска.

### D2. Страница — статика из backend, таблица на Tabulator
Файлы лежат в `backend/static/catalog-editor/`: `index.html`, ES-модули без сборки (`app.js`, `auth.js`, `api.js`, `commands.js`, `records-grid.js`, `columns.js`), `styles.css`, `vendor/tabulator.min.js`, `vendor/tabulator.min.css` и `vendor/VERSION`. Раздаёт их `CatalogEditorPageController` модуля:
- маршруты `GET /catalog-editor` и `GET /catalog-editor/assets/:file`;
- `@Public()`, файлы только из белого списка, правильный `Content-Type`, `Cache-Control: no-cache`.

Отказались от `useStaticAssets` в `main.ts`: это правка общего файла, без белого списка и вне тестов модуля.

Почему Tabulator (MIT): в нём есть редактирование ячеек с валидаторами, редакторы-списки, вложенные таблицы в строке, удалённые пагинация, фильтры и сортировка, сборка не нужна.
- AG Grid Community вложенные таблицы (master/detail) даёт только в Enterprise.
- Handsontable платный.
- Своя таблица — недели работы.

Файлы библиотеки лежат в репозитории, CDN не используется.

### D3. Вход страницы — существующий auth без изменений
`app.js` вызывает `POST /auth/login` и держит access token в памяти. На 401 один раз вызывает `POST /auth/refresh` (cookie уходит сама: тот же origin, путь `/auth`) и повторяет запрос. После входа вызывает `GET /auth/me`: если `catalog.edit` нет, показывает «Нет доступа». Токен в `localStorage` не хранится. После перезагрузки страницы сессия восстанавливается через refresh-cookie.

### D4. Право `catalog.edit` и порт доступа
`catalog.edit` добавляется в `PERMISSIONS` и `UNSCOPED_PERMISSIONS` с описанием «Просмотр и правка каталога программ и курсов». Это единственная правка в `auth`. Выдачу роли `admin` делает миграция редактора `059`, так что при откате она удаляется вместе с ним.

В модуле редактора есть порт `CatalogEditAccessPort.canEdit(userId)` и адаптер `CatalogEditAccess` поверх `ACCESS_SCOPE_RESOLVER`. Право проверяют use case'ы первым шагом, на каждый вызов. Отказ — `CatalogEditForbiddenError` → 403.

Без редактора право в каталоге безвредно: его можно оставить или убрать отдельным коммитом.

### D5. Своя таблица версий и отметок
Миграция `059_catalog_editor.sql` создаёт таблицу:

```sql
CREATE TABLE catalog_editor_records (
    owner_type TEXT NOT NULL CHECK (owner_type IN ('program','course')),
    source_id  TEXT NOT NULL,
    version    INTEGER NOT NULL CHECK (version >= 2),
    updated_at TIMESTAMPTZ NOT NULL,
    updated_by UUID REFERENCES auth_users(id) ON DELETE SET NULL,
    PRIMARY KEY (owner_type, source_id)
);
```

Строка появляется при первой правке записи. Записи без строки — версия 1, отметок нет. Ключ — `source_id`, а не UUID: UUID меняются при перезаливке, `source_id` нет. FK на таблицы каталога нет намеренно: `TRUNCATE` загрузчика без CASCADE не должен упираться в чужую таблицу.

Проверка версии: в транзакции правки строка записи каталога берётся `FOR UPDATE`, затем выполняется upsert `INSERT ... ON CONFLICT (owner_type, source_id) DO UPDATE SET version = catalog_editor_records.version + 1 ... WHERE catalog_editor_records.version = $expected`. Для записи без строки ожидается `$expected = 1`. Ноль затронутых строк — `CatalogEditConflictError` → 409 с актуальной записью.

Отказались:
- от колонок `version` и `updated_*` в таблицах каталога: откат превратился бы в `ALTER TABLE` семи чужих таблиц;
- от `updated_at` как версии: даёт ложные совпадения.

### D6. Единая сборка документа: мини-план из БД
`CatalogEditorStorePort` (транзакция) получает метод `loadRecordPlan(ownerType, ownerId)`. Он возвращает `CatalogPlan` из строк одной записи: сама запись, варианты, цены, испытания, `program_info` или `course_info`, организация. Коды справочников разрешаются JOIN'ами. Документ собирается как `buildSearchDocuments(plan)[0]`.

Тест эквивалентности — интеграционный, на ParadeDB:
1. Записать фикстурный план через `CatalogStore.writePlan` из `price-policy-rag`.
2. Для каждой записи сравнить `loadRecordPlan → buildSearchDocuments` с документом в `search_documents`.

У курса в БД один `source_id`, а `CourseRow.sourceIds` — массив. Мини-план кладёт `[source_id]`. `summary` от `sourceIds` не зависит, и тест эквивалентности это проверяет.

### D7. Транзакция правки и переиндексация
`EditCatalogRecordUseCase` выполняет любую команду одной транзакцией (`CatalogEditorStorePort.inTransaction`):
1. `pg_advisory_xact_lock_shared(hashtext('catalog-load'))`. Правки не блокируют друг друга, но ждут загрузчика, а загрузчик ждёт правок: он держит эксклюзивную блокировку с тем же ключом.
2. Загрузить агрегат по `source_id`: строка записи `FOR UPDATE` плюс версия из `catalog_editor_records`. Нет записи → 404.
3. `applyCatalogEdit(record, command, dictionaries)` — чистая доменная проверка, возвращает изменение.
4. Записать изменение в таблицы каталога. `23505` → `CatalogEditDuplicateError` (409).
5. Поднять версию и отметки (D5). Версия устарела → 409 `CONFLICT`.
6. `loadRecordPlan` → `buildSearchDocuments` → обновить `search_documents`: `summary`, `content_hash`, `embedding = CASE WHEN content_hash <> $new THEN NULL ELSE embedding END`. Документа нет → `INSERT`.
7. После коммита, если хеш изменился, `CatalogEmbeddingQueuePort.enqueueRefresh()`.

Команды — discriminated union `CatalogEditCommand`: `update-record`, `add-offer`, `update-offer`, `remove-offer`, `add-price`, `update-price`, `remove-price`, `add-exam`, `update-exam`, `remove-exam`. Один use case вместо десяти, потому что шаги 1, 2 и 5–7 общие. Доменные проверки — чистые функции в `domain/catalog-edit.ts`.

### D8. Досчёт эмбеддингов — своя очередь, чужой use case
Очередь BullMQ `catalog-editor-embeddings`, задача `refresh-embeddings`:
- постоянный `jobId`, `delay` 5 с, `removeOnComplete`;
- `attempts: 5`, `backoff: exponential 30 с`.

Worker вызывает `ComputeEmbeddingsUseCase` из `price-policy-rag`, собранный в фабрике модуля (D1). Он досчитывает все документы без эмбеддинга текущей модели, повтор ничего не стоит, а гонку с новой правкой закрывает проверка `content_hash` в `saveEmbeddings`. Если батч не досчитан, worker бросает ошибку и задача повторяется. Без `OPENROUTER_API_KEY` задача не ставится, `warn` в лог: поиск работает по BM25, как и в `price-policy-rag`.

Отказались от расчёта в HTTP-запросе: внешний вызов внутри транзакции держит блокировки и делает сохранение зависимым от OpenRouter.

### D9. API и контракт
Контроллер `CatalogEditorController`, префикс `/catalog/editor`. Схемы Zod — `interface/http/catalog-editor.schemas.ts`, ответы — `catalog-editor.responses.ts`, коды ошибок — `interface/catalog-editor-error-status.ts` (`registerErrorStatuses` в `onModuleInit` модуля).

| Метод | Путь | Тело / query |
|---|---|---|
| GET | `/dictionaries` | — |
| GET | `/records` | `kind, q, level, courseKind, organisation, studyFormat, sort, page, pageSize` |
| GET | `/records/:sourceId` | — |
| PATCH | `/records/:sourceId` | `{ version, fields... }` |
| POST | `/records/:sourceId/offers` | `{ version, offer }` |
| PATCH / DELETE | `/records/:sourceId/offers/:offerId` | `{ version, fields }` / `?version=` |
| POST | `/records/:sourceId/offers/:offerId/prices` | `{ version, price }` |
| PATCH / DELETE | `/records/:sourceId/offers/:offerId/prices/:priceId` | `{ version, fields }` / `?version=` |
| POST | `/records/:sourceId/exams` | `{ version, exam }` |
| PATCH / DELETE | `/records/:sourceId/exams/:examId` | `{ version, fields }` / `?version=` |

Изменяющие запросы возвращают запись целиком. Сумма передаётся числом в рублях. В БД это `NUMERIC(12,2)`, адаптер читает её строкой и разбирает Zod-схемой. Список — один SQL с агрегатами по вариантам и ценам, `LEFT JOIN catalog_editor_records`, `count(*) OVER ()` для `total` и `ILIKE` по полям поиска. При ~1000 записях индексы не нужны.

Коды `CATALOG_ID_INVALID` и `CATALOG_RECORD_NOT_FOUND` повторяют коды `price-policy-rag` по смыслу, но объявлены в модуле редактора: собственных ошибок `price-policy-rag` редактор не импортирует.

### D10. Защита загрузчика — единственная точка в `price-policy-rag`
`CatalogStore.writePlan` при `replace`, после эксклюзивной advisory-блокировки и до `TRUNCATE`:
1. Проверяет `to_regclass('catalog_editor_records')`.
2. Если таблица есть, считает в ней строки.
3. Если строки есть и `overwriteEdits` не задан, бросает `CatalogHasManualEditsError(count)`. CLI превращает её в код 2.
4. С `overwriteEdits` очищает `catalog_editor_records` в той же транзакции.

Флаг `--overwrite-edits` разбирается в `scripts/catalog-load/args.ts`, без `--replace` даёт код 1.

Почему загрузчик знает имя таблицы, а не вызывает порт редактора: загрузчик — CLI вне Nest-контекста, а `to_regclass` делает проверку безвредной, когда редактора нет. Откатывать эту правку при удалении редактора не нужно.

### D11. Размещение
```
backend/src/modules/catalog-editor/
  catalog-editor.module.ts, catalog-editor.tokens.ts, catalog-editor.config.ts
  domain/catalog-record.ts, catalog-edit.ts, errors.ts
  domain/ports/catalog-editor-store.port.ts, catalog-editor-query.port.ts,
               catalog-edit-access.port.ts, catalog-embedding-queue.port.ts
  application/use-cases/edit-catalog-record.use-case.ts, list-catalog-records.use-case.ts,
               get-catalog-record.use-case.ts, get-catalog-dictionaries.use-case.ts,
               refresh-catalog-embeddings.use-case.ts
  infrastructure/persistence/catalog-editor-store.ts, catalog-editor-query.ts
  infrastructure/auth/catalog-edit-access.ts
  infrastructure/queue/catalog-embedding.queue.ts, catalog-embeddings.worker.ts,
               catalog-embedding-queue.module.ts
  interface/http/catalog-editor.controller.ts, catalog-editor-page.controller.ts,
               catalog-editor.schemas.ts, catalog-editor.responses.ts
  interface/catalog-editor-error-status.ts
  spec/... (по правилу «Размещение тестов»)
  README.md
backend/static/catalog-editor/...
backend/db/migrations/059_catalog_editor.sql
```

## Risks / Trade-offs

- **[Связность по схеме таблиц каталога]** Редактор пишет SQL к таблицам `price-policy-rag`. → Интеграционные тесты на реальных миграциях. В README модуля указано: изменение схемы каталога требует прогона тестов редактора.
- **[Перезаливка стирает правки]** `--overwrite-edits` осознанно уничтожает ручные правки. → Сообщение называет их число. Перед перезаливкой нужно сделать снимок `catalog:snapshot export`.
- **[UUID вариантов меняются при перезаливке]** Открытая страница держит устаревшие `offerId`. → Отметки очищаются вместе с перезаливкой, версия становится 1, поэтому запрос со старой версией получит 409 с актуальной записью. Если версии совпали случайно, ответом будет 404 на вариант. Таблица перечитывает запись.
- **[Расхождение мини-плана и загрузчика]** → Тест эквивалентности D6 на всём фикстурном каталоге.
- **[Большой `summary`]** Документ длиннее 24 000 символов не получает эмбеддинга. → Так же, как у загрузчика, worker пишет `warn`.
- **[XSS через данные каталога]** → Только `textContent` и экранирующие форматтеры, без `innerHTML` для данных. Проверяется в ревью.
- **[Страница без фреймворка]** → ES-модули с узкой ответственностью. Логику (`api.js`, `commands.js`, `auth.js`) покрываем Vitest'ом в jsdom.

## Migration Plan

1. Деплой: при старте применяется миграция `059`: таблица `catalog_editor_records` и `catalog.edit` у `admin`.
2. Администратор создаёт роль «Редактор каталога» с `catalog.edit` и назначает её отвечающим за ценовую политику.
3. Google-таблицы объявляются архивом, регулярные `catalog:load --replace` прекращаются.
4. Откат (текст — в комментарии миграции и в README модуля):
   1. Убрать `CatalogEditorModule` из `AppModule`, удалить `src/modules/catalog-editor/` и `static/catalog-editor/`.
   2. `DROP TABLE catalog_editor_records; DELETE FROM auth_role_permissions WHERE permission = 'catalog.edit'; DELETE FROM schema_migrations WHERE name = '059';`
   3. По желанию — убрать `catalog.edit` из каталога прав `auth`.

   Ручные правки в данных каталога после отката остаются. Проверка в загрузчике без таблицы не срабатывает.

## Open Questions

- Выдавать ли `catalog.edit` ещё какой-то системной роли, кроме `admin`. Решается назначением ролей после деплоя, на код не влияет.

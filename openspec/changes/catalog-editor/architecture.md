# Architecture: catalog-editor

## Scope
Новый backend-модуль `catalog-editor` (`backend/src/modules/catalog-editor/`, подключается одной строкой в `AppModule`):
- команды правки записи каталога в одной транзакции с переиндексацией;
- чтение для редактора;
- своя очередь досчёта эмбеддингов;
- раздача страницы;
- своя таблица версий и отметок `catalog_editor_records`.

Точечные правки вне модуля:
- `auth`: право `catalog.edit`;
- загрузчик `price-policy-rag`: `--overwrite-edits` и проверка таблицы редактора.

Из `price-policy-rag` модуль только импортирует `buildSearchDocuments`, типы плана, `ComputeEmbeddingsUseCase`, `CatalogStore`, `EmbeddingClient`. Фронтенд — статика в `backend/static/catalog-editor/`. Пути файлов ниже — относительно `backend/src/modules/catalog-editor/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `CatalogRecord` (программа или курс) | new (поверх существующих таблиц `programs`/`courses`) | да | `ownerType`, `ownerId`, `sourceId`, `version`, `fields`, `offers[]`, `exams[]`, `updatedAt`, `updatedBy` | Агрегат правки: запись с вариантами, ценами и испытаниями. Файл: `domain/catalog-record.ts` |
| `CatalogRecordOffer` | new | нет | `id`, `studyFormatCode`, `admissionBaseCode` / `tariff`, `duration`, `hours`, `notes`, `prices[]` | Вариант обучения внутри агрегата. Файл: `domain/catalog-record.ts` |
| `CatalogRecordPrice` | new | нет | `id`, `kind`, `period?`, `amount` | Цена варианта. Файл: `domain/catalog-record.ts` |
| `CatalogRecordExam` | new | нет | `id`, `admissionBaseCode`, `kind`, `text` | Вступительное испытание программы. Файл: `domain/catalog-record.ts` |
| `CatalogEditorRecordMark` | new (таблица `catalog_editor_records`, миграция `059`) | нет (часть агрегата записи) | `ownerType`, `sourceId`, `version`, `updatedAt`, `updatedBy` | Версия и отметка ручной правки записи вне таблиц каталога (D5). Нет строки — версия 1 |
| `CatalogPlan` и строки плана (`ProgramRow` и др.) | existing (`price-policy-rag/domain/catalog-plan.ts`) | — | см. файл | Вход `buildSearchDocuments`. Мини-план одной записи строится из БД (D6) |
| `SearchDocumentDraft` | existing (`price-policy-rag/domain/search-document.ts`) | — | `ownerType`, `ownerId`, `summary`, `contentHash` | Документ поиска |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Запись каталога | `CatalogRecord` | `CatalogRecordOffer`, `CatalogRecordPrice`, `CatalogRecordExam`, `CatalogEditorRecordMark`, `RecordVersion`, `PriceAmount` | Любая правка детей увеличивает версию записи. У программы есть специализация или направление, у курса — название. Варианты уникальны: у программы по форме + основе, у курса по тарифу + форме. Цены варианта уникальны: у программы по периоду + виду, у курса по виду. Испытания уникальны по основе + виду, у курса испытаний нет. Сумма от 0 до 9 999 999 999,99 с шагом 0,01 |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `RecordVersion` | `value: number` | Целое ≥ 1. Сравнивается с ожидаемой версией команды, при несовпадении — конфликт |
| `PriceAmount` | `rubles: number` | Сам проверяет диапазон и не больше двух знаков после запятой. Неизменяем |
| `CatalogEditCommand` | discriminated union: `update-record`, `add-offer`, `update-offer`, `remove-offer`, `add-price`, `update-price`, `remove-price`, `add-exam`, `update-exam`, `remove-exam`, у каждой `expectedVersion` | Неизменяемое описание правки, проверяется доменом до записи. Файл: `domain/catalog-edit.ts` |
| `CatalogEditor` (actor) | `userId` | Кто правит: для проверки права и `updated_by` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `applyCatalogEdit` (функция) | domain | Проверяет команду против текущего `CatalogRecord`: инварианты, принадлежность варианта, цены и испытания записи, допустимые коды. Возвращает `CatalogEditChange` (что вставить, обновить или удалить) или доменную ошибку. Файл: `domain/catalog-edit.ts` |
| `EditCatalogRecordUseCase` | application | Проверка права → транзакция (shared advisory lock, загрузка записи `FOR UPDATE`, проверка версии, `applyCatalogEdit`, запись изменений, рост версии, пересборка документа) → после коммита постановка задачи эмбеддингов. Файл: `application/use-cases/edit-catalog-record.use-case.ts` |
| `ListCatalogRecordsUseCase` | application | Проверка права → страница записей со строками списка. Файл: `application/use-cases/list-catalog-records.use-case.ts` |
| `GetCatalogRecordUseCase` | application | Проверка права → запись целиком. Файл: `application/use-cases/get-catalog-record.use-case.ts` |
| `GetCatalogDictionariesUseCase` | application | Проверка права → справочники и организации. Файл: `application/use-cases/get-catalog-dictionaries.use-case.ts` |
| `RefreshCatalogEmbeddingsJob` | application | Тонкая обёртка над `ComputeEmbeddingsUseCase` из `price-policy-rag` (existing, собирается в фабрике модуля из `CatalogStore` и `EmbeddingClient`). Если батч не досчитан — бросает ошибку для ретрая BullMQ. Файл: `application/use-cases/refresh-catalog-embeddings.use-case.ts` |
| `CatalogEditAccessPort` / `CatalogEditAccess` | domain port / infrastructure | `canEdit(userId)` через `AccessScopeResolver.effective`. Файлы: `domain/ports/catalog-edit-access.port.ts`, `infrastructure/auth/catalog-edit-access.ts` |
| `CatalogEditorStorePort` / `CatalogEditorStore` | domain port / infrastructure | Транзакция и shared lock; загрузка агрегата по `source_id` (строка каталога `FOR UPDATE` + отметка из `catalog_editor_records`); запись `CatalogEditChange` в таблицы каталога; upsert версии и отметки с проверкой ожидаемой версии; `loadRecordPlan`; upsert документа с очисткой эмбеддинга при смене хеша. Перевод `23505` в `CatalogEditDuplicateError`. Файлы: `domain/ports/catalog-editor-store.port.ts`, `infrastructure/persistence/catalog-editor-store.ts` |
| `CatalogEditorQueryPort` / `CatalogEditorQuery` | domain port / infrastructure | Список с фильтрами и пагинацией, справочники, организации. Файлы: `domain/ports/catalog-editor-query.port.ts`, `infrastructure/persistence/catalog-editor-query.ts` |
| `CatalogEmbeddingQueuePort` / `CatalogEmbeddingQueue` + `CatalogEmbeddingsWorker` | domain port / infrastructure | `enqueueRefresh()` с фиксированным `jobId` и задержкой. Worker вызывает `RefreshCatalogEmbeddingsJob`. Файлы: `domain/ports/catalog-embedding-queue.port.ts`, `infrastructure/queue/catalog-embedding.queue.ts`, `catalog-embeddings.worker.ts`, `catalog-embedding-queue.module.ts` |
| `CatalogStore.writePlan` | infrastructure `price-policy-rag` (existing, меняется) | При `replace` под эксклюзивной блокировкой: если есть таблица `catalog_editor_records` (`to_regclass`) и в ней есть строки, то без `overwriteEdits` бросает `CatalogHasManualEditsError`, с ним очищает таблицу. Файлы: `backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-store.ts`, `domain/errors.ts` модуля, `backend/scripts/catalog-load/args.ts`, `cli.ts` |
| `CatalogEditorController` | interface | HTTP API `/catalog/editor/*`, Zod-схемы, response-DTO. Файлы: `interface/http/catalog-editor.controller.ts`, `catalog-editor.schemas.ts`, `catalog-editor.responses.ts` |
| `CatalogEditorPageController` | interface | `GET /catalog-editor`, `GET /catalog-editor/assets/:file` (`@Public`, белый список). Файл: `interface/http/catalog-editor-page.controller.ts` |
| `CatalogEditorModule` | module | DI: порты, адаптеры, фабрика `ComputeEmbeddingsUseCase`, очередь, контроллеры, регистрация кодов ошибок (`interface/catalog-editor-error-status.ts`). Файлы: `catalog-editor.module.ts`, `catalog-editor.tokens.ts`, `catalog-editor.config.ts`; подключение — `backend/src/app.module.ts` |
| Миграция `059_catalog_editor` | db | `catalog_editor_records` и `catalog.edit` у `admin`, откат в комментарии. Файл: `backend/db/migrations/059_catalog_editor.sql` |
| Каталог прав `auth` | domain (existing, меняется) | `catalog.edit` в `PERMISSIONS`, `UNSCOPED_PERMISSIONS`, описании. Файлы: `auth/domain/access/permission.ts`, `permission-catalog.ts` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `applyCatalogEdit` | `record: CatalogRecord, command: CatalogEditCommand, dictionaries: CatalogDictionaryCodes` | `CatalogEditChange` (или throw `CatalogEditValidationError`, `CatalogOfferNotFoundError`, `CatalogPriceNotFoundError`, `CatalogExamNotFoundError`) | Чистая проверка и вычисление изменения |
| `EditCatalogRecordUseCase.execute` | `{ editor: CatalogEditor, sourceId: string, command: CatalogEditCommand }` | `Promise<CatalogRecordView>` | Правка с переиндексацией. 403, 404, 409 `CONFLICT` с актуальной записью, 409 `DUPLICATE` |
| `ListCatalogRecordsUseCase.execute` | `{ editor, query: CatalogRecordListQuery }` | `Promise<CatalogRecordPage>` (`items`, `total`) | Список |
| `GetCatalogRecordUseCase.execute` | `{ editor, sourceId }` | `Promise<CatalogRecordView>` | Запись целиком |
| `GetCatalogDictionariesUseCase.execute` | `{ editor }` | `Promise<CatalogEditorDictionaries>` | Справочники |
| `RefreshCatalogEmbeddingsJob.execute` | `{ model: string }` | `Promise<EmbeddingsSummary>` | Досчёт, ошибка → throw |
| `CatalogEditAccessPort.canEdit` | `userId: string` | `Promise<boolean>` | Право на каждый вызов |
| `CatalogEditorStorePort.inTransaction` | `work: (tx: CatalogEditorTransaction) => Promise<T>` | `Promise<T>` | Транзакция и shared advisory lock `catalog-load` |
| `CatalogEditorTransaction.loadRecordForUpdate` | `sourceId: string` | `Promise<CatalogRecord \| null>` | Агрегат с блокировкой строки записи |
| `CatalogEditorTransaction.applyChange` | `record: CatalogRecord, change: CatalogEditChange` | `Promise<void>` | Запись изменений в таблицы каталога |
| `CatalogEditorTransaction.bumpVersion` | `record: CatalogRecord, expected: RecordVersion, editor: CatalogEditor, at: Date` | `Promise<boolean>` | Upsert `catalog_editor_records`, `false` — версия устарела |
| `CatalogEditorTransaction.loadRecordPlan` | `ownerType, ownerId` | `Promise<CatalogPlan>` | Мини-план записи из БД (D5) |
| `CatalogEditorTransaction.upsertSearchDocument` | `draft: SearchDocumentDraft` | `Promise<{ isContentChanged: boolean }>` | При смене хеша эмбеддинг очищается |
| `CatalogEditorQueryPort.list` | `query: CatalogRecordListQuery` | `Promise<CatalogRecordPage>` | Один SQL с агрегатами и `count(*) OVER ()` |
| `CatalogEditorQueryPort.dictionaries` | — | `Promise<CatalogEditorDictionaries>` | Справочники и организации |
| `CatalogEmbeddingQueuePort.enqueueRefresh` | — | `Promise<void>` | Идемпотентная постановка |
| `CatalogStore.writePlan` (existing, `price-policy-rag`) | `plan, { replace, overwriteEdits, embeddingModel }` | `Promise<WritePlanResult>` | + проверка и очистка `catalog_editor_records` |

---

## Frontend — UI Model

<!--
  Фронтенд — не portal/CC/MH, а статическая страница backend без сборки и фреймворка
  (design.md D1, D2). Паттерны portal (features/, queryOptions, UI Kit React) не применимы.
  Модули — нативные ES-модули в backend/static/catalog-editor/.
-->

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `CatalogEditorPage` | `GET /catalog-editor` | `index.html` + `app.js` (вход ↔ редактор, переключатель «Программы / Курсы») | Единственная страница. Состояния: форма входа, нет доступа, таблица программ, таблица курсов. Файлы: `backend/static/catalog-editor/index.html`, `app.js`, `styles.css` |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `auth` | new | `login(login, password)`, `restoreSession()`, `logout()`, `hasCatalogEdit(me)` | `static/catalog-editor/auth.js` | Вход через `/auth/login`, `/auth/me`, обновление через `/auth/refresh`, токен в памяти |
| `api` | new | `createApiClient({ getToken, refresh })` → `listRecords`, `getRecord`, `patchRecord`, `addOffer`, `updateOffer`, `removeOffer`, `addPrice`, `updatePrice`, `removePrice`, `addExam`, `updateExam`, `removeExam`, `getDictionaries` | `static/catalog-editor/api.js` | fetch с Bearer, один повтор после refresh на 401, разбор ошибок в `{ status, code, fieldErrors, record }` |
| `records-grid` | new | `mountRecordsGrid(el, { kind, api, dictionaries, onConflict })` | `static/catalog-editor/records-grid.js`, `columns.js` | Таблица записей: удалённые пагинация, фильтры, сортировка, правка ячеек, вложенная таблица вариантов и цен, вкладка испытаний программы |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `LoginForm` | `index.html` (разметка) + `app.js` | `onSubmit(login, password)`, `error` | Форма входа, ошибка «Неверный логин или пароль» |
| `NoAccessNotice` | `index.html` + `app.js` | `onLogout` | «Нет доступа к редактору каталога» |
| `Toolbar` | `index.html` + `app.js` | `kind`, `onKindChange`, `onSearch`, фильтры | Переключатель «Программы / Курсы», поиск, фильтры (уровень или вид курса, организация, форма), кнопка выхода |
| `RecordRowDetail` | `records-grid.js` | `record`, `dictionaries`, `onCommand` | Раскрытие строки: таблица вариантов с ценами, кнопки «Добавить вариант», «Добавить цену», удаление; у программы — блок испытаний |
| `SaveStatus` / `Toast` | `app.js` | `state: saving \| saved \| error`, `message` | Статус сохранения, ошибки 400 по полям и 409 «Запись изменена другим пользователем — показана актуальная версия» |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `toCommand(cellEdit)` | `static/catalog-editor/commands.js` | чистая функция | `{ method, path, body }` — команда API из правки ячейки (поле записи, варианта, цены или испытания) с текущей `version` |
| `applyRecordResponse(grid, record)` | `records-grid.js` | функция состояния таблицы | Обновлённая строка и версия, перерисовка детали |

### Паттерны, которые нужно учесть при проектировании
- [ ] Публичный API фичи только через `index.ts` — не применимо (ES-модули, экспорт функций модуля)
- [ ] Запросы к backend через query options factory — не применимо, единый `api.js`
- [x] Ошибки API нормализуются в одном месте — `api.js` (`{ status, code, fieldErrors, record }`)
- [ ] mediator-компонент — не применимо
- [ ] Именованные слоты layout — не применимо
- [x] Разделение начальной загрузки и обновления: фильтры и пагинация не стирают уже отрисованную таблицу (индикатор загрузки Tabulator поверх)
- [x] Цвета и радиусы — CSS-переменные в `styles.css` с теми же именами и значениями, что токены UI Kit (`design/design-kit.lib.pen`)
- [x] Данные из БД выводятся только как текст (`textContent`, форматтеры с экранированием), без `innerHTML`

---

## Diagrams

### 1. Domain Entity Interaction
`CatalogRecord` (корень, `version`) владеет `CatalogRecordOffer` (1..n), каждый из них — `CatalogRecordPrice` (0..n). У программы ещё `CatalogRecordExam` (0..n). `CatalogEditCommand` применяется к записи через `applyCatalogEdit` и даёт `CatalogEditChange`. Запись через мини-план `CatalogPlan` даёт `SearchDocumentDraft`.
Miro link: https://miro.com/app/board/uXjVEP6UhAI=/?moveToWidget=3458764692358977530

### 2. External Modules Interaction
Браузер (страница) → `CatalogEditorPageController` (статика). Браузер → `auth` (`/auth/login`, `/auth/refresh`, `/auth/me`) синхронно. Браузер → `CatalogEditorController` синхронно. `catalog-editor` → `auth.AccessScopeResolver` (право). `catalog-editor` → `price-policy-rag` (импорт `buildSearchDocuments`, `ComputeEmbeddingsUseCase`, `CatalogStore`, `EmbeddingClient`, без Nest-зависимости между модулями). `catalog-editor` → Postgres (таблицы каталога, `search_documents`, своя `catalog_editor_records`). `catalog-editor` → Redis/BullMQ `catalog-editor-embeddings` асинхронно → worker → OpenRouter embeddings → Postgres. CLI `catalog:load` (`price-policy-rag`) → Postgres (эксклюзивная блокировка, проверка `catalog_editor_records`, если таблица есть).
Miro link: https://miro.com/app/board/uXjVEP6UhAI=/?moveToWidget=3458764692358977531

### 3. Layer Interaction — от Controller до Response
`PATCH /catalog/editor/records/:sourceId/offers/:offerId/prices/:priceId` → `ZodValidationPipe` → `CatalogEditorController` → `EditCatalogRecordUseCase`:
1. `CatalogEditAccessPort.canEdit` (нет → 403);
2. `CatalogEditorStorePort.inTransaction`: shared lock → `loadRecordForUpdate` (нет → 404) → `applyCatalogEdit` (400 / 404) → `applyChange` (`23505` → 409 `DUPLICATE`) → `bumpVersion` в `catalog_editor_records` (false → 409 `CONFLICT` + запись) → `loadRecordPlan` → `buildSearchDocuments` → `upsertSearchDocument`;
3. commit → если хеш изменился, `enqueueRefresh`.

Ответ 200 `CatalogRecordView`. Ошибки переводит в статусы `catalog-error-status`.
Miro link: https://miro.com/app/board/uXjVEP6UhAI=/?moveToWidget=3458764692358977532

---

## Confirmation Checklist
- [ ] Названия entity/aggregate/VO согласованы
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы
- [ ] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию
- [ ] Пользователь подтвердил переход к tasks.md

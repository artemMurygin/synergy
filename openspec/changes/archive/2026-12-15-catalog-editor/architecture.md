# Architecture: catalog-editor

## Scope
Два слоя (design.md D1).

1. **Новый модуль `catalog-editor`** (`backend/src/modules/catalog-editor/`, одна строка в `AppModule`):
   - правка, создание и удаление записей, вариантов, цен, испытаний, описаний;
   - организации, проекты «Квалификация», справочники;
   - свои отметки и версии (`catalog_editor_marks`, миграция `060`);
   - очередь пересборки документов и эмбеддингов;
   - раздача страницы.
2. **`price-policy-rag`: справочники из БД** (миграция `059`). Названия и порядок в поисковом документе, группы форм в поиске, коды фильтров агента и коды загрузчика берутся из БД. Плюс защита `--replace`.

Точечно в `auth`: право `catalog.edit`. Фронтенд — статика `backend/static/catalog-editor/`.

Пути ниже — относительно `backend/src/modules/catalog-editor/`, пути `price-policy-rag` — относительно `backend/src/modules/price-policy-rag/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `CatalogRecord` (программа или курс) | new (поверх `programs`/`courses`) | да | `ownerType`, `ownerId`, `sourceId`, `version`, `fields`, `info`, `offers[]`, `exams[]`, `qualificationProjectId`, `mark` | Агрегат правки записи. Файл: `domain/catalog-record.ts` |
| `CatalogRecordOffer` | new | нет | `id`, `studyFormatId`, `admissionBaseId` / `tariff`, `duration`, `hours`, `notes`, `prices[]` | Вариант обучения. Файл: `domain/catalog-record.ts` |
| `CatalogRecordPrice` | new | нет | `id`, `kind`, `period?`, `amount: PriceAmount` | Цена варианта. Файл: `domain/catalog-record.ts` |
| `CatalogRecordExam` | new | нет | `id`, `admissionBaseId`, `kind`, `text` | Вступительное испытание. Файл: `domain/catalog-record.ts` |
| `CatalogRecordInfo` | new (поверх `program_info`/`course_info`) | нет | `id`, `sections: Record<InfoSection, string \| null>` | Описание записи. Файл: `domain/catalog-record.ts` |
| `CatalogOrganisation` | new (поверх `organisation`) | да | `id`, `name`, `notes`, `usage`, `mark` | Организация. Файл: `domain/organisation.ts` |
| `CatalogQualificationProject` | new (поверх `qualification_project`) | да | `id`, `faculty`, `name`, `introSpeech`, `price`, `paymentOptions`, `duration`, `presentation`, `curriculum`, `brief`, `notes`, `usage`, `mark` | Проект «Квалификация». Файл: `domain/qualification-project.ts` |
| `DictionaryEntry` | new (поверх 4 справочников) | да | `dictionary`, `id`, `code`, `name`, `sortOrder`, `groups?`, `usage`, `mark` | Значение справочника. Файл: `domain/dictionary-entry.ts` |
| `EntityMark` | new (таблица `catalog_editor_marks`) | нет | `entityType`, `entityKey`, `version`, `updatedAt`, `updatedBy`, `isDeleted` | Версия и отметка ручной правки любой сущности (D5). Файл: `domain/entity-mark.ts` |
| `CatalogDictionaries` | new (`price-policy-rag/domain/catalog-dictionaries.ts`) | — | по справочнику `{ id, code, name, sortOrder }[]`, `formatGroups` | Справочники из БД для документа, поиска, агента, загрузчика (D12) |
| `CatalogPlan` и строки плана | existing (`price-policy-rag/domain/catalog-plan.ts`) | — | — | Вход `buildSearchDocuments`, мини-план записи (D6) |
| `SearchDocumentDraft` | existing (`price-policy-rag/domain/search-document.ts`) | — | `summary`, `contentHash` | Документ поиска |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Запись каталога | `CatalogRecord` | `CatalogRecordOffer`, `CatalogRecordPrice`, `CatalogRecordExam`, `CatalogRecordInfo`, `EntityMark`, `RecordVersion`, `PriceAmount` | Любая правка детей или описания поднимает версию записи. У программы есть специализация или направление, у курса — название. Варианты уникальны: программы по форме + основе, курса по тарифу + форме. Цены уникальны: программы по периоду + виду, курса по виду. Испытания уникальны по основе + виду и бывают только у программ. Сумма от 0 до 9 999 999 999,99 с шагом 0,01. Раздел описания не длиннее 50 000 символов |
| Организация | `CatalogOrganisation` | `EntityMark` | Название непустое, уникально без учёта регистра. Удалить можно только без ссылок |
| Проект «Квалификация» | `CatalogQualificationProject` | `EntityMark`, `PriceAmount` | Название обязательно. Пара «факультет + название» уникальна. Удалить можно только без привязанных программ |
| Значение справочника | `DictionaryEntry` | `EntityMark`, `DictionaryCode`, `FormatGroupSet` | Код непустой, ≤ 64 символов, уникален в справочнике. Название непустое. Группы — только у форм обучения и только из четырёх. Удалить можно только без ссылок |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `RecordVersion` | `value: number` | Целое ≥ 1, сравнивается с ожидаемой версией команды |
| `PriceAmount` | `rubles: number` | Диапазон и два знака после запятой |
| `DictionaryCode` | `value: string` | Обрезка, длина, непустота |
| `FormatGroupSet` | `groups: readonly FormatGroup[]` | Подмножество четырёх групп без повторов |
| `CatalogEditCommand` | discriminated union: `update-record`, `add-offer`, `update-offer`, `remove-offer`, `add-price`, `update-price`, `remove-price`, `add-exam`, `update-exam`, `remove-exam`, у каждой `expectedVersion` | Описание правки записи. Файл: `domain/catalog-edit.ts` |
| `ReferenceCommand` | union для организаций, проектов, справочников: `create`, `update`, `delete` с `expectedVersion` | Описание правки сущностей-справочников. Файлы: `domain/organisation.ts`, `qualification-project.ts`, `dictionary-entry.ts` |
| `CatalogEditor` (actor) | `userId` | Кто правит |
| `EditImpact` | `programs`, `courses` | Сколько записей затронет правка |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `applyCatalogEdit` | domain | Проверяет команду против `CatalogRecord` и справочников, возвращает `CatalogEditChange` или доменную ошибку. Файл: `domain/catalog-edit.ts` |
| `validateOrganisation`, `validateQualificationProject`, `validateDictionaryEntry` | domain | Инварианты сущностей-справочников. Файлы: `domain/organisation.ts`, `qualification-project.ts`, `dictionary-entry.ts` |
| `nextSourceId` | domain | `ПРГ-0581` → `ПРГ-0582`. Файл: `domain/catalog-record.ts` |
| `EditCatalogRecordUseCase` | application | Правка записи в транзакции с пересборкой документа (D7). Файл: `application/use-cases/edit-catalog-record.use-case.ts` |
| `CreateCatalogRecordUseCase` | application | Создание с `source_id` под блокировкой, документ, отметка (D14). Файл: `application/use-cases/create-catalog-record.use-case.ts` |
| `DeleteCatalogRecordUseCase` | application | Удаление записи со всеми детьми и документом (D14). Файл: `application/use-cases/delete-catalog-record.use-case.ts` |
| `ListCatalogRecordsUseCase`, `GetCatalogRecordUseCase` | application | Список и запись целиком. Файлы: `application/use-cases/list-catalog-records.use-case.ts`, `get-catalog-record.use-case.ts` |
| `ManageOrganisationsUseCase` | application | Список, создание, переименование, удаление, постановка пересборки (D15). Файл: `application/use-cases/manage-organisations.use-case.ts` |
| `ManageQualificationProjectsUseCase` | application | То же для проектов. Файл: `application/use-cases/manage-qualification-projects.use-case.ts` |
| `ManageDictionariesUseCase` | application | Добавление, смена кода, названия, порядка и групп, удаление, постановка пересборки. Файл: `application/use-cases/manage-dictionaries.use-case.ts` |
| `GetCatalogDictionariesUseCase` | application | Справочники с `usageCount`, организации, перечисления. Файл: `application/use-cases/get-catalog-dictionaries.use-case.ts` |
| `GetEditImpactUseCase` | application | Сколько записей затронет правка. Файл: `application/use-cases/get-edit-impact.use-case.ts` |
| `RebuildSearchDocumentsUseCase` | application | Пересборка документов записей сущности партиями (D13). Файл: `application/use-cases/rebuild-search-documents.use-case.ts` |
| `RefreshCatalogEmbeddingsUseCase` | application | Обёртка над `ComputeEmbeddingsUseCase` (existing), ошибка батча → throw. Файл: `application/use-cases/refresh-catalog-embeddings.use-case.ts` |
| `CatalogEditAccessPort` / `CatalogEditAccess` | port / infrastructure | `canEdit(userId)`. Файлы: `domain/ports/catalog-edit-access.port.ts`, `infrastructure/auth/catalog-edit-access.ts` |
| `CatalogEditorStorePort` / `CatalogEditorStore` | port / infrastructure | Транзакции записей: shared lock, агрегат `FOR UPDATE`, запись изменений, создание и удаление, `loadRecordPlan`, upsert документа, отметки и версии. Файлы: `domain/ports/catalog-editor-store.port.ts`, `infrastructure/persistence/catalog-editor-store.ts` |
| `CatalogReferenceStorePort` / `CatalogReferenceStore` | port / infrastructure | Транзакции организаций, проектов, справочников: `FOR UPDATE`, подсчёт ссылок, запись, отметки. Файлы: `domain/ports/catalog-reference-store.port.ts`, `infrastructure/persistence/catalog-reference-store.ts` |
| `CatalogEditorQueryPort` / `CatalogEditorQuery` | port / infrastructure | Список записей, списки организаций и проектов с числом ссылок, справочники с `usageCount`, `impact`, `source_id` записей сущности. Файлы: `domain/ports/catalog-editor-query.port.ts`, `infrastructure/persistence/catalog-editor-query.ts` |
| `CatalogEditorQueuePort` / `CatalogEditorQueue` + `CatalogEditorWorker` | port / infrastructure | `enqueueEmbeddings()`, `enqueueRebuild(entityType, entityId)`. Worker вызывает два use case. Файлы: `domain/ports/catalog-editor-queue.port.ts`, `infrastructure/queue/catalog-editor.queue.ts`, `catalog-editor.worker.ts`, `catalog-editor-queue.module.ts` |
| `CatalogRecordsController` | interface | `/catalog/editor/records/**`. Файлы: `interface/http/catalog-records.controller.ts`, `catalog-records.schemas.ts`, `catalog-records.responses.ts` |
| `CatalogReferenceController` | interface | `/catalog/editor/organisations`, `/qualification-projects`, `/dictionaries`, `/impact`. Файлы: `interface/http/catalog-reference.controller.ts`, `catalog-reference.schemas.ts`, `catalog-reference.responses.ts` |
| `CatalogEditorPageController` | interface | `GET /catalog-editor`, `/catalog-editor/assets/:file`. Файл: `interface/http/catalog-editor-page.controller.ts` |
| `CatalogEditorModule` | module | DI, фабрики `ComputeEmbeddingsUseCase` и `CatalogDictionaryReader`, регистрация ошибок. Файлы: `catalog-editor.module.ts`, `catalog-editor.tokens.ts`, `catalog-editor.config.ts`, `interface/catalog-editor-error-status.ts`; подключение — `backend/src/app.module.ts` |
| Миграция `060_catalog_editor` | db | `catalog_editor_marks`, `catalog.edit` у `admin`. Файл: `backend/db/migrations/060_catalog_editor.sql` |
| `CatalogDictionaryReaderPort` / `CatalogDictionaryReader` | `price-policy-rag` port / infrastructure (new) | Справочники и группы одним запросом, кеш TTL, `readFresh(tx)`. Файлы: `price-policy-rag/domain/ports/catalog-dictionary-reader.port.ts`, `price-policy-rag/infrastructure/persistence/catalog-dictionary-reader.ts` |
| Справочники seed | `price-policy-rag` domain (меняется) | `CATALOG_DICTIONARY_CODES` и названия seed для `--dry-run` и теста миграции. Файл: `price-policy-rag/domain/catalog-dictionary-seed.ts` (бывший `catalog-dictionary-codes.ts`) |
| `buildSearchDocuments` | `price-policy-rag` domain (меняется) | Принимает `CatalogDictionaries`, удаляются `*_NAMES`, `FORMAT_ORDER`, `BASE_ORDER`. Файл: `price-policy-rag/domain/search-document.ts` |
| Группы форм в поиске | `price-policy-rag` (меняется) | `formatGroups` из ридера в SQL и `shortFormats`, удаляются `FORMAT_GROUPS`, `UNGROUPED_FORMATS`. Файлы: `price-policy-rag/domain/search/format-groups.ts`, `short-formats.ts`, `infrastructure/persistence/catalog-search-sql.ts`, `catalog-search-query.ts` |
| Фильтры агента | `price-policy-rag` (меняется) | `level`, `admission_base`, `course_kind` — строки, проверка по кодам ридера в use case. Файлы: `price-policy-rag/interface/agent/catalog-tool-schemas.ts`, `application/use-cases/search-catalog.use-case.ts` |
| Нормализация и проверка загрузчика | `price-policy-rag` (меняется) | Коды параметром. Файлы: `price-policy-rag/domain/normalization/dictionary-values.ts`, `application/validate-catalog-plan.ts`, `application/build-catalog-plan.ts`, `application/use-cases/load-catalog.use-case.ts`, `backend/scripts/catalog-load/cli.ts` |
| `CatalogStore.writePlan` | `price-policy-rag` infrastructure (меняется) | Проверка `catalog_editor_marks` и `--overwrite-edits` (D10). Файлы: `price-policy-rag/infrastructure/persistence/catalog-store.ts`, `domain/errors.ts`, `backend/scripts/catalog-load/args.ts`, `cli.ts` |
| Миграция `059_catalog_dictionaries_editable` | db | `sort_order`, `study_format_groups`, выравнивание названий. Файл: `backend/db/migrations/059_catalog_dictionaries_editable.sql` |
| Каталог прав `auth` | domain (меняется) | `catalog.edit`. Файлы: `backend/src/modules/auth/domain/access/permission.ts`, `permission-catalog.ts` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `applyCatalogEdit` | `record: CatalogRecord, command: CatalogEditCommand, dictionaries: CatalogDictionaries` | `CatalogEditChange` | Чистая проверка |
| `nextSourceId` | `kind: 'program' \| 'course', maxSourceId: string \| null` | `string` | Следующий `source_id` |
| `EditCatalogRecordUseCase.execute` | `{ editor, sourceId, command }` | `Promise<CatalogRecordView>` | 403, 404, 400, 409 |
| `CreateCatalogRecordUseCase.execute` | `{ editor, kind, fields, info? }` | `Promise<CatalogRecordView>` | 201 |
| `DeleteCatalogRecordUseCase.execute` | `{ editor, sourceId, expectedVersion }` | `Promise<void>` | 204, 409 |
| `ListCatalogRecordsUseCase.execute` | `{ editor, query: CatalogRecordListQuery }` | `Promise<CatalogRecordPage>` | Список |
| `GetCatalogRecordUseCase.execute` | `{ editor, sourceId }` | `Promise<CatalogRecordView>` | Запись целиком |
| `ManageOrganisationsUseCase.list` / `.apply` | `{ editor }` / `{ editor, command: ReferenceCommand<OrganisationFields> }` | `Promise<OrganisationView[]>` / `Promise<OrganisationView \| null>` | `null` — удалено |
| `ManageQualificationProjectsUseCase.list` / `.apply` | аналогично | аналогично | — |
| `ManageDictionariesUseCase.apply` | `{ editor, dictionary: DictionaryName, command: ReferenceCommand<DictionaryEntryFields> }` | `Promise<DictionaryEntryView \| null>` | Справочники |
| `GetCatalogDictionariesUseCase.execute` | `{ editor }` | `Promise<CatalogEditorDictionaries>` | Справочники с `usageCount` |
| `GetEditImpactUseCase.execute` | `{ editor, entity: ImpactEntity, id }` | `Promise<EditImpact>` | Затронутые записи |
| `RebuildSearchDocumentsUseCase.execute` | `{ entityType, entityId }` | `Promise<{ rebuilt: number; changed: number }>` | Партии по 50 |
| `RefreshCatalogEmbeddingsUseCase.execute` | `{ model }` | `Promise<EmbeddingsSummary>` | Досчёт |
| `CatalogEditAccessPort.canEdit` | `userId` | `Promise<boolean>` | Право |
| `CatalogEditorStorePort.inTransaction` | `work: (tx: CatalogEditorTransaction) => Promise<T>` | `Promise<T>` | Транзакция и shared lock |
| `CatalogEditorTransaction.loadRecordForUpdate` | `sourceId` | `Promise<CatalogRecord \| null>` | Агрегат с отметкой |
| `CatalogEditorTransaction.applyChange` | `record, change` | `Promise<void>` | Запись изменений |
| `CatalogEditorTransaction.insertRecord` / `deleteRecord` | `kind, fields, info` / `record` | `Promise<CatalogRecord>` / `Promise<void>` | Создание и удаление |
| `CatalogEditorTransaction.maxSourceId` | `kind` | `Promise<string \| null>` | Под блокировкой `source-id` |
| `CatalogEditorTransaction.bumpMark` | `entityType, entityKey, expected: RecordVersion, editor, at, isDeleted?` | `Promise<boolean>` | Upsert отметки, `false` — устарела |
| `CatalogEditorTransaction.readDictionaries` | — | `Promise<CatalogDictionaries>` | Через `CatalogDictionaryReader.readFresh` |
| `CatalogEditorTransaction.loadRecordPlan` | `ownerType, ownerId` | `Promise<CatalogPlan>` | Мини-план |
| `CatalogEditorTransaction.upsertSearchDocument` | `draft` | `Promise<{ isContentChanged: boolean }>` | Документ |
| `CatalogReferenceStorePort.inTransaction` | `work: (tx: CatalogReferenceTransaction) => Promise<T>` | `Promise<T>` | Сущности-справочники |
| `CatalogReferenceTransaction.lockOrganisation` / `lockProject` / `lockDictionaryEntry` | `id` (+ `dictionary`) | `Promise<… \| null>` | `FOR UPDATE` с отметкой и `usage` |
| `CatalogReferenceTransaction.saveOrganisation` / `saveProject` / `saveDictionaryEntry` | сущность | `Promise<…>` | Insert или update |
| `CatalogReferenceTransaction.deleteOrganisation` / `deleteProject` / `deleteDictionaryEntry` | `id` | `Promise<void>` | Только без ссылок |
| `CatalogEditorQueryPort.list` | `query` | `Promise<CatalogRecordPage>` | Список записей |
| `CatalogEditorQueryPort.organisations` / `qualificationProjects` / `dictionaries` | — | `Promise<…[]>` | С числом ссылок |
| `CatalogEditorQueryPort.impact` | `entity, id` | `Promise<EditImpact>` | Подсчёт |
| `CatalogEditorQueryPort.sourceIdsUsing` | `entity, id` | `Promise<string[]>` | Для пересборки |
| `CatalogEditorQueuePort.enqueueEmbeddings` / `enqueueRebuild` | — / `entityType, entityId` | `Promise<void>` | Идемпотентно |
| `CatalogDictionaryReaderPort.read` / `readFresh` | — / `connection` | `Promise<CatalogDictionaries>` | Кеш TTL / без кеша |
| `buildSearchDocuments` (меняется) | `plan, dictionaries` | `SearchDocumentDraft[]` | Названия и порядок из БД |
| `shortFormats` (меняется) | `formats, formatGroups` | `string[]` | Группы из БД |
| `mapProgramLevel` / `mapCourseKind` / `mapCourseFormat` (меняются) | `raw, codes` | `DictionaryMatch \| null` | Коды параметром |
| `CatalogStore.writePlan` (меняется) | `plan, { replace, overwriteEdits, embeddingModel }` | `Promise<WritePlanResult>` | + проверка отметок |

---

## Frontend — UI Model

<!--
  Статическая страница backend без сборки и фреймворка (design.md D2, D16).
  Паттерны portal не применимы. Модули — нативные ES-модули в backend/static/catalog-editor/.
-->

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `CatalogEditorPage` | `GET /catalog-editor` | `index.html` + `app.js`: вход ↔ нет доступа ↔ разделы | Единственная страница. Разделы: «Программы», «Курсы», «Организации», «Квалификация», «Справочники». Файлы: `backend/static/catalog-editor/index.html`, `app.js`, `styles.css` |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `auth` | new | `login`, `restoreSession`, `logout`, `hasCatalogEdit(me)` | `static/catalog-editor/auth.js` | Вход, refresh, токен в памяти |
| `api` | new | `createApiClient({ getToken, refresh })` → методы всех эндпоинтов D9 | `static/catalog-editor/api.js` | fetch с Bearer, повтор после refresh, разбор ошибок в `{ status, code, fieldErrors, entity }` |
| `commands` | new | `toRecordCommand(edit)`, `toReferenceCommand(edit)` | `static/catalog-editor/commands.js` | Правка ячейки → `{ method, path, body }` с версией |
| `records-grid` | new | `mountRecordsGrid(el, { kind, api, dictionaries })` | `records-grid.js`, `columns.js` | Таблица записей, раскрытая строка с вкладками «Поля и цены» и «Описание», создание и удаление |
| `organisations-grid` | new | `mountOrganisationsGrid(el, { api })` | `organisations-grid.js` | Таблица организаций с числом ссылок |
| `qualification-grid` | new | `mountQualificationGrid(el, { api })` | `qualification-grid.js` | Таблица проектов «Квалификация» |
| `dictionaries-grid` | new | `mountDictionariesGrid(el, { api })` | `dictionaries-grid.js` | Четыре справочника вкладками, группы форм, порядок «выше / ниже» |
| `dialogs` | new | `confirm({ title, body, action })`, `openCreateRecord(kind)`, `confirmImpact(impact)` | `dialogs.js` | Подтверждения удаления и массовой правки, создание записи |

### UI-компоненты (page-local и shared)
| Component | Расположение | Props (основные) | Назначение |
|---|---|---|---|
| `LoginForm` | `index.html` + `app.js` | `onSubmit`, `error` | Вход |
| `NoAccessNotice` | `index.html` + `app.js` | `onLogout` | Нет доступа |
| `SectionTabs` | `index.html` + `app.js` | `active`, `onChange`, счётчики | Пять разделов в шапке |
| `Toolbar` | `app.js` | `onSearch`, фильтры, `primaryAction` | Поиск, фильтры, «Новая программа» / «Добавить» |
| `RecordRowDetail` | `records-grid.js` | `record`, `dictionaries`, `tab` | Вкладки «Поля и цены» и «Описание» |
| `CreateRecordDialog` | `dialogs.js` | `kind`, `dictionaries` | Обязательные поля новой записи |
| `ConfirmDialog` | `dialogs.js` | `title`, `body`, `danger` | Удаление и массовая правка |
| `SaveStatus` / `Toast` | `app.js` | `state`, `message` | Сохранено, ошибки 400 и 409 |

### Hooks (model)
| Hook | Расположение | Тип | Возвращает |
|---|---|---|---|
| `toRecordCommand(cellEdit)` | `commands.js` | чистая функция | Команда API записи |
| `toReferenceCommand(edit)` | `commands.js` | чистая функция | Команда API сущности-справочника |
| `applyEntityResponse(grid, entity)` | `*-grid.js` | функция состояния таблицы | Обновлённая строка и версия |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API через `index.ts` — не применимо
- [x] query options factory — не применимо, единый `api.js`
- [x] Ошибки API нормализуются в одном месте — `api.js`
- [x] mediator — не применимо
- [x] Именованные слоты — не применимо
- [x] Фильтры и пагинация не стирают отрисованную таблицу
- [x] Цвета и радиусы — CSS-переменные с именами и значениями токенов `design-kit.lib.pen`
- [x] Данные из БД только как текст, без `innerHTML`

---

## Diagrams

### 1. Domain Entity Interaction
Агрегаты:
- `CatalogRecord` (корень с `EntityMark`) владеет `CatalogRecordOffer` (0..n) → `CatalogRecordPrice` (0..n), `CatalogRecordExam` (0..n, только программа) и `CatalogRecordInfo` (0..1);
- `CatalogRecord` ссылается на `CatalogOrganisation`, `CatalogQualificationProject` и значения `DictionaryEntry` (уровень, вид курса, формы и основы вариантов);
- `CatalogOrganisation`, `CatalogQualificationProject` и `DictionaryEntry` — свои корни со своей `EntityMark`.

Сборка документа: `CatalogDictionaries` строятся из `DictionaryEntry`, затем `CatalogRecord` → `CatalogPlan` + `CatalogDictionaries` → `SearchDocumentDraft`.

Miro link: https://miro.com/app/board/uXjVEP6UhAI=/?moveToWidget=3458764692358977530

### 2. External Modules Interaction
- **Браузер** → `CatalogEditorPageController` (статика), `auth` (login, refresh, me), контроллеры `CatalogRecordsController` и `CatalogReferenceController` редактора.
- **`catalog-editor`:**
  - → `auth.AccessScopeResolver` (право);
  - → `price-policy-rag`: импорт `buildSearchDocuments`, `CatalogDictionaryReader`, `ComputeEmbeddingsUseCase`, `CatalogStore`, `EmbeddingClient`;
  - → Postgres: таблицы каталога, справочники, `search_documents`, `catalog_editor_marks`;
  - → Redis/BullMQ `catalog-editor` (`rebuild-documents`, `refresh-embeddings`) → worker → OpenRouter → Postgres.
- **`price-policy-rag`** (поиск, агент, детали) → `CatalogDictionaryReader` (кеш 30 с) → Postgres.
- **CLI `catalog:load`** → справочники из БД → Postgres (эксклюзивная блокировка, проверка `catalog_editor_marks`).

Miro link: https://miro.com/app/board/uXjVEP6UhAI=/?moveToWidget=3458764692358977531

### 3. Layer Interaction — от Controller до Response
- **Правка цены:** `PATCH .../prices/:priceId` → `ZodValidationPipe` → `CatalogRecordsController` → `EditCatalogRecordUseCase`:
  1. `canEdit` (403);
  2. `inTransaction`: shared lock → `loadRecordForUpdate` (404) → `readDictionaries` → `applyCatalogEdit` (400 / 404) → `applyChange` (`23505` → 409 `DUPLICATE`) → `bumpMark` (409 `CONFLICT` + запись) → `loadRecordPlan` → `buildSearchDocuments` → `upsertSearchDocument`;
  3. commit → `enqueueEmbeddings` при смене хеша → 200.
- **Переименование значения справочника:** `PATCH /dictionaries/study-formats/:id` → `ManageDictionariesUseCase`: `canEdit` → транзакция (`lockDictionaryEntry`, версия, `validateDictionaryEntry`, `saveDictionaryEntry`, `bumpMark`) → commit → `enqueueRebuild` → 200. Worker: `RebuildSearchDocumentsUseCase` партиями → `enqueueEmbeddings`.

Miro link: https://miro.com/app/board/uXjVEP6UhAI=/?moveToWidget=3458764692358977532

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

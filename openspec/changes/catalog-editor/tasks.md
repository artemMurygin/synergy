# Tasks: catalog-editor

Сокращения:
- `ppr/` = `backend/src/modules/price-policy-rag/`, `ce/` = `backend/src/modules/catalog-editor/`, `static/` = `backend/static/catalog-editor/`.

Общие правила:
- код по `.claude/rules/code-style.md`: без `as`, `any` и лишних комментариев, Zod на границах;
- новые тесты только в `spec/` модуля, с повторением структуры модуля;
- DB-тесты запускаются с `PROGRAMS_ETL_TEST_ADMIN_URL` (ParadeDB, порт 5433, `backend/CLAUDE.md`), без переменной пропускаются;
- решения — design.md (D1–D16), макеты — `design/catalog-editor.pen`.

## 1. price-policy-rag: справочники из БД — миграция и ридер
> track: backend
> depends: —
> specs: programs-catalog-core → «Справочники каталога с начальными значениями»
> arch: Entities/CatalogDictionaries; Services/CatalogDictionaryReaderPort / CatalogDictionaryReader; Services/Справочники seed; Services/Миграция `059_catalog_dictionaries_editable`; Method Signatures/CatalogDictionaryReaderPort.read / readFresh
> files: backend/db/migrations/059_catalog_dictionaries_editable.sql; backend/src/modules/price-policy-rag/domain/catalog-dictionaries.ts; backend/src/modules/price-policy-rag/domain/catalog-dictionary-seed.ts; backend/src/modules/price-policy-rag/domain/catalog-dictionary-codes.ts; backend/src/modules/price-policy-rag/domain/ports/catalog-dictionary-reader.port.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-dictionary-reader.ts; backend/src/modules/price-policy-rag/price-policy-rag.config.ts; backend/src/modules/price-policy-rag/spec/**
> frames: —

- [x] 1.1 TDD (DB): миграция `059_catalog_dictionaries_editable.sql` (D12):
  - `sort_order INTEGER NOT NULL DEFAULT 0` у `program_levels`, `study_formats`, `admission_bases`, `course_kinds`, заполненный по порядку констант `*_NAMES` из `ppr/domain/search-document.ts`;
  - таблица `study_format_groups(study_format_id, group_code)` с `CHECK` на 4 группы, `ON DELETE CASCADE`, заполненная по текущему `FORMAT_GROUPS`;
  - выравнивание `name` справочников со значениями `*_NAMES`;
  - текст отката в комментарии.

  Тесты (`ppr/spec/migrations/059-catalog-dictionaries-editable.spec.ts`):
  - `distance` ∈ `distance`, `pvo_full` ∈ `offline` и `evening_weekend`, `tf` без групп;
  - порядок форм совпадает с прежним `FORMAT_ORDER`;
  - названия БД равны `*_NAMES`;
  - повторный запуск мигратора ничего не меняет.

  Готово, когда тесты green.
- [x] 1.2 TDD: доменный тип `CatalogDictionaries` (`ppr/domain/catalog-dictionaries.ts`):
  - справочники `{ id, code, name, sortOrder }[]`, у форм `groups`;
  - производные `codes`, `nameByCode`, `orderByCode`, `formatGroups: Record<FormatGroup, string[]>`;
  - фабрика `catalogDictionariesFromSeed()` из `ppr/domain/catalog-dictionary-seed.ts`.

  `catalog-dictionary-seed.ts` — бывший `catalog-dictionary-codes.ts` плюс названия и группы seed. Импорты переводятся, старый файл удаляется.

  Тесты (`ppr/spec/domain/catalog-dictionaries.spec.ts`): производные, форма в двух группах, seed-фабрика совпадает с SQL `048` и `059` (сверка файла миграции, как в прежнем тесте кодов).

  Готово, когда тесты green и typecheck проходит.
- [x] 1.3 TDD (DB): `CatalogDictionaryReaderPort` и адаптер `CatalogDictionaryReader`:
  - один запрос на четыре справочника с группами, разбор Zod;
  - `read()` с кешем в памяти на `dictionaryCacheTtlMs` (30 000 в `ppr/price-policy-rag.config.ts`);
  - `readFresh(connection)` без кеша.

  Тесты (`ppr/spec/infrastructure/persistence/catalog-dictionary-reader.spec.ts`):
  - чтение после миграций;
  - кеш: второй `read()` в пределах TTL не ходит в БД, после TTL ходит (часы через параметр);
  - `readFresh` видит изменение сразу.

  Готово, когда тесты green и typecheck проходит.

## 2. price-policy-rag: документ и загрузчик на справочниках из БД
> track: backend
> depends: 1
> specs: programs-catalog-load → «Поисковые документы»; programs-catalog-load → «Нормализация значений»; programs-catalog-load → «Валидация перед записью»
> arch: Services/buildSearchDocuments; Services/Нормализация и проверка загрузчика; Method Signatures/buildSearchDocuments (меняется); Method Signatures/mapProgramLevel / mapCourseKind / mapCourseFormat (меняются)
> files: backend/src/modules/price-policy-rag/domain/search-document.ts; backend/src/modules/price-policy-rag/domain/normalization/dictionary-values.ts; backend/src/modules/price-policy-rag/application/build-catalog-plan.ts; backend/src/modules/price-policy-rag/application/build-cards.ts; backend/src/modules/price-policy-rag/application/map-programs.ts; backend/src/modules/price-policy-rag/application/map-courses.ts; backend/src/modules/price-policy-rag/application/validate-catalog-plan.ts; backend/src/modules/price-policy-rag/application/use-cases/load-catalog.use-case.ts; backend/scripts/catalog-load/cli.ts; backend/src/modules/price-policy-rag/spec/**
> frames: —

- [x] 2.1 TDD: `buildSearchDocuments(plan, dictionaries)` берёт названия уровня, вида курса, формы и основы и порядок вариантов из `CatalogDictionaries`. Удаляются `PROGRAM_LEVEL_NAMES`, `ADMISSION_BASE_NAMES`, `STUDY_FORMAT_NAMES`, `COURSE_KIND_NAMES`, `FORMAT_ORDER`, `BASE_ORDER`. `TARIFF_NAMES` остаётся.

  Тесты (`ppr/spec/domain/search-document.spec.ts`, перенос прежних):
  - при seed-справочниках `summary` и `content_hash` фикстур совпадают с прежними (снимок значений до правки);
  - переименованная форма даёт новое название;
  - изменённый `sortOrder` меняет порядок вариантов.

  Все вызовы `buildSearchDocuments` переведены. Готово, когда тесты green и typecheck проходит.
- [x] 2.2 TDD: нормализация и проверка по кодам параметром:
  - `mapProgramLevel(raw, codes)`, `mapCourseKind(raw, codes)` (алиас `МВА`→`MBA`, только если `MBA` есть в кодах);
  - таблица форм курсов даёт код, только если он есть в `codes`, иначе `unknown`;
  - `validateCatalogPlan(plan, dictionaries)` проверяет коды по справочникам.

  Тесты (`ppr/spec/domain/normalization/dictionary-values.spec.ts`, `ppr/spec/application/validate-catalog-plan.spec.ts`):
  - код `БАК` переименован в `BAC` → «БАК» неизвестен;
  - новый вид `интенсив` распознаётся;
  - форма из таблицы `field-mapping`, удалённая из справочника, → `unknown`.

  Готово, когда тесты green и typecheck проходит.
- [x] 2.3 TDD: `LoadCatalogUseCase` получает `CatalogDictionaries` входом и передаёт их в разбор, план, проверку и документы. CLI `scripts/catalog-load/cli.ts`: в режимах `load`/`replace` читает `CatalogDictionaryReader.readFresh` до разбора, при `--dry-run` использует `catalogDictionariesFromSeed()`.

  Тесты (`ppr/spec/application/use-cases/load-catalog.use-case.spec.ts`, `backend/scripts/catalog-load/cli.spec.ts`):
  - справочники из входа попадают в документы;
  - `--dry-run` не обращается к БД.

  Прежние тесты загрузчика green, включая `load-catalog.integration.spec.ts`. Готово, когда тесты green и typecheck проходит.

## 3. price-policy-rag: группы форм и фильтры агента из БД
> track: backend
> depends: 1
> specs: programs-catalog-search → «Фильтры поиска»
> arch: Services/Группы форм в поиске; Services/Фильтры агента; Method Signatures/shortFormats (меняется)
> files: backend/src/modules/price-policy-rag/domain/search/format-groups.ts; backend/src/modules/price-policy-rag/domain/search/short-formats.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search-sql.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search-query.ts; backend/src/modules/price-policy-rag/interface/agent/catalog-tool-schemas.ts; backend/src/modules/price-policy-rag/application/use-cases/search-catalog.use-case.ts; backend/src/modules/price-policy-rag/price-policy-rag.module.ts; backend/src/modules/price-policy-rag/README.md; backend/src/modules/price-policy-rag/spec/**
> frames: —

- [x] 3.1 TDD: `shortFormats(formats, formatGroups)` и SQL поиска (`catalog-search-sql.ts`, фасеты в `catalog-search-query.ts`) берут состав групп из `formatGroups`. Удаляются `FORMAT_GROUPS` и `UNGROUPED_FORMATS`, `FORMAT_GROUP_CODES` и `FORMAT_GROUP_LABELS` остаются.

  Тесты (`ppr/spec/domain/search/short-formats.spec.ts`, `ppr/spec/infrastructure/persistence/catalog-search-query.spec.ts` (DB)):
  - форма, добавленная в группу `distance` в БД, находится по `format_group=["distance"]`;
  - прежние кейсы фильтров green.

  Готово, когда тесты green и typecheck проходит.
- [x] 3.2 TDD: в `catalog-tool-schemas.ts` фильтры `level`, `admission_base`, `course_kind` становятся строками (`z.array(z.string().trim().min(1))`). `SearchCatalogUseCase` проверяет их по `CatalogDictionaryReaderPort.read()` и отвечает прежней ошибкой с перечнем допустимых значений. В описании инструмента — примеры значений.

  Тесты (`ppr/spec/application/use-cases/search-catalog.use-case.spec.ts`, `ppr/spec/interface/agent/catalog-tool-schemas.spec.ts`):
  - неизвестный `level` → ошибка с перечнем;
  - новый вид курса из справочника-дубля принимается;
  - прежние кейсы схем green.

  Готово, когда тесты green и typecheck проходит.
- [x] 3.3 Провайдер `CatalogDictionaryReaderPort` в `PricePolicyRagModule` (фабрика от `PG_POOL` и конфига), передача в поиск. Обновить `ppr/README.md`: справочники и группы из БД, TTL. Без тестов: DI и документация, поведение покрыто 3.1–3.2. Готово, когда `npx vitest run src/modules/price-policy-rag` и typecheck green.

## 4. auth и миграция редактора
> track: backend
> depends: —
> specs: access-control → «Каталог прав»; programs-catalog-editor → «Отметка ручной правки»
> arch: Services/Каталог прав `auth`; Services/Миграция `060_catalog_editor`; Entities/EntityMark
> files: backend/src/modules/auth/domain/access/permission.ts; backend/src/modules/auth/domain/access/permission-catalog.ts; backend/src/modules/auth/spec/**; backend/db/migrations/060_catalog_editor.sql; backend/src/modules/catalog-editor/spec/migrations/**; backend/src/modules/auth/README.md
> frames: —

- [x] 4.1 TDD: `catalog.edit` в `PERMISSIONS` и `UNSCOPED_PERMISSIONS`, описание «Просмотр и правка каталога программ и курсов».

  Тесты (`backend/src/modules/auth/spec/domain/access/permission-catalog.spec.ts`):
  - `GET /admin/permissions` содержит `catalog.edit` без областей;
  - роль с `catalog.edit` = `all` → ошибка области.

  Обновить контрактную фикстуру ролей (`roles-contract.spec.ts`, `UPDATE_CONTRACT=1`) и `auth/README.md`. Готово, когда тесты green и typecheck проходит.
- [x] 4.2 TDD (DB): миграция `060_catalog_editor.sql`:
  - таблица `catalog_editor_marks` по D5 (`entity_type` CHECK на 8 типов, PK, `version >= 2`, FK `updated_by` → `auth_users` `ON DELETE SET NULL`, `is_deleted`);
  - выдача `catalog.edit` роли `admin` (по образцу `057`);
  - текст отката в комментарии.

  Тесты (`ce/spec/migrations/060-catalog-editor.spec.ts`): у `admin` есть `catalog.edit`, у `employee` и `developer` нет; `version = 1` отклоняется; неизвестный `entity_type` отклоняется.

  Готово, когда тесты green.

## 5. price-policy-rag: защита `--replace`
> track: backend
> depends: 4
> specs: programs-catalog-load → «Перезаливка `--replace`»
> arch: Services/`CatalogStore.writePlan`; Method Signatures/CatalogStore.writePlan (меняется)
> files: backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-store.ts; backend/src/modules/price-policy-rag/domain/errors.ts; backend/src/modules/price-policy-rag/domain/ports/catalog-store.port.ts; backend/scripts/catalog-load/args.ts; backend/scripts/catalog-load/cli.ts; backend/src/modules/price-policy-rag/spec/**; backend/scripts/catalog-load/*.spec.ts
> frames: —

- [x] 5.1 TDD: `--overwrite-edits` в `args.ts`: допустим только с `--replace`, иначе ошибка несовместимых флагов (код 1). Тесты: `backend/scripts/catalog-load/args.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 5.2 TDD (DB): `writePlan` при `replace` после эксклюзивной блокировки:
  - `to_regclass('catalog_editor_marks')`;
  - если таблица есть и в ней есть строки, кроме справочных типов, без `overwriteEdits` → `CatalogHasManualEditsError(count)`;
  - с флагом удаляет отметки типов `program`, `course`, `organisation`, `qualification_project` в той же транзакции.

  CLI: ошибка → код 2 и сообщение с числом и флагом.

  Тесты (`ppr/spec/infrastructure/persistence/catalog-store.spec.ts`, `cli.spec.ts`):
  - отказ без флага, каталог не изменён;
  - перезапись с флагом, отметки записей очищены, справочные остались;
  - без таблицы — как раньше;
  - только отметки справочников — перезаливка проходит.

  Готово, когда тесты green и typecheck проходит.

## 6. catalog-editor: домен записи
> track: backend
> depends: 1
> specs: programs-catalog-editor → «Правка полей и описания записи»; programs-catalog-editor → «Варианты обучения»; programs-catalog-editor → «Цены»; programs-catalog-editor → «Вступительные испытания»; programs-catalog-editor → «Создание записи»
> arch: Entities/CatalogRecord; Entities/CatalogRecordOffer; Entities/CatalogRecordPrice; Entities/CatalogRecordExam; Entities/CatalogRecordInfo; Entities/EntityMark; Aggregates/Запись каталога; Value Objects/RecordVersion; Value Objects/PriceAmount; Value Objects/CatalogEditCommand; Value Objects/CatalogEditor; Services/applyCatalogEdit; Services/nextSourceId; Method Signatures/applyCatalogEdit; Method Signatures/nextSourceId
> files: backend/src/modules/catalog-editor/domain/catalog-record.ts; backend/src/modules/catalog-editor/domain/catalog-edit.ts; backend/src/modules/catalog-editor/domain/entity-mark.ts; backend/src/modules/catalog-editor/domain/errors.ts; backend/src/modules/catalog-editor/spec/domain/**
> frames: —

- [x] 6.1 TDD: VO `RecordVersion` (целое ≥ 1, сравнение) и `PriceAmount` (0..9 999 999 999,99, не больше двух знаков). `EntityMark` (типы сущностей D5, версия по умолчанию 1). Ошибки домена в `ce/domain/errors.ts`: `CatalogEditValidationError` (ошибки по полям), `CatalogEditConflictError`, `CatalogEditDuplicateError`, `CatalogEntityInUseError`, `CatalogRecordNotFoundError`, `CatalogOfferNotFoundError`, `CatalogPriceNotFoundError`, `CatalogExamNotFoundError`, `CatalogEditForbiddenError` — наследники `BaseError` с кодами из спеки. Тесты: `ce/spec/domain/price-amount.spec.ts`, `record-version.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 6.2 TDD: агрегат `CatalogRecord` (программа и курс, варианты, цены, испытания, описание) и `nextSourceId(kind, max)`: `null` → `ПРГ-0001`, `ПРГ-0581` → `ПРГ-0582`, `КРС-0999` → `КРС-1000`. Тесты: `ce/spec/domain/catalog-record.spec.ts`. Реализация: `ce/domain/catalog-record.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 6.3 TDD: `applyCatalogEdit` для `update-record`:
  - обрезка строк, пустое → `null`;
  - у программы специализация или направление, у курса название;
  - коды уровня и вида курса по `CatalogDictionaries`;
  - разделы описания ≤ 50 000 символов, описание создаётся при первом непустом разделе;
  - пустая команда → ошибка.

  Тесты: `ce/spec/domain/catalog-edit.update-record.spec.ts`. Реализация: `ce/domain/catalog-edit.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 6.4 TDD: `applyCatalogEdit` для вариантов, цен и испытаний:
  - уникальность варианта (программа: форма + основа, курс: тариф + форма) → дубль;
  - форма программы обязательна, тариф из 4, часы > 0;
  - уникальность цены (программа: период + вид, курс: вид);
  - испытание: основа + вид, только программа, текст непустой;
  - чужие `offerId`, `priceId`, `examId` → not found;
  - удаление варианта удаляет его цены.

  Тесты: `ce/spec/domain/catalog-edit.children.spec.ts`. Готово, когда тесты green и typecheck проходит.

## 7. catalog-editor: домен сущностей-справочников
> track: backend
> depends: 1
> specs: programs-catalog-editor → «Организации»; programs-catalog-editor → «Проекты «Квалификация»»; programs-catalog-editor → «Справочники»
> arch: Entities/CatalogOrganisation; Entities/CatalogQualificationProject; Entities/DictionaryEntry; Aggregates/Организация; Aggregates/Проект «Квалификация»; Aggregates/Значение справочника; Value Objects/DictionaryCode; Value Objects/FormatGroupSet; Value Objects/ReferenceCommand; Value Objects/EditImpact; Services/validateOrganisation, validateQualificationProject, validateDictionaryEntry
> files: backend/src/modules/catalog-editor/domain/organisation.ts; backend/src/modules/catalog-editor/domain/qualification-project.ts; backend/src/modules/catalog-editor/domain/dictionary-entry.ts; backend/src/modules/catalog-editor/spec/domain/**
> frames: —

- [x] 7.1 TDD: организация: название непустое, сравнение уникальности без регистра и пробелов по краям, удаление запрещено при `usage > 0` (`CatalogEntityInUseError` с числом). Тесты: `ce/spec/domain/organisation.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 7.2 TDD: проект «Квалификация»: название обязательно, цена через `PriceAmount`, ключ уникальности «факультет + название», удаление только без программ. Тесты: `ce/spec/domain/qualification-project.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 7.3 TDD: значение справочника:
  - `DictionaryCode` (обрезка, непустой, ≤ 64);
  - название непустое, `sortOrder` целое;
  - `FormatGroupSet` только у `study_formats`, только из 4 групп, без повторов;
  - удаление только при `usage = 0`;
  - `needsRebuild(before, after)` = смена названия или порядка (D13).

  Тесты: `ce/spec/domain/dictionary-entry.spec.ts`. Готово, когда тесты green и typecheck проходит.

## 8. catalog-editor: хранилище записей
> track: backend
> depends: 2, 4, 6
> specs: programs-catalog-editor → «Атомарность и конфликт правок»; programs-catalog-editor → «Переиндексация записи после правки»; programs-catalog-editor → «Отметка ручной правки»; programs-catalog-editor → «Удаление записи»
> arch: Services/CatalogEditorStorePort / CatalogEditorStore; Method Signatures/CatalogEditorStorePort.inTransaction; Method Signatures/CatalogEditorTransaction.loadRecordForUpdate; Method Signatures/CatalogEditorTransaction.applyChange; Method Signatures/CatalogEditorTransaction.insertRecord / deleteRecord; Method Signatures/CatalogEditorTransaction.maxSourceId; Method Signatures/CatalogEditorTransaction.bumpMark; Method Signatures/CatalogEditorTransaction.readDictionaries; Method Signatures/CatalogEditorTransaction.loadRecordPlan; Method Signatures/CatalogEditorTransaction.upsertSearchDocument
> files: backend/src/modules/catalog-editor/domain/ports/catalog-editor-store.port.ts; backend/src/modules/catalog-editor/infrastructure/persistence/catalog-editor-store.ts; backend/src/modules/catalog-editor/infrastructure/persistence/catalog-editor-store.sql.ts; backend/src/modules/catalog-editor/spec/infrastructure/persistence/**; backend/src/modules/catalog-editor/spec/support/**
> frames: —

- [x] 8.1 TDD (DB): порт `CatalogEditorStorePort` и адаптер:
  - `inTransaction` с `pg_advisory_xact_lock_shared(hashtext('catalog-load'))`;
  - `loadRecordForUpdate(sourceId)`: запись `FOR UPDATE`, варианты, цены, испытания, описание, отметка; разбор Zod, `NUMERIC` строкой;
  - `readDictionaries` через `CatalogDictionaryReader.readFresh`.

  Тесты (`ce/spec/infrastructure/persistence/catalog-editor-store.load.spec.ts`): программа с вариантами и описанием, курс, неизвестный `source_id` → `null`, версия 1 без отметки.

  Готово, когда тесты green и typecheck проходит.
- [x] 8.2 TDD (DB): `applyChange` для всех команд D7 и `bumpMark` (upsert с условием версии, `false` при устаревшей). `23505` → `CatalogEditDuplicateError`.

  Тесты (`catalog-editor-store.change.spec.ts`):
  - изменение цены, добавление и удаление варианта с каскадом цен;
  - первое описание создаёт `program_info` и связывает;
  - дубль варианта;
  - конфликт версий двух транзакций.

  Готово, когда тесты green и typecheck проходит.
- [x] 8.3 TDD (DB): `loadRecordPlan` и `upsertSearchDocument` (D6): мини-план одной записи с кодами справочников, обновление `summary`/`content_hash`, `embedding = NULL` при смене хеша, `INSERT` при отсутствии документа.

  **Тест эквивалентности** (`catalog-editor-store.plan.spec.ts`): записать фикстурный план `ppr` через `CatalogStore.writePlan`, затем для каждой записи `buildSearchDocuments(loadRecordPlan, dictionaries)` совпадает с документом в БД.

  Готово, когда тесты green и typecheck проходит.
- [x] 8.4 TDD (DB): `maxSourceId(kind)` под `pg_advisory_xact_lock(hashtext('catalog-editor:source-id:' || kind))`, `insertRecord(kind, fields, info)`, `deleteRecord(record)`: варианты и цены каскадом, испытания, документ, запись, описание, отметка `is_deleted`.

  Тесты (`catalog-editor-store.lifecycle.spec.ts`): два параллельных создания получают разные `source_id`; после удаления нет ни записи, ни детей, ни документа.

  In-memory дубль порта для тестов use case'ов — `ce/spec/support/in-memory-catalog-editor-store.ts`. Готово, когда тесты green и typecheck проходит.

## 9. catalog-editor: хранилище сущностей-справочников и запросы
> track: backend
> depends: 4, 7
> specs: programs-catalog-editor → «Список записей»; programs-catalog-editor → «Запись целиком»; programs-catalog-editor → «Организации»; programs-catalog-editor → «Проекты «Квалификация»»; programs-catalog-editor → «Справочники»; programs-catalog-editor → «Оценка затронутых записей»
> arch: Services/CatalogReferenceStorePort / CatalogReferenceStore; Services/CatalogEditorQueryPort / CatalogEditorQuery; Method Signatures/CatalogReferenceStorePort.inTransaction; Method Signatures/CatalogReferenceTransaction.lockOrganisation / lockProject / lockDictionaryEntry; Method Signatures/CatalogReferenceTransaction.saveOrganisation / saveProject / saveDictionaryEntry; Method Signatures/CatalogReferenceTransaction.deleteOrganisation / deleteProject / deleteDictionaryEntry; Method Signatures/CatalogEditorQueryPort.list; Method Signatures/CatalogEditorQueryPort.organisations / qualificationProjects / dictionaries; Method Signatures/CatalogEditorQueryPort.impact; Method Signatures/CatalogEditorQueryPort.sourceIdsUsing
> files: backend/src/modules/catalog-editor/domain/ports/catalog-reference-store.port.ts; backend/src/modules/catalog-editor/domain/ports/catalog-editor-query.port.ts; backend/src/modules/catalog-editor/infrastructure/persistence/catalog-reference-store.ts; backend/src/modules/catalog-editor/infrastructure/persistence/catalog-editor-query.ts; backend/src/modules/catalog-editor/spec/infrastructure/persistence/**; backend/src/modules/catalog-editor/spec/support/**
> frames: —

- [x] 9.1 TDD (DB): `CatalogEditorQuery.list`:
  - один SQL с агрегатами по вариантам и ценам, `LEFT JOIN catalog_editor_marks` и имени автора, `count(*) OVER ()`;
  - `ILIKE` по названию, `source_id`, направлению, профилю;
  - фильтры уровня, вида курса, организации, формы; сортировки; пагинация.

  Тесты (`catalog-editor-query.list.spec.ts`): поиск «психолог», фильтр формы, страница 12 из 581 по фикстуре пропорционально, записи без `source_id` скрыты.

  Готово, когда тесты green и typecheck проходит.
- [x] 9.2 TDD (DB): `organisations()`, `qualificationProjects()`, `dictionaries()` (с `usageCount`, группами и `sortOrder`), `impact(entity, id)` и `sourceIdsUsing(entity, id)` по связям D13: уровень, вид курса, форма (варианты программ и курсов), основа (варианты и испытания), организация.

  Тесты (`catalog-editor-query.reference.spec.ts`): числа ссылок и списки `source_id` на фикстуре.

  Готово, когда тесты green и typecheck проходит.
- [x] 9.3 TDD (DB): `CatalogReferenceStore`:
  - транзакция;
  - `lock*` с `FOR UPDATE`, отметкой и подсчётом ссылок;
  - `save*` (insert и update, справочники с `study_format_groups` целиком);
  - `delete*`: `23503` → `CatalogEntityInUseError`, `23505` → дубль;
  - `bumpMark` по ключам D5.

  Тесты (`catalog-reference-store.spec.ts`): смена кода формы сохраняет связи вариантов, удаление используемой формы отклоняется, группы формы заменяются набором.

  In-memory дубли портов — `ce/spec/support/`. Готово, когда тесты green и typecheck проходит.

## 10. catalog-editor: use case'ы записей и доступ
> track: backend
> depends: 6, 8
> specs: programs-catalog-editor → «Доступ к API редактора»; programs-catalog-editor → «Правка полей и описания записи»; programs-catalog-editor → «Создание записи»; programs-catalog-editor → «Удаление записи»; programs-catalog-editor → «Атомарность и конфликт правок»; programs-catalog-editor → «Переиндексация записи после правки»
> arch: Services/CatalogEditAccessPort / CatalogEditAccess; Services/EditCatalogRecordUseCase; Services/CreateCatalogRecordUseCase; Services/DeleteCatalogRecordUseCase; Services/ListCatalogRecordsUseCase, GetCatalogRecordUseCase; Method Signatures/EditCatalogRecordUseCase.execute; Method Signatures/CreateCatalogRecordUseCase.execute; Method Signatures/DeleteCatalogRecordUseCase.execute; Method Signatures/ListCatalogRecordsUseCase.execute; Method Signatures/GetCatalogRecordUseCase.execute; Method Signatures/CatalogEditAccessPort.canEdit
> files: backend/src/modules/catalog-editor/domain/ports/catalog-edit-access.port.ts; backend/src/modules/catalog-editor/domain/ports/catalog-editor-queue.port.ts; backend/src/modules/catalog-editor/infrastructure/auth/catalog-edit-access.ts; backend/src/modules/catalog-editor/application/use-cases/edit-catalog-record.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/create-catalog-record.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/delete-catalog-record.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/list-catalog-records.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/get-catalog-record.use-case.ts; backend/src/modules/catalog-editor/spec/application/**; backend/src/modules/catalog-editor/spec/infrastructure/auth/**
> frames: —

- [x] 10.1 TDD: `CatalogEditAccessPort` и адаптер `CatalogEditAccess` поверх `ACCESS_SCOPE_RESOLVER.effective` (на каждый вызов). Тесты: `ce/spec/infrastructure/auth/catalog-edit-access.spec.ts`: право есть или нет, снятие роли действует сразу. Готово, когда тесты green и typecheck проходит.
- [x] 10.2 TDD: `EditCatalogRecordUseCase` (D7):
  - право первым шагом (403);
  - транзакция → агрегат (404) → `applyCatalogEdit` → `applyChange` → `bumpMark` (409 с актуальной записью) → документ;
  - после коммита `enqueueEmbeddings`, только если хеш изменился.

  Тесты (`ce/spec/application/use-cases/edit-catalog-record.use-case.spec.ts`, in-memory дубли):
  - правка цены ставит задачу;
  - правка заметок — нет;
  - конфликт не меняет данные;
  - сбой пересборки откатывает правку.

  Готово, когда тесты green и typecheck проходит.
- [x] 10.3 TDD: `CreateCatalogRecordUseCase` (`nextSourceId`, документ, отметка, задача эмбеддингов) и `DeleteCatalogRecordUseCase` (проверка версии, удаление, отметка `is_deleted`). Тесты: `create-catalog-record.use-case.spec.ts` (обязательные поля, `ПРГ-0582`), `delete-catalog-record.use-case.spec.ts` (устаревшая версия → 409). Готово, когда тесты green и typecheck проходит.
- [x] 10.4 TDD: `ListCatalogRecordsUseCase` и `GetCatalogRecordUseCase`: право, проброс запроса, 404 для неизвестной записи. Тесты: `list-catalog-records.use-case.spec.ts`, `get-catalog-record.use-case.spec.ts`. Готово, когда тесты green и typecheck проходит.

## 11. catalog-editor: use case'ы сущностей-справочников
> track: backend
> depends: 7, 9
> specs: programs-catalog-editor → «Организации»; programs-catalog-editor → «Проекты «Квалификация»»; programs-catalog-editor → «Справочники»; programs-catalog-editor → «Оценка затронутых записей»
> arch: Services/ManageOrganisationsUseCase; Services/ManageQualificationProjectsUseCase; Services/ManageDictionariesUseCase; Services/GetCatalogDictionariesUseCase; Services/GetEditImpactUseCase; Method Signatures/ManageOrganisationsUseCase.list / .apply; Method Signatures/ManageQualificationProjectsUseCase.list / .apply; Method Signatures/ManageDictionariesUseCase.apply; Method Signatures/GetCatalogDictionariesUseCase.execute; Method Signatures/GetEditImpactUseCase.execute
> files: backend/src/modules/catalog-editor/application/use-cases/manage-organisations.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/manage-qualification-projects.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/manage-dictionaries.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/get-catalog-dictionaries.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/get-edit-impact.use-case.ts; backend/src/modules/catalog-editor/spec/application/**
> frames: —

- [x] 11.1 TDD: `ManageOrganisationsUseCase`: список, создание, переименование (после коммита `enqueueRebuild('organisation', id)`), удаление (409 при ссылках), версия и отметка. Тесты: `manage-organisations.use-case.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 11.2 TDD: `ManageQualificationProjectsUseCase`: список, создание, правка, удаление без привязанных программ, версия и отметка. Пересборка не ставится: проект в `summary` не входит. Тесты: `manage-qualification-projects.use-case.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 11.3 TDD: `ManageDictionariesUseCase`:
  - добавление, смена кода, названия, порядка и групп, удаление неиспользуемого;
  - `enqueueRebuild(type, id)` только при `needsRebuild`;
  - смена кода и групп пересборку не ставит.

  Тесты: `manage-dictionaries.use-case.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 11.4 TDD: `GetCatalogDictionariesUseCase` (справочники, организации, перечисления тарифа, видов и периодов цен, видов испытаний) и `GetEditImpactUseCase` (право, `impact`). Тесты: `get-catalog-dictionaries.use-case.spec.ts`, `get-edit-impact.use-case.spec.ts`. Готово, когда тесты green и typecheck проходит.

## 12. catalog-editor: очередь пересборки и эмбеддингов
> track: backend
> depends: 8, 9
> specs: programs-catalog-editor → «Массовая переиндексация»; programs-catalog-editor → «Переиндексация записи после правки»
> arch: Services/RebuildSearchDocumentsUseCase; Services/RefreshCatalogEmbeddingsUseCase; Services/CatalogEditorQueuePort / CatalogEditorQueue + CatalogEditorWorker; Method Signatures/RebuildSearchDocumentsUseCase.execute; Method Signatures/RefreshCatalogEmbeddingsUseCase.execute; Method Signatures/CatalogEditorQueuePort.enqueueEmbeddings / enqueueRebuild
> files: backend/src/modules/catalog-editor/application/use-cases/rebuild-search-documents.use-case.ts; backend/src/modules/catalog-editor/application/use-cases/refresh-catalog-embeddings.use-case.ts; backend/src/modules/catalog-editor/infrastructure/queue/catalog-editor.queue.ts; backend/src/modules/catalog-editor/infrastructure/queue/catalog-editor.worker.ts; backend/src/modules/catalog-editor/infrastructure/queue/catalog-editor-queue.module.ts; backend/src/modules/catalog-editor/catalog-editor.config.ts; backend/src/modules/catalog-editor/spec/application/**; backend/src/modules/catalog-editor/spec/infrastructure/queue/**
> frames: —

- [x] 12.1 TDD: `RebuildSearchDocumentsUseCase`: `sourceIdsUsing` → партии по 50 (размер в `ce/catalog-editor.config.ts`), каждая партия — отдельная транзакция с `readDictionaries`, `loadRecordPlan`, `upsertSearchDocument`; в конце `enqueueEmbeddings`, если что-то изменилось.

  Тесты (`rebuild-search-documents.use-case.spec.ts`): 120 записей → 3 партии; падение во второй партии не портит первую, повтор пересобирает всё.

  Готово, когда тесты green и typecheck проходит.
- [x] 12.2 TDD: `RefreshCatalogEmbeddingsUseCase`: вызывает `ComputeEmbeddingsUseCase` из `ppr`, при `error` в итоге бросает ошибку для повтора. Тесты: `refresh-catalog-embeddings.use-case.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 12.3 TDD: `CatalogEditorQueue` и `CatalogEditorWorker` по образцу `essay-check/infrastructure/queue`:
  - очередь `catalog-editor`;
  - `refresh-embeddings` (постоянный `jobId`, задержка 5 с, `attempts` 5, экспоненциальная пауза 30 с);
  - `rebuild-documents` (`jobId` `rebuild:<type>:<id>`);
  - перенос `requestIds`;
  - без `OPENROUTER_API_KEY` эмбеддинги не ставятся (`warn`).

  Тесты: `ce/spec/infrastructure/queue/catalog-editor.queue.spec.ts`, `catalog-editor.worker.spec.ts`. Готово, когда тесты green и typecheck проходит.

## 13. catalog-editor: HTTP, страница и модуль
> track: backend
> depends: 10, 11, 12
> specs: programs-catalog-editor → «Страница редактора»; programs-catalog-editor → «Доступ к API редактора»; programs-catalog-editor → «Список записей»; programs-catalog-editor → «Запись целиком»; programs-catalog-editor → «Организации»; programs-catalog-editor → «Проекты «Квалификация»»; programs-catalog-editor → «Справочники»; programs-catalog-editor → «Оценка затронутых записей»
> arch: Services/CatalogRecordsController; Services/CatalogReferenceController; Services/CatalogEditorPageController; Services/CatalogEditorModule
> files: backend/src/modules/catalog-editor/interface/http/**; backend/src/modules/catalog-editor/interface/catalog-editor-error-status.ts; backend/src/modules/catalog-editor/catalog-editor.module.ts; backend/src/modules/catalog-editor/catalog-editor.tokens.ts; backend/src/app.module.ts; backend/src/modules/catalog-editor/spec/interface/**
> frames: —

- [x] 13.1 TDD: `CatalogRecordsController` и схемы и ответы записей (таблица D9): Zod через `ZodValidationPipe`, `@HttpCode` (201, 204), swagger, ответы через response-DTO без внутренних UUID записи. Тесты (`ce/spec/interface/http/catalog-records.controller.spec.ts`): 400 на неверные `sourceId`, `pageSize`, сумму; 401 без токена; маппинг ошибок домена. Готово, когда тесты green и typecheck проходит.
- [x] 13.2 TDD: `CatalogReferenceController` (организации, проекты, справочники, `impact`) и коды ошибок в `catalog-editor-error-status.ts` (`registerErrorStatuses`: 403, 404, 409 `CONFLICT`/`DUPLICATE`/`IN_USE`). Тесты: `ce/spec/interface/http/catalog-reference.controller.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 13.3 TDD: `CatalogEditorPageController`: `GET /catalog-editor` отдаёт `static/index.html`, `GET /catalog-editor/assets/:file` — только файлы из белого списка с верным `Content-Type`; `../` и неизвестный файл → 404; `@Public()`, `Cache-Control: no-cache`. Тесты: `ce/spec/interface/http/catalog-editor-page.controller.spec.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 13.4 `CatalogEditorModule`:
  - DI портов и адаптеров;
  - фабрики `ComputeEmbeddingsUseCase` (`CatalogStore` + `EmbeddingClient` из `ppr`, ключ из конфига) и `CatalogDictionaryReader`;
  - очередь, регистрация ошибок в `onModuleInit`;
  - подключение в `backend/src/app.module.ts`.

  Тест (`ce/spec/catalog-editor.module.spec.ts`): модуль собирается с заглушкой `AuthModule` (провайдер `ACCESS_SCOPE_RESOLVER`). Готово, когда тест green, `npm run typecheck` и `npm run lint` проходят.

## 14. Страница: каркас, вход и клиент API
> track: backend
> depends: 13
> specs: programs-catalog-editor → «Страница редактора»
> arch: Pages/CatalogEditorPage; Features/auth; Features/api; Features/commands; UI-компоненты/LoginForm; UI-компоненты/NoAccessNotice; UI-компоненты/SectionTabs; UI-компоненты/SaveStatus / Toast; Hooks/toRecordCommand; Hooks/toReferenceCommand
> files: backend/static/catalog-editor/index.html; backend/static/catalog-editor/styles.css; backend/static/catalog-editor/app.js; backend/static/catalog-editor/auth.js; backend/static/catalog-editor/api.js; backend/static/catalog-editor/commands.js; backend/static/catalog-editor/vendor/**; backend/src/modules/catalog-editor/spec/static/**
> frames: L8tMwE; Q6WFDj; u9mw6U; yWLk5

- [x] 14.1 Каркас: `index.html`, `styles.css` и вендоренный Tabulator (`vendor/tabulator.min.js`, `tabulator.min.css`, `VERSION`, лицензия MIT).
  - CSS-переменные с именами и значениями токенов `design-kit.lib.pen` (`--k-surface`, `--k-ink`, `--k-brand-red` …), шрифты Raleway и Onest из `static/` без CDN.
  - Вёрстка по фреймам `L8tMwE`, `Q6WFDj`, `u9mw6U` и шапке `yWLk5` (пять разделов, текущий подчёркнут `brand-red`), сверка с макетом в этой же задаче.

  Без тестов: статичная вёрстка. Проверка: страница открывается без сети, скриншот сравнён с макетом.
- [x] 14.2 TDD: `auth.js`: `login`, `restoreSession` через `POST /auth/refresh`, `logout`, `hasCatalogEdit(me)`; токен только в памяти. Тесты: `ce/spec/static/auth.spec.ts` (node, `fetch` подменён). Если typecheck не принимает импорт JS, рядом кладётся объявление `*.d.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 14.3 TDD: `api.js`: `createApiClient({ getToken, refresh })` с методами всех эндпоинтов D9, Bearer, один повтор после refresh на 401, разбор ошибок в `{ status, code, fieldErrors, entity }`. Контракт ответов сверяется с фикстурами контроллеров группы 13. Тесты: `ce/spec/static/api.spec.ts`. Готово, когда тесты green.
- [x] 14.4 TDD: `commands.js`: `toRecordCommand` и `toReferenceCommand` превращают правку ячейки или поля в `{ method, path, body }` с текущей `version` (поле записи, раздел описания, вариант, цена, испытание, организация, проект, значение справочника и его группы, порядок «выше / ниже» двумя `PATCH`). Тесты: `ce/spec/static/commands.spec.ts`. Готово, когда тесты green.
- [x] 14.5 `app.js`: переключение «вход ↔ нет доступа ↔ разделы», `SaveStatus` и тосты для 400 (ошибки по полям) и 409 (баннер «запись изменил …» с актуальной сущностью), вывод данных только через `textContent`. Без тестов: связывание DOM. Логика в 14.2–14.4. Проверка вручную по сценариям спеки «Страница редактора».

## 15. Страница: записи
> track: backend
> depends: 14
> specs: programs-catalog-editor → «Список записей»; programs-catalog-editor → «Запись целиком»; programs-catalog-editor → «Правка полей и описания записи»; programs-catalog-editor → «Создание записи»; programs-catalog-editor → «Удаление записи»; programs-catalog-editor → «Варианты обучения»; programs-catalog-editor → «Цены»; programs-catalog-editor → «Вступительные испытания»
> arch: Features/records-grid; Features/dialogs; UI-компоненты/Toolbar; UI-компоненты/RecordRowDetail; UI-компоненты/CreateRecordDialog; UI-компоненты/ConfirmDialog; Hooks/applyEntityResponse
> files: backend/static/catalog-editor/records-grid.js; backend/static/catalog-editor/columns.js; backend/static/catalog-editor/dialogs.js; backend/src/modules/catalog-editor/interface/http/catalog-editor-page.controller.ts; backend/src/modules/catalog-editor/spec/static/**
> frames: Wh1YI; muIkf; Cs6Nf; UyYeX; fPNCE; ufdXl; H92z8; xYMLy; bXbxD

- [x] 15.1 TDD: `columns.js`: описание колонок программ и курсов (ширины и выравнивание по мастерам `Catalog Row` `H92z8` и `Catalog Head Row` `xYMLy`), форматтеры суммы (`119 000 – 245 000 ₽`), отметки правки и «—», экранирование текста. Тесты: `ce/spec/static/columns.spec.ts`. Готово, когда тесты green.
- [x] 15.2 `records-grid.js`: таблица записей на Tabulator с удалёнными пагинацией, поиском, фильтрами и сортировкой, правкой ячеек через `commands.js`, `applyEntityResponse` для перерисовки строки. Вёрстка по фреймам `Wh1YI` и `Cs6Nf`, сверка с макетом в этой же задаче. Без тестов: связывание с Tabulator, логика в 14.4 и 15.1. Проверка: сценарии «Список записей» вручную.
- [x] 15.3 Раскрытая строка: вкладка «Поля и цены» (поля записи, вложенная таблица вариантов по `Offer Row` `bXbxD`, цены, испытания, «Добавить вариант/цену/испытание», ячейка в правке и подсказка Enter/Esc) и вкладка «Описание» (разделы, счётчик, «Отменить» / «Сохранить описание»). Вёрстка по `Wh1YI`, `muIkf`, `Cs6Nf`, состояния ошибок по `UyYeX`, сверка в этой же задаче. Без тестов: DOM. Проверка: сценарии «Варианты обучения», «Цены», «Вступительные испытания», «Правка полей и описания записи».
- [x] 15.4 `dialogs.js`: `openCreateRecord(kind)` (обязательные поля, текст про автоматический ID) и `confirm` удаления с перечнем удаляемого. Вёрстка по `fPNCE` и `ufdXl`, сверка в этой же задаче. Добавить новые файлы в белый список `CatalogEditorPageController`. Без тестов: DOM. Проверка: создание и удаление вручную.

## 16. Страница: организации, квалификация, справочники
> track: backend
> depends: 14
> specs: programs-catalog-editor → «Организации»; programs-catalog-editor → «Проекты «Квалификация»»; programs-catalog-editor → «Справочники»; programs-catalog-editor → «Оценка затронутых записей»
> arch: Features/organisations-grid; Features/qualification-grid; Features/dictionaries-grid; Features/dialogs
> files: backend/static/catalog-editor/organisations-grid.js; backend/static/catalog-editor/qualification-grid.js; backend/static/catalog-editor/dictionaries-grid.js; backend/static/catalog-editor/dialogs.js; backend/src/modules/catalog-editor/interface/http/catalog-editor-page.controller.ts
> frames: CEDzU; nPQx2; TAqyH; ECF12

- [x] 16.1 `organisations-grid.js`: таблица организаций, правка названия в строке с подтверждением массовой правки, создание, удаление (активно только без ссылок). Вёрстка по `CEDzU`, сверка в этой же задаче. Без тестов: DOM, команды покрыты 14.4. Проверка: сценарии «Организации».
- [x] 16.2 `qualification-grid.js`: таблица проектов, раскрытый проект со всеми полями и привязанными программами, создание и удаление. Вёрстка по `nPQx2`, сверка в этой же задаче. Без тестов: DOM. Проверка: сценарии «Проекты «Квалификация»».
- [x] 16.3 `dictionaries-grid.js`: четыре справочника слева, таблица значений (порядок стрелками, код, название, группы-таблетки для форм, число вариантов, удаление неиспользуемых), добавление значения. Вёрстка по `TAqyH`, сверка в этой же задаче. Без тестов: DOM. Проверка: сценарии «Справочники».
- [x] 16.4 `confirmImpact(impact)` в `dialogs.js`: вызов `/impact` перед сменой названия или порядка значения справочника и названия организации, число программ и курсов, сохранение только после подтверждения. Вёрстка по `ECF12`, сверка в этой же задаче. Новые файлы — в белый список контроллера страницы. Без тестов: DOM. Проверка: сценарий «Подтверждение переименования».

## 17. Интеграционная проверка и документация
> track: integration
> depends: 3, 5, 15, 16
> specs: programs-catalog-editor → «Переиндексация записи после правки»; programs-catalog-editor → «Массовая переиндексация»; programs-catalog-search → «Фильтры поиска»; programs-catalog-load → «Перезаливка `--replace`»
> arch: Services/CatalogEditorModule
> files: backend/src/modules/catalog-editor/spec/e2e/**; backend/src/modules/catalog-editor/README.md; backend/CLAUDE.md; backend/src/modules/price-policy-rag/README.md
> frames: —

- [x] 17.1 TDD (DB, e2e): `ce/spec/e2e/catalog-editor.e2e.spec.ts`. Сквозной сценарий без внешних моделей: фейковый клиент эмбеддингов, очередь in-process.
  1. Вход админа, правка цены программы → `search_catalog` по ключевым словам видит новую сумму.
  2. Создание курса → курс находится поиском.
  3. Переименование формы обучения → после задачи пересборки документы содержат новое название.
  4. Форма добавлена в группу `distance` → находится через `format_group` (кеш ридера сброшен временем).
  5. Пользователь без `catalog.edit` → 403.
  6. `catalog:load --replace` после правок → код 2.

  Готово, когда тест green.
- [x] 17.2 Документация:
  - `ce/README.md`: эндпоинты, коды ошибок, отметки, очередь, откат по шагам, требование прогона тестов редактора при изменении схемы каталога, совет делать `catalog:snapshot export` перед массовыми правками;
  - раздел «Редактор каталога» в `backend/CLAUDE.md`: миграции `059`/`060`, откат, `--overwrite-edits`, справочники из БД;
  - `ppr/README.md`: справочники из БД.

  Новых env нет, `.env.example` не меняется. Без тестов: документация.
- [ ] 17.3 Регрессия:
  - полный `npm test` в `backend`, `npm run typecheck`, `npm run lint`;
  - на dev-БД после миграций `npm run catalog:load -- --dry-run` (отчёт без новых ошибок);
  - выборочно `npm run catalog:search-eval -- --no-rerank --only 5`: выдача по `format_group` не изменилась. Платный запуск — только с подтверждения пользователя.

  Готово, когда все команды green и результаты приложены к отчёту.

## 18. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17

- [ ] 18.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 18.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

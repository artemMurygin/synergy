# catalog-editor: редактор каталога программ и курсов

Ручная правка каталога `price-policy-rag` (программы, курсы, варианты, цены, испытания, организации, проекты «Квалификация», справочники) через страницу `/catalog-editor` и HTTP `/catalog/editor/**`. Модуль подключён одной строкой в `AppModule`. Решения D1-D16 - `openspec/changes/catalog-editor/design.md`.

## Доступ

Право `catalog.edit` (без области) проверяется первым шагом каждого use case на каждый запрос (`CatalogEditAccessPort` поверх `ACCESS_SCOPE_RESOLVER`). `admin` получает его миграцией `060`. Нет токена - 401, нет права - 403 `CATALOG_EDIT_FORBIDDEN`.

Страница: `GET /catalog-editor`, `GET /catalog-editor/assets/:file` (`@Public()`, белый список файлов из `backend/static/catalog-editor/`, `Cache-Control: no-cache`, без внешних ресурсов). Вход - обычный `POST /auth/login`, токен только в памяти.

## Эндпоинты `/catalog/editor`

| Метод | Путь | Назначение |
|---|---|---|
| GET, POST | `/records` | список (`kind`, `q`, фильтры, `sort`, `page`, `pageSize`) / создание (201) |
| GET, PATCH, DELETE | `/records/:sourceId` | запись целиком / поля и описание / удаление (`?version=`, 204) |
| POST, PATCH, DELETE | `/records/:sourceId/offers[/:offerId]` | варианты |
| POST, PATCH, DELETE | `/records/:sourceId/offers/:offerId/prices[/:priceId]` | цены |
| POST, PATCH, DELETE | `/records/:sourceId/exams[/:examId]` | вступительные испытания (только программа) |
| GET, POST, PATCH, DELETE | `/organisations[/:id]` | организации |
| GET, POST, PATCH, DELETE | `/qualification-projects[/:id]` | проекты «Квалификация» |
| GET | `/dictionaries` | четыре справочника, организации, допустимые значения перечислений |
| POST, PATCH, DELETE | `/dictionaries/:dictionary[/:id]` | `program-levels`, `study-formats`, `admission-bases`, `course-kinds` |
| GET | `/impact?entity=&id=` | сколько программ и курсов затронет правка |

Любой изменяющий запрос несёт `version` (тело; в DELETE - query) и возвращает сущность целиком с новой версией.

## Коды ошибок

| HTTP | Код | Когда |
|---|---|---|
| 400 | (валидация, `fieldErrors`) | поля, несуществующие код справочника/организация/проект, испытание у курса |
| 400 | `CATALOG_ID_INVALID` | неверный формат `sourceId` |
| 403 | `CATALOG_EDIT_FORBIDDEN` | нет `catalog.edit` |
| 404 | `CATALOG_RECORD_NOT_FOUND`, `CATALOG_OFFER_NOT_FOUND`, `CATALOG_PRICE_NOT_FOUND`, `CATALOG_EXAM_NOT_FOUND` | нет сущности |
| 409 | `CATALOG_EDIT_CONFLICT` | устаревшая версия; в теле актуальная сущность, данные не менялись |
| 409 | `CATALOG_EDIT_DUPLICATE` | дубль варианта, цены, испытания, названия организации, пары факультет+название проекта, кода справочника |
| 409 | `CATALOG_ENTITY_IN_USE` | удаление используемой организации, проекта, значения справочника (с числом ссылок) |

Маппинг статусов - `interface/catalog-editor-error-status.ts`.

## Отметки и версии

Таблица `catalog_editor_marks(entity_type, entity_key, version, updated_at, updated_by, is_deleted)` (миграция `060`) хранит версию и автора последней правки. Нет строки - версия 1; первая правка создаёт строку с версией 2. Ключи: записи - `source_id`, организации и проекты - UUID, справочники - `id` строкой. FK на таблицы каталога нет; удалённая сущность оставляет строку с `is_deleted`. Версия проверяется под `FOR UPDATE` сущности: `INSERT ... ON CONFLICT DO UPDATE ... WHERE version = $expected`, ноль строк - 409 `CATALOG_EDIT_CONFLICT`.

## Поисковые документы и очередь

Правка записи - одна транзакция: shared advisory lock `hashtext('catalog-load')`, блокировка агрегата, правка, отметка, пересборка документа (`buildSearchDocuments`), сброс эмбеддинга при смене `content_hash`. После коммита при смене хеша ставится `refresh-embeddings`.

Очередь BullMQ `catalog-editor`:

- `refresh-embeddings` - постоянный jobId, delay 5 с (правки подряд сливаются), attempts 5, экспоненциальный backoff от 30 с. Без `OPENROUTER_API_KEY` эмбеддинги не ставятся (warn).
- `rebuild-documents` - jobId `rebuild:<тип>:<id>`, идемпотентна, партии по 50 записей (каждая - транзакция). Ставится после смены названия или порядка значения справочника и названия организации; смена кода и групп формы документы не меняет.

Справочники читает `CatalogDictionaryReader` (кеш 30 с), изменения видны поиску агента не позже чем через 60 с.

## Загрузчик и ручные правки

`npm run catalog:load -- --replace` при наличии отметок правок записей, организаций или проектов завершается кодом 2 (`CatalogHasManualEditsError`), каталог не меняется. `--overwrite-edits` (только с `--replace`, иначе код 1) стирает правки и их отметки. Отметки справочников в счётчик не входят и не стираются.

## Откат по шагам

1. Убрать `CatalogEditorModule` из `AppModule`, удалить `src/modules/catalog-editor/` и `static/catalog-editor/`.
2. В БД: `DROP TABLE catalog_editor_marks; DELETE FROM auth_role_permissions WHERE permission = 'catalog.edit'; DELETE FROM schema_migrations WHERE name = '060';`.
3. Миграция `059` и справочники из БД остаются: это постоянное улучшение `price-policy-rag`.

## Тесты и обслуживание

- При любом изменении схемы каталога (таблицы, колонки `price-policy-rag`) прогонять тесты редактора: `PROGRAMS_ETL_TEST_ADMIN_URL=... npx vitest run src/modules/catalog-editor`. SQL к таблицам каталога живёт в инфраструктуре редактора, связность держат интеграционные тесты на реальных миграциях.
- Сквозной сценарий без внешних моделей: `spec/e2e/catalog-editor.e2e.spec.ts` (фейковый клиент эмбеддингов, очередь в процессе).
- Перед массовыми правками выгрузить снимок: `npm run catalog:snapshot export`.
- Новых переменных окружения нет.

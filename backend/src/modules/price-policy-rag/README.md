# price-policy-rag: каталог программ и курсов

Загрузчик каталога (`scripts/catalog-load`), поиск и агент `catalog` (`interface/agent`). Подробности — `backend/CLAUDE.md`, раздел «Каталог программ»; решения — `openspec/changes/programs-catalog-search-agent/design.md`.

## Инструменты агента

Оба инструмента строгие (zod): лишние поля и неизвестные значения отклоняются ошибкой с перечнем допустимых значений.

### search_catalog

Вход: `query?` (до 500 символов), `kind` (`program|course|any`, по умолчанию `any`), `filters?`, `sort` (`relevance|price_asc|title`), `limit` (1..20, по умолчанию 8).

Фильтры: общие `format_group[]` (`distance|offline|part_time|evening_weekend`), `organisation[]`, `price_max` (руб); только программы `level[]`, `admission_base[]` (`grade9|grade11|spo|vo`), `government_support`; только курсы `course_kind[]`. Значения внутри фильтра — ИЛИ, разные фильтры — И; `format_group`, `admission_base` и `price_max` выполняются одним вариантом. Нужен `query` или фильтр. Фильтры программ и курсов одновременно или противоречащие `kind` — ошибка; при `kind=any` и фильтре одного типа ищется один тип, в ответе `skipped_kind`.

Ответ (`SearchOutcome`):

- `results[]` — карточки: `kind`, `source_id`, `title`, `subtitle`, организация, формы подходящих вариантов (`formats` полные, `formats_short` — подписи групп форм), цена min/max с пояснением («в год, первый год» / «за курс»), `why` (до 160 символов). Без полного summary и внутреннего id.
- `total`; `facets` (тип, уровень, группа форматов, организация, вид курса; до 10 значений);
- `relax_hints?` (при `total < 3`): `without_filter`, `unknown_values`;
- `related_courses?` — подходящие курсы к любому запросу о программах: до `relatedCoursesLimit` (5) выше порога, иначе до `relatedCoursesFallbackLimit` (3) ближайших; без реранкинга — порядок поиска. При превышении бюджета отбрасываются карточки программ с конца, курсы — последними.
- `skipped_kind?`; `degraded?` (`embedding` | `rerank`).

Без `query` — сортировка по `sort` (по умолчанию `price_asc`), без эмбеддинга и реранкинга. Ответ ограничен бюджетом размера, усечение помечается.

### get_details

Вход: `entity` (`program|course`), `ids` (1..5 значений `source_id`), `fields` (1..10 разделов).

Разделы программы: overview, prices, exams, about, disciplines, careers, practice, teachers, advantages, alumni, study_process, graduation, facilities, extra, qualification, documents. Разделы курса: overview, prices, about, audience, disciplines, practice, teachers, advantages, study_process, goals, alumni, faq, admission_documents, documents.

Ответ: `records[]` в порядке `ids` (раздел `overview` всегда; нет данных — явное «нет данных»), `not_found[]` для неизвестных id. Раздел чужой сущности — ошибка с перечнем. Длинные тексты усекаются с пометкой; `overview` и `prices` не усекаются.

## MCP-доступ (только чтение)

Change `catalog-mcp-readonly`. Каталог доступен внешним MCP-клиентам (Claude Code и др.) по `POST /mcp`: Streamable HTTP без сессий, вместо JWT статичный токен.

- Инструменты: ровно `search_catalog` и `get_details`, имена, описания и схемы те же, что у агента каталога (общие обработчики `createCatalogToolHandlers`). Инструментов изменения нет. Ответ - один текстовый блок, для корректных аргументов совпадает с ответом агенту; ошибки аргументов (включая неверный тип поля) и предметные ошибки (например, нет `query` и фильтров) приходят русским текстом с HTTP 200, без стека; неизвестный инструмент - ошибка протокола MCP.
- Секрет: `CATALOG_MCP_TOKEN` (не короче 32 символов, необязателен). Сгенерировать: `openssl rand -hex 32`. Задаётся в окружении стенда (Helm-секреты).
- Подключение: `claude mcp add --transport http catalog https://<стенд>/mcp --header "Authorization: Bearer <секрет>"`.
- Коды: 404 - `CATALOG_MCP_TOKEN` не задан (endpoint выключен, для любого токена); 401 - нет Bearer, чужой токен или JWT сотрудника; 405 - `GET`/`DELETE` (тело JSON-RPC `-32000`); 200 - успех.
- Лог: на каждый `tools/call` строка `info` (toolName, durationMs, isError); аргументы, ответ и токен не пишутся.
- Ротация: сгенерировать новый секрет, обновить `CATALOG_MCP_TOKEN` на стенде, перезапустить сервис, обновить заголовок у клиентов (`claude mcp remove catalog` и `claude mcp add ...`). Старый токен перестаёт работать сразу.
- Откат: убрать `CATALOG_MCP_TOKEN` из окружения и перезапустить - endpoint отвечает 404. Миграций нет.

## Эндпоинт цен и документов записи

`GET /catalog/records/:sourceId/offers` (`interface/http/catalog-offers.controller.ts`) — для кнопок «Цены» и «Документы» в карточках чата и деталях. JWT общего guard, отдельного права и роли нет; только чтение, без LLM. Сценарий: `GetCatalogOffersUseCase` -> `CatalogOffersQueryPort` (1 запрос цен + 1 запрос документов).

Ответ 200: `{ sourceId, kind: "program"|"course", title, priceRange: { min, max, period: "first_year"|"course" } | null, offers[], documents[] }`.

- `offers[]` программы: `studyFormat`, `admissionBase`, `tariff: null`, `duration`, `hours: null`, `notes`, `prices[]` = `{ kind: "standard"|"guarantee", firstYear, nextYears }` (гарантия трудоустройства — отдельная запись цены).
- `offers[]` курса: `studyFormat`, `tariff` (не default), `hours`, `duration`, `notes`, `prices[]` = `{ kind: "full"|"installment"|"lump_sum", amount }`.
- `priceRange`: программа — `first_year` по `standard`; курс — `full`, иначе `lump_sum`; по всем вариантам записи. Нет цен — 200 с `priceRange: null`, пустыми `offers` и `documents`.
- `documents[]`: `{ kind, title, note: string|null, url: string|null }`. Источники: `curriculum` и `product_presentation` программы или курса; у программ с проектом «Квалификация» ещё учебный план и презентация проекта (подписи «Квалификация: учебный план», «Квалификация: презентация»). Разбор — чистая функция `parseDocuments`: только http/https (иное — `url: null`), текст без ссылки — `url: null` и заметка, дубли URL в одном виде убираются.
- Ошибки: 400 `CATALOG_ID_INVALID`, 404 `CATALOG_RECORD_NOT_FOUND` (`registerCatalogErrorStatuses`), 401 общий guard.

Клиенты (CC, MH) валидируют ответ Zod-схемой на границе; контракт — фикстура из теста контроллера, проверяемая тестами разбора в CC и MH.

## Подходящие курсы и короткие форматы

- `formats_short` в карточке — подписи групп форм обучения («Дистанционно», «Очно», «Очно-заочно или заочно», «Вечером и в выходные»); форма вне групп — полное название. Полные `formats` остаются.
- `related_courses` — подходящие курсы к любому запросу о программах (включая СПО; при `kind=course` поля нет). До `relatedCoursesLimit` (5) курсов выше порога, иначе до `relatedCoursesFallbackLimit` (3) ближайших. `total` и количества по фасетам агенту не передаются, есть `has_more`.
- Порог `relatedCoursesMinScore` предварительный (0.3). Подбор — `npm run catalog:search-eval -- --related` (12 вопросов `scripts/catalog-search-eval/related-questions.json`; вывод оценок реранкера и итог по порогам: курсов на вопрос, вопросов с блоком, ложные блоки; отчёт `data/search-eval/related-<ISO>.json`). Платный, запускается вручную.

## Справочники и группы форм из БД

Уровни программ, формы обучения, основы приёма, виды курсов и состав групп форм (`study_format_groups`, группы `distance|offline|part_time|evening_weekend`) хранятся в БД (миграция 059) и правятся редактором каталога. Кодом заданы только четыре кода групп (`FORMAT_GROUP_CODES`) и их подписи (`FORMAT_GROUP_LABELS`).

- `CatalogDictionaryReader.read()` отдаёт справочники из кеша в памяти с TTL `dictionaryCacheTtlMs` (30 с): правка в БД доходит до поиска агента не позже чем через 60 с. `readFresh(connection)` читает без кеша (загрузчик, редактор).
- Фильтры `level`, `admission_base`, `course_kind` инструмента `search_catalog` в схеме - строки; допустимость кодов проверяет `SearchCatalogUseCase` по `read()`, при неизвестном коде - ошибка `CatalogFilterError` с перечнем допустимых. Состав групп для `format_group`, фасетов и `formats_short` берётся оттуда же.
- `CatalogDictionaryReader` создаётся в `PricePolicyRagModule` (фабрика от `PG_POOL` и конфига); наружу модуль его не экспортирует (редактор каталога читает справочники в своей транзакции через `readCatalogDictionaries`, без собственного читателя и кеша; `ComputeEmbeddingsUseCase` экспортируется для воркера редактора).

## Агент

`name='catalog'`, `mode='isolated'`, только эти два инструмента. Отвечает по-русски кратко, для каждой записи указывает `source_id` и завершает ответ блоком «Записи:» (`<source_id> — <название>`). Об экзаменах говорит только по разделу `exams`.

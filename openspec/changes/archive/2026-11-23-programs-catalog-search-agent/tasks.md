Пути: `M/` = `backend/src/modules/price-policy-rag/`, `A/` = `backend/src/modules/assistant/`.

Решения:
- D1–D13 — `openspec/changes/programs-catalog-search-agent/design.md`;
- загрузчик — `openspec/changes/archive/2026-11-23-programs-catalog-load/design.md`;
- схема каталога — основная спека `programs-catalog-core` и `backend/db/migrations/047`–`051`.

Ограничения:
- Реальную запись в БД каталога (`catalog:load` без `--dry-run`) и платные вызовы OpenRouter (эмбеддинги, реранкинг, замер) агенты не запускают. Такие шаги помечены **«ручной шаг пользователя»**: исполнитель готовит команду и описание проверки, а отмечает пункт пользователь.
- DB-тесты идут на ParadeDB: `PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://audit:audit@127.0.0.1:5433/postgres`. Без неё тесты пропускаются, это нужно указать в отчёте.
- Модуль `sheets-qa` не менять.

## 1. backend, БД: миграция `052` — экзамены и `source_id`
> track: backend
> depends: —
> specs: programs-catalog-core → «Вступительные испытания программы»; programs-catalog-core → «Программы»; programs-catalog-core → «Курсы и описание курса»
> arch: Entities/ProgramExamRow
> files: backend/db/migrations/052_catalog_exams_source_ids.sql; backend/src/database/postgres/catalog-exams-source-ids-migration.spec.ts

- [x] 1.1 TDD: миграция `052` по design.md D2 и D3.
  - `program_exams`: `id uuid pk default gen_random_uuid()`, `program_id` FK `ON DELETE CASCADE`, `admission_base_id smallint null` FK на `admission_bases`, `kind` с CHECK из четырёх значений, `text` непустой, `UNIQUE NULLS NOT DISTINCT (program_id, admission_base_id, kind)`, индекс по `program_id`.
  - `programs.source_id text UNIQUE` и `courses.source_id text UNIQUE`, nullable.

  Сценарии спеки — в тестах: повтор испытания, недопустимый вид, каскад от программы, повтор `source_id` у программ и у курсов, испытание без базы. Образец теста — `catalog-programs-migration.spec.ts`.

  Тесты: `backend/src/database/postgres/catalog-exams-source-ids-migration.spec.ts`. Реализация: `backend/db/migrations/052_catalog_exams_source_ids.sql`. Готово, когда DB-тест green на ParadeDB и typecheck проходит.

## 2. backend, загрузчик: план экзаменов, стабильные id, раздел `summary`
> track: backend
> depends: —
> specs: programs-catalog-load → «Перенос вступительных испытаний»; programs-catalog-load → «Стабильные идентификаторы»; programs-catalog-load → «Поисковые документы»
> arch: Entities/CatalogPlan; Entities/ProgramRow; Entities/CourseRow; Entities/ProgramExamRow; Services/mapProgramExams; Services/buildSearchDocuments
> files: M/domain/catalog-plan.ts; M/application/map-program-exams.ts; M/application/map-program-exams.spec.ts; M/application/validate-catalog-plan.ts; M/application/map-courses.ts; M/application/build-catalog-plan.ts; M/domain/search-document.ts; M/domain/search-document.spec.ts; M/application/*.spec.ts

- [x] 2.1 TDD: `mapProgramExams(record, programId)` переносит колонки по таблице спеки «Перенос вступительных испытаний»:
  - текст обрезается по краям, переводы строк внутри сохраняются;
  - `normalizeEmpty` и локальное правило «нет» (без учёта регистра) не дают строку;
  - «Нет экзаменов» переносится;
  - отсутствие колонок `exam.*` не ошибка.

  В `CatalogPlan` добавить `programExams: ProgramExamRow[]`, в `TableCounts` и `CATALOG_TABLES` — `program_exams`. `build-catalog-plan.ts` собирает испытания каждой программы.

  Тесты: `M/application/map-program-exams.spec.ts`. Реализация: `M/application/map-program-exams.ts`, `M/domain/catalog-plan.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 2.2 TDD: проверка плана (`validate-catalog-plan`): у каждой программы и курса есть ID источника, `source_id` уникален среди программ и среди курсов; у склеенного курса `source_id` — первый `sourceIds` группы. Генерация внутренних `id` не меняется (design.md D3).

  Тесты: существующие `M/application/validate-catalog-plan.spec.ts`, `map-courses.spec.ts`. Реализация: `validate-catalog-plan.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 2.3 TDD: блок «Вступительные испытания» в `summary` программы (design.md D4).
  - Блок стоит после строки «Цены:» и до разделов описания.
  - Строки упорядочены по базе (порядок seed) и виду; подписи: «11 кл., обязательные», «11 кл., по выбору», «СПО», «ВО», «любая база», «прослушивание».
  - Переводы строк текста заменяются пробелом.
  - Нет испытаний — нет блока.
  - Хеш детерминирован.

  Тесты: `M/domain/search-document.spec.ts`. Реализация: `M/domain/search-document.ts`. Готово, когда тесты green и typecheck проходит.

## 3. backend, загрузчик: запись экзаменов и `source_id`, отчёт
> track: backend
> depends: 1, 2
> specs: programs-catalog-load → «Запись только в пустые таблицы»; programs-catalog-load → «Перенос вступительных испытаний»; programs-catalog-load → «Стабильные идентификаторы»
> arch: Services/CatalogStore
> files: M/infrastructure/persistence/catalog-store.ts; M/infrastructure/persistence/catalog-store.spec.ts; M/application/build-load-report.ts; M/application/build-load-report.spec.ts; M/load-catalog.integration.spec.ts; M/application/test-doubles.ts

- [x] 3.1 TDD: `CatalogStore` пишет `program_exams` (код базы резолвится по `admission_bases`, `null` — без базы) и `source_id` программ и курсов в той же транзакции.
  - `program_exams` входит в проверку пустоты и в `TRUNCATE` при `--replace`, в порядке, совместимом с FK.
  - Перенос эмбеддингов по хешу не меняется.

  Тесты: `M/infrastructure/persistence/catalog-store.spec.ts` (DB, ParadeDB), включая «повторный запуск без флага» с непустой `program_exams`. Реализация: `catalog-store.ts`. Готово, когда DB-тесты green и typecheck проходит.
- [x] 3.2 TDD: в отчёте загрузки появляется счётчик `program_exams` (план и запись) в консольной сводке и JSON. Интеграционный тест загрузки на фикстурах проверяет:
  - испытания программы с `exam.grade11.required` записаны;
  - `--replace` того же источника сохраняет `source_id` программы и курса.

  `InMemoryCatalogStore` поддерживает новую таблицу.

  Тесты: `M/application/build-load-report.spec.ts`, `M/load-catalog.integration.spec.ts`. Реализация: `build-load-report.ts`, `test-doubles.ts`. Готово, когда тесты green и typecheck проходит.

## 4. backend, домен поиска и деталей: фильтры, справочники, порты
> track: backend
> depends: —
> specs: programs-catalog-search → «Вход инструмента поиска»; programs-catalog-search → «Фильтры поиска»; programs-catalog-search → «Фильтры чужого типа»; programs-catalog-search → «Подсказки ослабления фильтров»; programs-catalog-details → «Вход инструмента деталей»
> arch: Value Objects/CatalogFilter; Value Objects/FormatGroup; Value Objects/RankedCandidate; Value Objects/RelaxHints; Value Objects/SearchOutcome; Value Objects/DetailsSection; Value Objects/CatalogId; Entities/CatalogCard; Entities/CatalogDetailsRecord; Services/CatalogSearchQueryPort; Services/CatalogDetailsQueryPort; Services/RerankerPort
> files: M/domain/search/**; M/domain/details/**; M/domain/catalog-id.ts; M/domain/catalog-id.spec.ts; M/domain/ports/catalog-search-query.port.ts; M/domain/ports/catalog-details-query.port.ts; M/domain/ports/reranker.port.ts; M/application/search-test-doubles.ts

- [x] 4.1 TDD: справочник групп форм по таблице design.md D7.
  - Тест читает seed `backend/db/migrations/048_catalog_dictionaries.sql` и проверяет: каждый код формы входит хотя бы в одну группу или в явный список «без группы», неизвестных кодов нет.

  Тесты: `M/domain/search/format-groups.spec.ts`. Реализация: `format-groups.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 4.2 TDD: `CatalogFilter.create(kind, filters)`.
  - Разделяет фильтры на фильтры сущности и варианта (D6).
  - При `kind='any'` с фильтром одного типа сужает тип и возвращает `skippedKind` с именем фильтра.
  - При противоречии (фильтры обоих типов, фильтр чужого типа при явном `kind`) — доменная ошибка с понятным текстом.
  - Пустой запрос без фильтров — ошибка «нужен запрос или фильтр».

  Тесты: `M/domain/search/catalog-filter.spec.ts`. Реализация: `catalog-filter.ts`, ошибки — `M/domain/errors.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 4.3 TDD: чистые функции результата.
  - `buildWhyLine(summary, query)` по D9: префикс 5 символов, без заголовка и строки «Цены», обрезка до 160, без запроса — первая строка «О программе» или «О курсе».
  - `shouldIncludeRelaxHints(total)`: меньше 3.
  - `formatPrice(min, max, kind)`: «в год, первый год» или «за курс».
  - Перечни разделов деталей по сущности (спека «Вход инструмента деталей»).
  - `parseCatalogId`: `ПРГ-NNNN` → программа, `КРС-NNNN` → курс, иначе ошибка с подсказкой формата.

  Тесты: `M/domain/search/why-line.spec.ts`, `card-price.spec.ts`, `M/domain/details/details-sections.spec.ts`, `M/domain/catalog-id.spec.ts`. Реализация: соответствующие файлы. Готово, когда тесты green и typecheck проходит.
- [x] 4.4 Порты и test doubles, без тестов: только объявления.
  - `CatalogSearchQueryPort`, `CatalogDetailsQueryPort`, `RerankerPort` — сигнатуры из architecture.md, «Method Signatures»; абстрактные классы с суффиксом `Port`.
  - `M/application/search-test-doubles.ts`: `InMemoryCatalogSearchQuery` (кандидаты и фасеты из заданных данных), `FakeReranker` (обратный порядок, сценарий ошибки и тайм-аута), `InMemoryCatalogDetailsQuery`.

  Готово, когда typecheck и lint проходят.

## 5. backend, OpenRouter: реранкинг, тайм-аут эмбеддинга, конфигурация
> track: backend
> depends: 4
> specs: programs-catalog-search → «Модель реранкинга в конфигурации»; programs-catalog-search → «Деградация при сбое внешних моделей»
> arch: Services/RerankerPort; Services/EmbeddingClientPort
> files: M/infrastructure/openrouter/reranker.ts; M/infrastructure/openrouter/reranker.spec.ts; M/infrastructure/openrouter/embedding-client.ts; M/infrastructure/openrouter/embedding-client.spec.ts; M/domain/ports/embedding-client.port.ts; M/price-policy-rag.config.ts; backend/src/shared/config/env.schema.ts; backend/.env.example

- [x] 5.1 TDD: `Reranker` (D8).
  - `POST {baseUrl}/rerank`, тело `{ model, query, documents, top_n }`, заголовок `Authorization`.
  - Ответ проверяется zod (`results[].index`, `results[].relevance_score`) и сортируется по оценке.
  - Документы обрезаются до `rerankDocumentChars`.
  - Ошибка HTTP, невалидный ответ и `AbortSignal` дают типизированную ошибку реранкинга.
  - `fetchImpl` подменяется в тестах, реальных вызовов нет.

  Тесты: `M/infrastructure/openrouter/reranker.spec.ts`. Реализация: `reranker.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 5.2 TDD: `EmbeddingClient.embed(texts, signal?)` прерывается по `AbortSignal` с ошибкой, которую use case распознаёт как тайм-аут. Существующее поведение загрузчика (батчи, повторы) не меняется.

  Тесты: `M/infrastructure/openrouter/embedding-client.spec.ts`. Реализация: `embedding-client.ts`, порт. Готово, когда тесты green и typecheck проходит.
- [x] 5.3 Конфигурация, без тестов: значения.
  - `env.schema.ts`: `CATALOG_RERANK_MODEL` с умолчанием `cohere/rerank-v3.5`; строка в `.env.example`.
  - `M/price-policy-rag.config.ts`: `embeddingTimeoutMs: 2500`, `rerankTimeoutMs: 3000`, `rerankDocumentChars: 2000`, `rerankCandidates: 30`, `bm25Candidates: 40`, `vectorCandidates: 40`, `rrfK: 60`, `maxToolResponseChars`, `CATALOG_AGENT_CONFIG` (модель как `SHEETS_QA_CONFIG.model`, `maxSteps: 10`, `timeoutMs: 25000`).

  Готово, когда typecheck и lint проходят.
- [x] 5.4 **Ручной шаг пользователя**: проверить rerank-эндпоинт OpenRouter одним запросом.
  - Исполнитель кладёт в отчёт готовую команду `curl` (без ключа в тексте, ключ из `$OPENROUTER_API_KEY`) и точные id моделей из списка OpenRouter.
  - Пользователь подтверждает путь `/rerank` и формат ответа. Если формат другой, исправляется только `reranker.ts` и его тест.

## 6. backend, SQL поиска: `CatalogSearchQuery`
> track: backend
> depends: 1, 4
> specs: programs-catalog-search → «Фильтры поиска»; programs-catalog-search → «Ранжирование по смыслу»; programs-catalog-search → «Карточка в выдаче»; programs-catalog-search → «Фасеты выдачи»; programs-catalog-search → «Подсказки ослабления фильтров»
> arch: Services/CatalogSearchQueryPort
> files: M/infrastructure/persistence/catalog-search-query.ts; M/infrastructure/persistence/catalog-search-sql.ts; M/infrastructure/persistence/catalog-search-query.spec.ts; M/infrastructure/persistence/catalog-search.fixtures.ts

- [x] 6.1 TDD: предикаты фильтров (D6) в одном CTE.
  - Фильтры сущности.
  - `EXISTS` по вариантам: форма, база и цена на одном варианте. Цена программы — `first_year`/`standard`, цена курса — `full`, иначе `lump_sum`.
  - Пустые атрибуты при фильтре не проходят.
  - `findFiltered` с сортировкой `price_asc`/`title` и `limit`.

  DB-фикстура — небольшой набор программ и курсов через SQL-вставки. Сценарии «Условия на одном варианте», «Курс без формата».

  Тесты: `catalog-search-query.spec.ts` (DB, ParadeDB). Реализация: `catalog-search-sql.ts`, `catalog-search-query.ts`. Готово, когда DB-тесты green и typecheck проходит.
- [x] 6.2 TDD: `findCandidates(filter, query, vector, model, limit)` — один запрос (D5).
  - Отфильтрованные документы.
  - BM25: `summary ||| query`, `pdb.score`, top-40.
  - Вектор: `MATERIALIZED` CTE, точный порядок `<=>`, только документы с `embedding_model = model`, top-40.
  - RRF с k = 60, top-30 вместе с `summary`.
  - При `vector = null` — только BM25.

  Тест проверяет: запись, найденная только векторно, попадает в кандидаты; фильтр отсекает запись с лучшим BM25. `SET paradedb.planner_warnings = off` в сессии запроса.

  Тесты: `catalog-search-query.spec.ts`. Реализация: те же файлы. Готово, когда DB-тесты green и typecheck проходит.
- [x] 6.3 TDD: `countFacets`, `loadCards`, `countRelaxHints`.
  - `countFacets`: `total` и фасеты по типу, уровню, группе форм, организации, виду курса, не больше 10, по убыванию.
  - `loadCards`: данные карточек — заголовок, подзаголовок, формы и цены только подходящих вариантов, `source_id`.
  - `countRelaxHints`: одним запросом `count(*) FILTER` — без каждого заданного фильтра (для фильтров варианта `EXISTS` без исключённого условия) и `unknown_values` по пустым атрибутам.

  Сценарий «Слишком дешёвый курс».

  Тесты: `catalog-search-query.spec.ts`. Реализация: те же файлы. Готово, когда DB-тесты green и typecheck проходит.

## 7. backend, SQL деталей: `CatalogDetailsQuery`
> track: backend
> depends: 1, 4
> specs: programs-catalog-details → «Состав разделов»; programs-catalog-details → «Пустые разделы и неизвестные id»
> arch: Services/CatalogDetailsQueryPort
> files: M/infrastructure/persistence/catalog-details-query.ts; M/infrastructure/persistence/catalog-details-query.spec.ts

- [x] 7.1 TDD: `resolveIds(entity, ids)` — по `source_id`. Ненайденные не попадают в результат.

  Тесты: `catalog-details-query.spec.ts` (DB). Реализация: `catalog-details-query.ts`. Готово, когда DB-тесты green и typecheck проходит.
- [x] 7.2 TDD: `loadSections(entity, ids, groups)` — по одному запросу на группу для всех `ids`, без N+1. Группы (D10, спека «Состав разделов»):
  - `overview`;
  - `prices` программы (варианты × цены по периодам и видам, форма, база, срок, заметки) и курса (тариф, форма, срок, часы, цены по видам);
  - `exams` (база, вид, текст);
  - текстовые разделы из `program_info`/`course_info`;
  - `qualification`;
  - `documents`.

  Тесты: `catalog-details-query.spec.ts`. Реализация: `catalog-details-query.ts`. Готово, когда DB-тесты green и typecheck проходит.

## 8. backend, use cases: поиск и детали
> track: backend
> depends: 4
> specs: programs-catalog-search → «Ранжирование по смыслу»; programs-catalog-search → «Деградация при сбое внешних моделей»; programs-catalog-search → «Фильтры чужого типа»; programs-catalog-search → «Подсказки ослабления фильтров»; programs-catalog-details → «Пустые разделы и неизвестные id»; programs-catalog-details → «Сравнение нескольких записей»
> arch: Services/SearchCatalogUseCase; Services/GetCatalogDetailsUseCase; Value Objects/SearchOutcome
> files: M/application/use-cases/search-catalog.use-case.ts; M/application/use-cases/search-catalog.use-case.spec.ts; M/application/use-cases/get-catalog-details.use-case.ts; M/application/use-cases/get-catalog-details.use-case.spec.ts

- [x] 8.1 TDD: `SearchCatalogUseCase.execute` по конвейеру D5 на test doubles группы 4.
  - Эмбеддинг и фасеты запускаются параллельно.
  - Кандидаты, затем реранкинг top-30 и карточки top-`limit` с `why`.
  - Без `query` — `findFiltered` и `price_asc`, без эмбеддинга и реранкинга.
  - `relax_hints` при `total < 3`.
  - Пометка `skippedKind`.
  - Тайминги шагов в результате для замера.

  Тесты: `search-catalog.use-case.spec.ts`. Реализация: `search-catalog.use-case.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 8.2 TDD: деградация.
  - Ошибка или тайм-аут эмбеддинга → BM25 и `degraded: ['embedding']`.
  - Ошибка реранкинга → порядок RRF и `degraded: ['rerank']`.
  - Нет ключа OpenRouter → оба шага пропущены.
  - Предупреждение в лог (`PinoLogger`, без текста запроса, поле `err`).
  - Поиск не бросает исключение из-за внешних моделей.

  Тесты: `search-catalog.use-case.spec.ts`. Реализация: тот же файл. Готово, когда тесты green и typecheck проходит.
- [x] 8.3 TDD: `GetCatalogDetailsUseCase.execute`.
  - Разбор id, `overview` всегда.
  - Записи в порядке `ids`, «нет данных» для пустого раздела, `not_found`.
  - Недопустимый раздел для сущности — доменная ошибка с перечнем разделов.

  Тесты: `get-catalog-details.use-case.spec.ts`. Реализация: `get-catalog-details.use-case.ts`. Готово, когда тесты green и typecheck проходит.

## 9. backend, агент каталога: инструменты, промпт, возможность, Nest-модуль
> track: backend
> depends: 5, 6, 7, 8
> specs: programs-catalog-search → «Вход инструмента поиска»; programs-catalog-search → «Карточка в выдаче»; programs-catalog-details → «Вход инструмента деталей»; programs-catalog-agent → «Возможность агента каталога»; programs-catalog-agent → «Поведение агента»; programs-catalog-agent → «Контракт ответа агента»; programs-catalog-agent → «Бюджет времени»
> arch: Services/createCatalogTools; Services/CatalogAgentCapability; Services/PricePolicyRagModule
> files: M/interface/agent/catalog-tool-schemas.ts; M/interface/agent/catalog-tool-schemas.spec.ts; M/interface/agent/catalog-tools.ts; M/interface/agent/catalog-tool-budget.ts; M/interface/agent/catalog-tool-budget.spec.ts; M/interface/agent/catalog-agent-prompt.ts; M/interface/agent/catalog-agent.capability.ts; M/interface/agent/catalog-agent.capability.spec.ts; M/price-policy-rag.module.ts; backend/src/shared/agent-capability/agent-capability-tokens.ts

- [x] 9.1 TDD: zod-схемы инструментов `search_catalog` и `get_details`.
  - Enum фильтров и разделов строятся из констант домена (группа 4); лишние поля запрещены; границы `limit`, `ids` и `fields`.
  - Ошибка валидации или доменная ошибка возвращается модели текстом с допустимыми значениями, а не исключением.
  - Бюджет ответа (образец — `vocal-ai/interface/agent/tool-response-budget.ts`): карточки отбрасываются с конца с пометкой, длинные разделы деталей обрезаются, `overview` и `prices` защищены.

  Тесты: `catalog-tool-schemas.spec.ts`, `catalog-tool-budget.spec.ts`. Реализация: `catalog-tool-schemas.ts`, `catalog-tool-budget.ts`, `catalog-tools.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 9.2 TDD: `CatalogAgentCapability` (D11).
  - `name = 'catalog'`, `mode = 'isolated'`, ровно два инструмента.
  - `createAgent` обёрнут лимитом шагов и тайм-аутом из `CATALOG_AGENT_CONFIG`. По тайм-ауту возвращается текст «Не успел найти ответ за отведённое время, уточните запрос».
  - Описание возможности перечисляет темы и просит передавать критерии и `source_id` прошлых записей.
  - Промпт содержит правила спеки «Поведение агента» и блок «Записи:».

  Тест проверяет ключевые фразы промпта и описания, состав инструментов, срабатывание тайм-аута на фейковой медленной модели.

  Тесты: `catalog-agent.capability.spec.ts`. Реализация: `catalog-agent-prompt.ts`, `catalog-agent.capability.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 9.3 Nest-модуль, без тестов: проводка DI.
  - `PricePolicyRagModule`: провайдеры `CatalogSearchQueryPort` и `CatalogDetailsQueryPort` (`PG_POOL`), `EmbeddingClientPort`, `RerankerPort` (ключ и базовый URL из `ConfigService`), use cases, `CATALOG_AGENT_CAPABILITY` с `createChatModel(config, CATALOG_AGENT_CONFIG.model)`.
  - Токен `CATALOG_AGENT_CAPABILITY` — в `agent-capability-tokens.ts`.
  - CLI загрузчика модуль не использует.

  Готово, когда typecheck, lint и старт приложения (`npm run start:dev`, лог без ошибок DI) проходят.

## 10. backend, assistant: переключение чата на агента каталога
> track: backend
> depends: 9
> specs: programs-catalog-agent → «Переключение чата с агента по ценам»; programs-catalog-agent → «Возможность агента каталога»
> arch: Services/AgentProfileFactory; Services/buildOrchestratorPrompt
> files: A/infrastructure/agent-profile-factory.ts; A/infrastructure/agent-profile-factory.spec.ts; A/infrastructure/agent-profile-factory.append-message.spec.ts; A/infrastructure/orchestrator-prompt.ts; A/infrastructure/orchestrator-prompt.spec.ts; A/assistant.module.ts; backend/src/app.module.ts

- [x] 10.1 TDD: `AgentProfileFactory` получает `catalog` вместо `sheetsQa`. Профиль веб-чата содержит специалистов `catalog`, `tasks`, `meetings`, `vocal-ai` и не содержит `sheets_qa`. Профиль Telegram не изменился. Существующие тесты фабрики обновлены под новую зависимость.

  Тесты: `A/infrastructure/agent-profile-factory.spec.ts` (+ `append-message.spec.ts`). Реализация: `agent-profile-factory.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 10.2 TDD: промпт оркестратора (D12).
  - Правила «по ценам» обобщены до «программы, курсы, цены и поступление».
  - Добавлено правило передавать агенту каталога `source_id` из блока «Записи:» прошлого ответа.
  - Блок «Записи:» не показывается пользователю.

  Тесты: `A/infrastructure/orchestrator-prompt.spec.ts`. Реализация: `orchestrator-prompt.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 10.3 Проводка модулей, без тестов: DI.
  - `assistant.module.ts` импортирует `PricePolicyRagModule` и инжектит `CATALOG_AGENT_CAPABILITY` вместо `SheetsQaModule`/`SHEETS_QA_AGENT_CAPABILITY`.
  - `AppModule` подключает `PricePolicyRagModule`, `SheetsQaModule` остаётся.
  - Тесты `backend/src/modules/sheets-qa` проходят без изменений.

  Готово, когда typecheck, lint, `npx vitest run src/modules/sheets-qa src/modules/assistant` и старт приложения проходят.

## 11. backend, эталонный набор и замер
> track: backend
> depends: 5, 6, 8
> specs: programs-catalog-agent → «Эталонный набор и замер»
> arch: Services/runSearchEval
> files: backend/scripts/catalog-search-eval/questions.json; backend/scripts/catalog-search-eval/cli.ts; backend/scripts/catalog-search-eval/eval-metrics.ts; backend/scripts/catalog-search-eval/eval-metrics.spec.ts; backend/package.json; backend/.gitignore

- [x] 11.1 TDD: метрики замера `hitAt(k)`, `meanReciprocalRank`, `percentile(p50/p95)` по шагам, разбор флагов `--rerank-model`, `--no-rerank`, `--only <n>` с ошибкой на неизвестный флаг.

  Тесты: `backend/scripts/catalog-search-eval/eval-metrics.spec.ts`. Реализация: `eval-metrics.ts`. Готово, когда тесты green и typecheck проходит.
- [x] 11.2 CLI замера, без тестов: тонкая обвязка над `SearchCatalogUseCase` и метриками.
  - `npm run catalog:search-eval` (`node --use-env-proxy --import tsx scripts/catalog-search-eval/cli.ts`).
  - Сборка зависимостей вручную, как в `scripts/catalog-load/cli.ts`.
  - Консольная сводка и JSON в `M/data/search-eval/<ISO-время>.json`, каталог в `.gitignore`.

  Готово, когда typecheck и lint проходят и `--help` печатает флаги.
- [x] 11.3 Эталонный набор, без тестов: данные. `questions.json` — не меньше 30 вопросов по категориям D13:
  - `criteria` — 8;
  - `broad` — 5;
  - `name` — 4 (название или код направления);
  - `course` — 6;
  - `price` — 4;
  - `exam` — 3.

  Ожидаемые `source_id` подобраны по данным dev-БД (5433, только чтение `SELECT`). В отчёте — таблица вопросов с обоснованием ожидаемых записей для проверки пользователем.

  Готово, когда файл — валидный JSON по схеме, которую проверяет CLI.
- [ ] 11.4 **Ручной шаг пользователя**: после перезаливки (группа 12) запустить `npm run catalog:search-eval -- --no-rerank` и с 2–3 моделями реранкинга. Выбрать модель по hit@8, MRR и p95, записать её в `CATALOG_RERANK_MODEL` и в умолчание `env.schema.ts`.

## 12. Интеграционная проверка и документация
> track: integration
> depends: 3, 10, 11
> specs: programs-catalog-agent → «Бюджет времени»; programs-catalog-load → «Перенос вступительных испытаний»
> arch: Services/PricePolicyRagModule
> files: backend/CLAUDE.md; backend/src/modules/price-policy-rag/README.md; backend/.env.example

- [x] 12.1 Документация, без тестов.
  - `backend/CLAUDE.md`, раздел «Каталог программ»: миграция `052`, поиск и агент, переменная `CATALOG_RERANK_MODEL`, `npm run catalog:search-eval`, порядок перезаливки после деплоя, откат переключения (design.md, Migration Plan).
  - Ссылки на `programs-catalog-core` поправить на архивный путь `openspec/changes/archive/2026-11-23-programs-catalog-core/`.
  - `M/README.md`: инструменты агента и их ответы.

  Готово, когда в документах нет ссылок на несуществующие пути.
- [x] 12.2 Регрессия, без тестов: `npm test`, `npm run typecheck`, `npm run lint` в `backend/` один раз, DB-тесты на ParadeDB. Готово, когда всё зелёное. Пропущенные DB-тесты перечислить.
- [x] 12.3 **Ручной шаг пользователя**: применить миграции на 5433, затем выполнить `npm run catalog:load -- --dry-run` (в отчёте есть счётчик `program_exams`, около 400 строк), `npm run catalog:load -- --replace` и при необходимости `--embeddings-only`. Проверить:
  - `select count(*) from program_exams`;
  - что у всех программ и курсов заполнен `source_id`;
  - что после второго `--replace --skip-embeddings` программа `ПРГ-0001` находится по тому же `source_id`.
- [x] 12.4 **Ручной шаг пользователя**: в веб-чате задать 5 вопросов из эталонного набора (конкретные условия, широкий, курс, цена, экзамены) и уточнение «а сколько стоит вторая?». Ответы приходят до 15 с, отвечает агент каталога, уточнение использует `id` без повторного поиска (видно в трассе или логах).

## 13. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12

- [x] 13.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 13.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

# backend (NestJS, пакет `audit-agent`)

Код-стайл и логирование — `.claude/rules/code-style.md` и `.claude/rules/logging.md` (подключаются автоматически для `backend/src/**`).

## Структура

- `src/modules/<module>/` — модули по DDD/hexagonal:
  - `domain/` — сущности, value objects, ошибки домена (`errors.ts`), порты (`domain/ports/*.port.ts`); без зависимостей от NestJS и инфраструктуры.
  - `application/` — use cases (`*.use-case.ts`).
  - `spec/` — тесты модуля, повторяют его структуру; `spec/e2e/` — сквозные, `spec/support/` — test doubles и фикстуры (правило «Размещение тестов» в `.claude/rules/code-style.md`). Старые тесты рядом с кодом переносятся по мере правок модуля.
  - `infrastructure/` — адаптеры портов (`slonik-*.repository.ts`, клиенты внешних API).
  - `interface/` — HTTP (`interface/http/*.controller.ts`, `*.schemas.ts` на Zod), маппинг ошибок в статусы (`*-error-status.ts`).
  - `<module>.module.ts`, токены DI — `<module>.tokens.ts`.
- `src/shared/` — общее: `ddd`, `errors`, `http`, `config` (`env.schema.ts` — только секреты, URL, `NODE_ENV` и `APP_ENV`; `defineModuleConfig`, `configProfile` — профиль по `APP_ENV` (`dev`/`prod`, задаёт Helm), без него по `NODE_ENV`; остальные настройки — в `<module>.config.ts` модулей), `logger`, `queue`, `realtime`, `outbox`, `testing`, `people`, `client` (`ClientId` — клиент запроса, общий для `assistant` и `transcription`).
- `src/database/postgres` — Slonik-пул и мигратор; тесты миграций `*-migration.spec.ts`.
- `db/migrations/NNN_<name>.sql` — SQL-миграции, применяются при старте по порядку. Новый номер = последний + 1 (`ls db/migrations | tail -1`).

## Тесты

- Vitest, файлы `*.spec.ts` в `src/modules/<module>/spec/` (новые тесты — только там). Один файл: `npx vitest run src/modules/auth/spec/application/x.spec.ts`.
- Тесты с реальной БД (миграции, `postgres-*.repositories.spec.ts`) пропускаются без `PROGRAMS_ETL_TEST_ADMIN_URL`. Локально:
  - PostgreSQL поднят локально на `localhost:5432`. Admin URL — `POSTGRES_URL` из `backend/.env` с базой `/postgres` вместо рабочей;
  - запуск: `PROGRAMS_ETL_TEST_ADMIN_URL="$(grep '^POSTGRES_URL=' .env | cut -d= -f2- | sed -E 's#/[^/?]+(\?|$)#/postgres\1#')" npx vitest run <путь>`;
  - тестовой PostgreSQL нужны расширения `vector` и `pg_search` (ParadeDB) и `shared_preload_libraries = 'pg_search'` (миграция 047 бинарники не ставит; без них падают все DB-тесты, применяющие миграции). Dev-БД из `docker compose` (ParadeDB, порт 5433, `npm run infra:up`) их содержит;
  - проверка сервера: `SELECT name, default_version FROM pg_available_extensions WHERE name IN ('vector','pg_search');`. Если база не отвечает или расширений нет — не подбирай другие URL: верни, что DB-тесты не прогнаны.
- Порядок проверки: `npx vitest run <свои файлы>` → `npm run typecheck` → `npm run lint`; полный `npm test` — один раз в конце.

## Ветки и деплой в GitLab

GitLab: `lab.syndev.ru/webdevelopers/kd-ai-agents/backend`, remote `backend` (корень репозитория — эта папка). Правила относятся к GitLab, не к веткам монорепозитория в GitHub.

Порядок: `ITSYNRU-*` -> `develop` -> `master`. **Никогда не вливать `ITSYNRU-*` сразу в `master`.**

| Ветка | Назначение | Пуш запускает |
|---|---|---|
| `ITSYNRU-<номер>` | одна задача, ветки ведутся параллельно | деплой на отдельный стенд ветки |
| `develop` | общая ветка готовых задач | деплой на общий dev-стенд |
| `master` | production | деплой на prod |
| `release-*`, `hotfix-*` | разрешены пайплайном; в обычной работе хватает `develop` и `master` | деплой на отдельный стенд ветки |

- Новая задача: ветка `ITSYNRU-<номер>` от свежего `develop`, merge request в `develop`, проверка на dev-стенде, затем merge request `develop` -> `master`.
- Имя начинается ровно с `ITSYNRU-`, `release-` или `hotfix-` (регистр важен). Для других имён (`dev`, `feature/*`) пайплайн не запускается.
- Пуш в `develop` и `master` — это деплой: только по явной просьбе пользователя.
- Стенд ненужной ветки удаляется вручную: job `destroy:dev`.
- Ветки GitLab не отправлять в GitHub (`origin`): в них `.helm/values.yaml` и `.helm/secret-values.yaml` с секретами. Эти файлы в монорепозиторий не коммитить.
- В коммиты для GitLab не добавлять `Co-Authored-By: Claude`.

## Баги портала (`src/modules/portal`)

Сотрудник сообщает о проблеме агента, разработчик ведёт баг по статусам. Таблицы `portal_bugs`, `portal_bug_comments` (миграция 037; откат: `DROP TABLE portal_bug_comments; DROP TABLE portal_bugs;`).

- Статусы: `open`, `in_progress`, `resolved`, `wont_fix`. Переходы — `BUG_TRANSITIONS` в `domain/bug-status.ts`: open -> in_progress, wont_fix; in_progress -> resolved, wont_fix, open; resolved и wont_fix -> in_progress. `wont_fix` требует причину (1-2000 символов), при уходе из него причина очищается. Гонка смены статуса -> 409.
- Эндпоинты (префикс `/portal`): `POST /bugs`; `GET /bugs/my`; `GET /bugs/queue?status` (developer); `GET /bugs/:id` (автор или developer, чужой -> 404); `POST /bugs/:id/status` (developer); `GET|POST /bugs/:id/comments`; `PATCH /bugs/:id/comments/:commentId` (автор комментария, окно 15 минут). `my` и `queue` объявлены до `:id`.
- События: `portal.bug_reported`, `portal.bug_status_changed`, `portal.bug_comment_posted`; уведомления `bug.reported`, `bug.status-changed`, `bug.comment-added` (цель `bug`). Автору не шлются уведомления о собственных действиях.
- Контракт с порталом: `interface/http/bug-contract.spec.ts` (фикстуры в `portal/src/test/contract/bug-*.json`, обновление `UPDATE_CONTRACT=1`).

## Инструкции агентов и доступ продуктов (`src/modules/portal`)

Инструкция агента (Markdown) и справочная пометка «Доступно: отделы» у продукта. Таблицы `portal_agent_guides`, `portal_product_departments` (миграция 038; откат: `DROP TABLE portal_product_departments; DROP TABLE portal_agent_guides;`).

- Эндпоинты (префикс `/portal`): `GET /agents/:id/guide` (любой вошедший; архивный агент -> 404); `PUT /agents/:id/guide` `{ body }` (developer; trim, пусто -> удаление, >50000 -> 400, архив -> 409 `PORTAL_AGENT_ARCHIVED`); `PUT /products/:id/departments` `{ departmentIds }` (admin; замена набора целиком, id отделов текстовые, неизвестный отдел -> 404 `PORTAL_DEPARTMENT_NOT_FOUND`). `GET /catalog` отдаёт `departments` у продукта и у продуктов агента.
- Пометка справочная: права по отделу не проверяются. Удаление отдела каскадно (`ON DELETE CASCADE`) снимает пометки.
- Контракт с порталом: `interface/http/guides-contract.spec.ts` (фикстуры `portal/src/test/contract/{guide-responses,product-departments-response,catalog-departments-response}.json`, обновление `UPDATE_CONTRACT=1`).

## Агент портала (`src/modules/portal`)

Специалист `portal` в профиле «приложение» ассистента: каталог, заявки и изменения каталога через чат (CC). Миграций нет; откат: убрать `portal` из списка профиля в `assistant/infrastructure/agent-profile-factory.ts` (и импорт `PortalModule` в `assistant.module.ts`), новые эндпоинты можно оставить.

- Новые эндпоинты (префикс `/portal`): `POST /products` и `PATCH /products/:id` `{ name }` (admin); `POST /agents` `{ name, productIds }` и `PATCH /agents/:id` `{ name?, productIds? }` (developer); `PATCH /skills/:id` `{ name?, description? }` (developer). 400 пустое название/набор продуктов/PATCH без полей; 404 неизвестный продукт, агент, навык; 409 занятое название (регистр и пробелы не важны) или архивная сущность.
- Роли: единая политика в `domain/portal-action-policy.ts` (`PORTAL_ACTION_ROLES`); `portal-action-policy.spec.ts` сверяет её с `@Roles` контроллеров. Инструменты берут свежие роли через порт `PortalActorRoles` на каждый вызов; use case'ы роли не проверяют. Отказ: «действие доступно только …», данные не меняются.
- Инструменты (`interface/agent/portal-tools.ts`): `get_catalog`, `get_agent_guide`, `get_archive`, `list_departments`, `submit_request`, `list_my_requests`, `get_request`, `create_product`, `update_product`, `set_product_departments`, `create_agent`, `update_agent`, `archive_agent`, `restore_agent`, `create_skill`, `update_skill`, `change_skill_status`, `archive_skill`, `restore_skill`, `save_agent_guide`. Удаления, take/accept/reject заявок, багов, комментариев и вложений нет. Подтверждение изменений — правилами скилла `catalog-changes`, без серверного черновика.
- Возможность: `PortalAgentCapability` (`name='portal'`, `mode='fork'`, токен `PORTAL_AGENT_CAPABILITY`), модель — `PORTAL_AGENT_CONFIG` в `portal.config.ts`. Сквозной тест: `portal-flow.e2e.spec.ts`. Начальное наполнение и примеры фраз: `openspec/changes/portal-agent-tools/runbook.md`.

## Восстановление пароля (`src/modules/auth`)

Запрос сотрудника на сброс пароля через администратора. Таблица `auth_password_reset_requests` (миграция `046`; откат: `DROP TABLE auth_password_reset_requests;`): `id`, `user_id`, `status`, `comment`, `created_at`, `last_requested_at`, `closed_at`, `closed_by`; частичный уникальный индекс `UNIQUE (user_id) WHERE status='open'`, индекс `(status, created_at)`.

- Статусы и переходы: `open` -> `completed` (админ сбросил пароль), `rejected` (админ отклонил), `cancelled` (сотрудника уволили, `closed_by` пуст). Повторный запрос при открытом обновляет `last_requested_at` и комментарий (touch), второго запроса и события нет.
- Эндпоинты: `POST /auth/password-reset-requests` `{ login, comment? }` (публичный, всегда 202 `{ status: 'accepted' }`, в том числе для неизвестного/уволенного логина; 400 на невалидное тело; 429 + `Retry-After`; лимиты как у входа, но отдельные ключи `reset:login:*` / `reset-ip:*`); `GET /admin/password-reset-requests` (admin, только открытые, `limit`, `page` с 0, `employeeId`); `POST /admin/password-reset-requests/:id/reject` (admin; 404 `PASSWORD_RESET_REQUEST_NOT_FOUND`, 409 `PASSWORD_RESET_REQUEST_CLOSED`); `POST /admin/employees/:id/reset-password` (admin; 200 `{ employee, temporaryPassword }`; 404 нет сотрудника, 409 `EMPLOYEE_DISMISSED`, 409 `OWN_PASSWORD_RESET_FORBIDDEN`). Сброс отзывает все сессии, требует смены пароля при входе и закрывает открытый запрос; временный пароль в логи не попадает (`*.temporaryPassword` в редакции).
- Событие `auth.password_reset_requested` `{ requestId, userId, requestedAt }` (только при создании запроса). Уведомление `password-reset.requested` (цель `employee`, id сотрудника) получают активные администраторы, кроме самого сотрудника.
- Увольнение сотрудника отменяет его открытый запрос.
- Контракт с порталом: `interface/http/password-reset-contract.spec.ts` (фикстура `portal/src/test/contract/password-reset-responses.json`, обновление `UPDATE_CONTRACT=1`).

## Роли и права (`src/modules/auth`)

Роли редактируются администратором; подробности (каталог, области, миграция, эндпоинты, ошибки, замер) — `src/modules/auth/README.md`.

- Каталог прав закрытый: `tasks.read|update|delete|create`, `transcripts.read|update`; области `own` < `department`, `subordinates` < `all` (без области только `tasks.create`). Права считаются на сервере на каждый запрос, в токене только системные роли (`rol`: admin/developer).
- Фасад `AccessScopeResolver` (токен `ACCESS_SCOPE_RESOLVER` из `auth.tokens.ts`): `resolve(userId, permission)` -> `OwnerScope`, `effective(userId)`. `tasks` и `transcription` имеют свой порт политики и адаптер, домен `auth` не импортируют.
- Миграция `053_access_roles.sql` (откат в комментарии к файлу): `auth_roles`, `auth_role_permissions`, `auth_user_roles.role_id`, `auth_user_profiles.manager_id` (удалена миграцией `056_drop_profile_manager.sql`: начальник вычисляется по отделам, область `subordinates` — поддерево отделов, где пользователь руководитель; увольнение снимает руководство).
- Проверка доступа сквозная: `src/modules/auth/access-flow.e2e.spec.ts`; контракт с порталом: `roles-contract.spec.ts` (`UPDATE_CONTRACT=1`). Любой e2e-тест, поднимающий `TasksModule` или модуль расшифровок с заглушкой `AuthModule`, обязан подставить провайдер `ACCESS_SCOPE_RESOLVER` в заглушку.
- Замер: `PROGRAMS_ETL_TEST_ADMIN_URL=... node --import tsx scripts/access-bench/cli.ts`.

## Оргструктура для агента (`auth`, `assistant`, `tasks`, `vocal-ai`)

Подробности — `src/modules/auth/README.md`, `src/modules/assistant/README.md`, `src/modules/tasks/README.md`. Миграций и HTTP-изменений нет.

- Инструменты `get_my_org_structure` и `list_org_employees` у роутера профиля «приложение» (`assistant/interface/agent/org-structure-tools.ts`), чтение через `OrgStructureReaderPort` в `auth` (use case'ы `GetOrgPositionUseCase`, `ListOrgEmployeesUseCase`, `ListDepartmentMembersUseCase` экспортируются из `AuthModule`; любая заглушка `AuthModule` в e2e обязана их подставить). Email не отдаётся.
- `search_tasks` принимает `departmentIds`, `assigneeIds`, `excludeMe`; задача отдела = ответственный активный сотрудник отдела; видимость по `tasks.read`, при неполной области `partial: true` (`SearchPeopleTasksUseCase`).
- `vocal_ai_aggregate` и `vocal_ai_search_calls` принимают `employeeIds`, `excludeMe` (по `ctx.userId`); ответ содержит `unlinked`, исход `no_linked_employees`; `get_current_time` (`ClockPort`, `MoscowCalendar`) даёт границы относительных периодов.
- Сквозной тест без модели (нужна БД): `src/modules/assistant/org-structure-flow.e2e.spec.ts`.

## Каталог программ (`price-policy-rag`)

Таблицы каталога программ и курсов и поисковые документы. Код загрузчика — в `src/modules/price-policy-rag/` (подраздел «Загрузчик»). Подробности: `openspec/changes/archive/2026-11-23-programs-catalog-core/design.md`, маппинг колонок листа — `openspec/changes/archive/2026-11-23-programs-catalog-core/field-mapping.md`.

| Миграция | Содержимое |
|---|---|
| 047 `catalog_extensions` | расширения `vector`, `pg_search` |
| 048 `catalog_dictionaries` | справочники `program_levels`, `study_formats`, `admission_bases`, `course_kinds` с начальными значениями |
| 049 `catalog_programs` | `organisation`, `qualification_project`, `program_info`, `programs`, `program_offers`, `offer_prices` |
| 050 `catalog_courses` | `course_info`, `courses`, `course_offers`, `course_prices` |
| 051 `catalog_search_documents` | `search_documents` (BM25 `paradedb`, `vector(1536)` + HNSW) |
| 052 `catalog_exams_source_ids` | `program_exams` (вступительные испытания), `programs.source_id`, `courses.source_id` (`text UNIQUE null`) |

- Расширения `vector` и `pg_search` должны быть установлены на сервере заранее (`shared_preload_libraries = 'pg_search'`, перезапуск); проверка — запрос из раздела «Тесты».
- Откат (design.md, Migration Plan): откатить приложение, затем вручную `DROP TABLE search_documents, course_prices, course_offers, courses, course_info, offer_prices, program_offers, programs, program_info, qualification_project, organisation, course_kinds, admission_bases, study_formats, program_levels;` и `DELETE FROM schema_migrations WHERE name BETWEEN '047' AND '052';`. Расширения можно оставить.
- Migration Plan: 1) до мержа поставить `vector` и `pg_search` на локальную БД 5432 и прод; 2) dev: `docker compose up -d postgres` поднимает ParadeDB на новом volume `pgdata_paradedb`, приложение применяет `001`–`051`; 3) деплой: `047`–`051` применяются при старте, таблицы пустые до первого запуска загрузчика; 4) откат — см. выше.

### Загрузчик

Разовая загрузка каталога из Google-таблиц в БД. Логика — `src/modules/price-policy-rag/` (domain/application/infrastructure), точка входа — `scripts/catalog-load/cli.ts`; модуль не подключён в AppModule, `process.env` в модуле не читается. Подробности и решения D1–D14: `openspec/changes/archive/2026-11-23-programs-catalog-load/design.md`.

- Команда: `npm run catalog:load -- [--dry-run] [--replace] [--skip-embeddings] [--embeddings-only]`.
  - `--dry-run` — без БД и без OpenRouter, только отчёт.
  - `--replace` — перезаливка непустых таблиц (`TRUNCATE` без CASCADE); эмбеддинги переносятся по `content_hash` и модели.
  - `--skip-embeddings` — записать данные без расчёта эмбеддингов.
  - `--embeddings-only` — досчитать недостающие эмбеддинги, источники не читаются; несовместим с остальными флагами.
- Коды выхода: 0 — успех; 1 — валидация, источник, БД, эмбеддинги, неизвестный флаг или несовместимые флаги; 2 — `CatalogNotEmptyError` (таблицы не пусты, нужен `--replace`).
- Отчёт: консольная сводка и JSON `src/modules/price-policy-rag/data/catalog-load/<ISO-время>-<режим>.json` (каталог в `.gitignore`; секретов и «Демо-доступ» в отчёте нет).
- Переменные окружения: `GOOGLE_SERVICE_ACCOUNT_EMAIL` и `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (поля `client_email` и `private_key` JSON-ключа, переносы в ключе — `\n`), `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `CATALOG_EMBEDDING_MODEL` (по умолчанию `openai/text-embedding-3-small`, вектор 1536).
- Порядок первого запуска: 1) применить миграции `047`–`052`; 2) `npm run catalog:load -- --dry-run` и проверить отчёт; 3) `npm run catalog:load` (запись и эмбеддинги); 4) если эмбеддинги не досчитались (сеть, лимиты, нет ключа) — `npm run catalog:load -- --embeddings-only`.
- Справочники (`program_levels`, `study_formats`, `admission_bases`, `course_kinds`) загрузчик не трогает: коды резолвятся из БД, расхождение с seed `048` — ошибка.
- DB-тесты загрузчика (ParadeDB): `PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://audit:audit@127.0.0.1:5433/postgres npx vitest run src/modules/price-policy-rag`; без переменной пропускаются.

### Снимок каталога (первичная загрузка)

Снимок `db/seeds/catalog-snapshot.json.gz` (gzip-JSON: 12 таблиц каталога, включая `search_documents` с эмбеддингами, и коды справочников) заливается при старте сервера `CatalogSnapshotSeeder` (`interface/startup`), если все таблицы каталога пусты. Работает в любом `NODE_ENV`, проверка и вставка идут в одной транзакции под advisory lock. Непустой каталог не трогается, ошибка пишется в лог и не валит старт.

- Обновить снимок: `npm run catalog:snapshot -- export [--db <url>] [--file <path>] [--without-embeddings]` (по умолчанию `POSTGRES_URL` из `.env`).
- Залить вручную: `npm run catalog:snapshot -- seed [--db <url>]`. Если снимок без эмбеддингов, затем `npm run catalog:load -- --embeddings-only`.
- id справочников переносятся по `code`. Если кода нет в БД, загрузка откатывается (`CatalogSnapshotDictionaryMismatchError`).
- Колонки берутся по пересечению снимка и текущей схемы, так что новые колонки с DEFAULT снимок не ломают. Перезалить непустой каталог: `TRUNCATE` таблиц каталога, затем `seed`.
- DB-тест: `catalog-snapshot.integration.spec.ts` (заливка, сверка выгрузки со снимком, повторный запуск пропускается).

### Поиск и агент каталога

Change `programs-catalog-search-agent`. Агент `catalog` (`mode='isolated'`) отвечает на вопросы по программам и курсам в оркестраторе веб-чата (`AgentProfileFactory`); прежний модуль `sheets-qa` (ответы по xlsx-прайсам) удалён. Модуль `PricePolicyRagModule` подключён в `AppModule`, экспортирует `CATALOG_AGENT_CAPABILITY`. Инструменты и их ответы — `src/modules/price-policy-rag/README.md`.

- Поиск: параллельно эмбеддинг запроса (таймаут 2,5 с) и фасеты; один SQL (BM25 top-40 + вектор top-40 -> RRF k=60 -> top-30); реранкинг OpenRouter `/rerank` (таймаут 3 с); карточки; при `total < 3` подсказки `relax_hints`. Нет эмбеддинга -> только BM25 (`degraded: embedding`), сбой rerank -> порядок RRF (`degraded: rerank`).
- Внешний идентификатор записи — `source_id` (`ПРГ-NNNN`, `КРС-NNNN`); внутренний UUID наружу не отдаётся; запись без `source_id` в поиск не попадает.
- Лимиты агента: `recursionLimit` 10, таймаут обёртки 25 с, цель ответа 15 с, поиск p95 <= 2,5 с. Настройки — `price-policy-rag.config.ts`.
- Переменная `CATALOG_RERANK_MODEL` (по умолчанию `cohere/rerank-v3.5`; `.env.example`).
- Замер качества поиска: `npm run catalog:search-eval -- [--rerank-model <id>] [--no-rerank] [--only <n>] [--related]` (эталон `scripts/catalog-search-eval/questions.json`, отчёты `src/modules/price-policy-rag/data/search-eval/`, в `.gitignore`). Платный, запускается только вручную. `--related` — замер подходящих курсов (12 вопросов `related-questions.json`, оценки реранкера, итог по порогам) для выбора `relatedCoursesMinScore`.
- Цены и документы записи: `GET /catalog/records/:sourceId/offers` (JWT, только чтение, без LLM; 400 `CATALOG_ID_INVALID`, 404 `CATALOG_RECORD_NOT_FOUND`); контракт и разбор документов — README модуля.
- Карточка поиска: `formats_short` (подписи групп форм) рядом с полными `formats`; ответ `search_catalog`: `related_courses` (курсы к любому запросу о программах, отбрасываются последними; `total` агенту не передаётся, есть `has_more`).
- Порядок после деплоя (до работы с чатом, пока у записей нет `source_id`, поиск их не показывает): 1) миграция `052` применяется при старте; 2) `npm run catalog:load -- --dry-run` и проверить счётчик `program_exams` (около 400 строк); 3) `npm run catalog:load -- --replace` (перенос эмбеддингов по `content_hash`, досчёт изменённых ~300 документов); при сбое эмбеддингов — `--embeddings-only`; 4) вручную: замер `catalog:search-eval`, выбор `CATALOG_RERANK_MODEL`.
- Откат: при необходимости `DROP TABLE program_exams; ALTER TABLE programs DROP COLUMN source_id; ALTER TABLE courses DROP COLUMN source_id; DELETE FROM schema_migrations WHERE name LIKE '052%';`; перезалить каталог прежней версией загрузчика.
- MCP-доступ к каталогу на чтение (change `catalog-mcp-readonly`): `POST /mcp` (Streamable HTTP без сессий, `@Public()` + `CatalogMcpTokenGuard`, заголовок `Authorization: Bearer <CATALOG_MCP_TOKEN>`), инструменты `search_catalog` и `get_details` как у агента; `CATALOG_MCP_TOKEN` не задан -> 404, чужой токен/JWT -> 401, `GET`/`DELETE` -> 405. Код `price-policy-rag/interface/mcp/`, подробности - README модуля.

## Редактор каталога (`src/modules/catalog-editor`)

Ручная правка каталога через страницу `/catalog-editor` (статика `static/catalog-editor/`, без сборки) и HTTP `/catalog/editor/**`. Подробности: `src/modules/catalog-editor/README.md`, решения - `openspec/changes/catalog-editor/design.md`.

- Миграции: `059_catalog_dictionaries_editable.sql` (справочники правятся: `sort_order`, `study_format_groups`; остаётся при откате редактора) и `060_catalog_editor.sql` (`catalog_editor_marks`, право `catalog.edit` у `admin`). Откат 060: `DROP TABLE catalog_editor_marks; DELETE FROM auth_role_permissions WHERE permission='catalog.edit'; DELETE FROM schema_migrations WHERE name='060';`, затем убрать модуль из `AppModule`.
- Доступ - право `catalog.edit` (без области) на каждый запрос; версии правок и конфликты 409 - через `catalog_editor_marks`.
- Загрузчик: `catalog:load --replace` при ручных правках завершается кодом 2; `--overwrite-edits` (только с `--replace`) стирает правки и отметки записей, организаций, проектов.
- Справочники (уровни, формы, основы, виды курсов, группы форм) - в БД, единственный источник; `CatalogDictionaryReader` с кешем 30 с (`price-policy-rag`). Названия и порядок значений влияют на тексты поисковых документов: после правки очередь `catalog-editor` пересобирает документы.
- При изменении схемы каталога прогонять `npx vitest run src/modules/catalog-editor` с `PROGRAMS_ETL_TEST_ADMIN_URL`; перед массовыми правками - `npm run catalog:snapshot export`.

## Проверка итогового сочинения (`src/modules/essay-check`)

Публичное API для сайта synergy.ru (без авторизации), описание API — `src/modules/essay-check/README.md`, инструкция для фронтенда сайта — `src/modules/essay-check/FRONTEND.md`.

| Что | Где |
|---|---|
| Маршруты | `POST /essay-checks`, `GET /essay-checks/:id`, `GET /essay-checks/:id/report.pdf` (все `@Public()`) |
| Таблица | `synergy_essay_checks`, миграция `054_synergy_essay_checks.sql`; хранится только текст, не файл |
| Очередь | BullMQ `essay-check`: job `check-essay` (2 попытки), cron `purge-essay-checks` |
| Оценка | один вызов LLM (`OpenRouterEssayGrader`); объём, К5 и итог считает код (`domain/essay-evaluation.ts`); пороги — `domain/essay-rules.ts` |
| Настройки | `essay-check.config.ts` (`ESSAY_CHECK_CONFIG`: лимиты, срок хранения, модель; лимит отправок `rateLimit` только в `production`, в `development` — `null`, без лимита); env `ESSAY_CHECK_*` игнорируется. Из env нужны `OPENROUTER_API_KEY`, Redis, для сайта — домен в `AUTH_ALLOWED_ORIGINS` |

- Сквозной тест: `npx vitest run src/modules/essay-check/essay-check.e2e.spec.ts` (фейковый грейдер, очередь in-process).
- Откат: убрать `EssayCheckModule` из `AppModule`; `DROP TABLE synergy_essay_checks; DELETE FROM schema_migrations WHERE name LIKE '054%';`

## Монитор сайта (`src/modules/site-monitor`)

Change `site-monitor-reports`. Монитор synergy.ru присылает ежедневный отчёт (модель + PNG-снимки блоков), сотрудники с правом `site_monitor.read` читают его, в Telegram-группу уходит одна сводка в день. Эндпоинты, коды ошибок, срок хранения и порядок отправки с примером `curl` — `src/modules/site-monitor/README.md`.

| Что | Где |
|---|---|
| Приём | `POST /site-monitor/ingest/reports` -> `PUT .../shots/...` -> `POST .../publish`, Bearer `SITE_MONITOR_INGEST_TOKEN` (без JWT) |
| Чтение | `GET /site-monitor/runs/...` (JWT + право `site_monitor.read`), снимки `GET /site-monitor/shots/:token` |
| Таблицы | `site_monitor_*` (runs, cards, card_pages, card_blocks, block_shots, pages_added, pages_removed, reliability_pages, digests), миграция `057_site_monitor.sql` |
| Агент | Change `site-monitor-agent`: специалист `site-monitor` (`mode='fork'`, sonnet-5.5) в профиле «приложение» ассистента, 8 инструментов `site_monitor_*` поверх use case'ов чтения (право `site_monitor.read` от имени собеседника), провайдер в `SiteMonitorReadModule`. Change `site-monitor-agent-sql-analytics`: инструмент `site_monitor_query` (один SELECT по представлениям `sm_*`, разбор `libpg-query`, отдельный пул, READ ONLY), миграция `064_site_monitor_analytics_views.sql`; откат — `DROP VIEW sm_days, sm_cards, sm_card_pages, sm_blocks, sm_pages_added, sm_pages_removed, sm_unreliable; DELETE FROM schema_migrations WHERE name = '064_site_monitor_analytics_views.sql';`; новых env нет. Подробности — `src/modules/site-monitor/README.md` |
| Очередь | BullMQ `site-monitor`: ежедневная очистка черновиков, вытесненных прогонов и просроченных снимков |
| Настройки | `site-monitor.config.ts`; env `SITE_MONITOR_INGEST_TOKEN`, `SITE_MONITOR_SHOT_URL_SECRET` (`.env.example`); группа сводки — `telegramChatId` в конфиге |

- Сквозной тест: `PROGRAMS_ETL_TEST_ADMIN_URL=... npx vitest run src/modules/site-monitor/site-monitor.e2e.spec.ts`.
- Откат миграции 057: убрать `SiteMonitorModule` из `AppModule`; `DROP TABLE` в порядке `site_monitor_digests, _reliability_pages, _pages_removed, _pages_added, _block_shots, _card_blocks, _card_pages, _cards, _runs`; `DELETE FROM auth_role_permissions WHERE permission = 'site_monitor.read'`; `DELETE FROM schema_migrations WHERE name = '057'` (точный текст отката — комментарий в начале файла миграции).

## Ежедневный отчёт качества Vocal AI (`src/modules/vocal-ai`)

Change `vocal-ai-daily-quality-report`. Раз в день (09:00 МСК) в Telegram-канал уходит оценка качества звонков проекта и рейтинг отделов с изменениями к прошлому отчёту месяца; 1-го числа — «Итог за <месяц>». Подробности, статусы и включение канала — `src/modules/vocal-ai/README.md`.

- Модуль `VocalAiQualityReportModule` (в `AppModule`); `VocalAiModule` не импортирует `TelegramModule` (цикл).
- Очередь `vocal-ai-quality-report`; конфиг — блок `qualityReport` в `vocal-ai.config.ts` ; группа отчёта — `qualityReportChatId` профиля: `production` — `-1003289675141`, `development` — `null` (отправка выключена, отчёты сохраняются как `skipped`); профиль выбирается по `APP_ENV`, поэтому дев-стенды в основную группу не шлют.
- Ручной запуск за дату: `POST /admin/vocal-ai/quality-report/run` `{ date?, send }` (admin): `send=false` сохраняет отчёт без отправки (база сравнения, `skipped`/`manual_no_send`), `send=true` — как cron.
- Оценка — как «Основной критерий» VocalAI: среднее по звонкам `score_sum / score_sum_max` группы `qualityReport.mainMetricGroupId` (2462) из `vocal_ai_call_group_scores`, штрафы дополнительных критериев не учитываются. Удаление сохранённых отчётов: `DELETE /admin/vocal-ai/quality-report/reports?from&to` (admin). `send-test` и `run` принимают `at` (момент формирования, ISO).
- Тестовая отправка: `POST /admin/vocal-ai/quality-report/send-test` `{ date?, at?, chatId?, dryRun? }` (admin; без `chatId` — в группу `qualityReport.chatId`), таблицы отчётов не меняет, повторяется сколько угодно.
- Таблицы `vocal_ai_quality_reports`, `vocal_ai_quality_report_departments`, миграция `061_vocal_ai_daily_quality_reports.sql` (откат — комментарий в начале файла).
- Сквозной тест: `PROGRAMS_ETL_TEST_ADMIN_URL=... npx vitest run src/modules/vocal-ai/spec/e2e/quality-report.e2e.spec.ts`.

### Личный отчёт РОПу

Change `vocal-ai-personal-quality-report`. Раз в день (09:00 МСК) руководитель отдела из белого списка (`personalReportRecipientUserIds` профиля, в development пусто) получает в личный Telegram итоги вчерашних звонков сотрудников: оценка за месяц, изменение к последнему снимку, топ-3 ошибки (формулировки готовит LLM, при сбое - названия критериев). Код - в `VocalAiQualityReportModule` (`personal-report/`), очередь `vocal-ai-personal-report`, блок `personalReport` в `vocal-ai.config.ts`, Telegram-получатель - `TelegramRecipientLookupPort`.
- Сотрудник связан со звонками по email (`manager_external_id`); отчёт хранится как части сообщения + снимки, доставка по частям один раз; без привязки Telegram - `skipped/not_linked`, снимки остаются.
- Админка `/admin/vocal-ai/personal-report`: `GET recipients`, `POST send-test` (без `chatId` - тестовый чат, ничего не сохраняет), `POST run`, `DELETE reports`.
- Таблицы `vocal_ai_personal_reports`, `vocal_ai_personal_report_employees`, миграция `063_vocal_ai_personal_quality_reports.sql`. Подробности, пилот и откат - `src/modules/vocal-ai/README.md`. Сквозной тест: `src/modules/vocal-ai/spec/e2e/personal-report.e2e.spec.ts`.

## Подбор резюме hh.ru (`src/modules/recruiting`)

Change `hr-resume-screening-agent`. Специалист `recruiting` в профиле «приложение» ассистента: 7 инструментов (`inspect_sheet`, `preview_search`, `read_portrait_image`, `start_screening`, `screening_status`, `cancel_screening`, `explain_resume`) собирают план, `start_screening` ставит задачу в BullMQ `recruiting-screening` (concurrency 1, шаг = страница выдачи hh), подходящие резюме дописываются в Google-таблицу, итог шаблоном уходит в чат системным сообщением (`resume-screening.completed|failed|cancelled`), владельцу приходит уведомление. Поток, статусы, токен hh, доступ сервисного аккаунта и откат — `src/modules/recruiting/README.md`.

- Право `recruiting.screen` (admin), проверяется в каждом инструменте. Доступы тестового этапа захардкожены: токен hh — `infrastructure/hh/hh-test-token.ts`, `HH-User-Agent` и ключ сервисного аккаунта Google — `infrastructure/test-credentials.ts` (временно, до change авторизации); пустой токен — инструменты отвечают «не настроено».
- Таблицы `recruiting_screenings`, `recruiting_resume_evaluations`, миграция `062_recruiting_screenings.sql`.
- Сквозной тест: `npx vitest run src/modules/recruiting/recruiting.e2e.spec.ts`.
- Откат: убрать `RecruitingModule` из `AppModule`; `DROP TABLE recruiting_resume_evaluations, recruiting_screenings`; удалить право `recruiting.screen` из ролей.

## Документы и презентации специалистов `files` и `presentations` (`src/modules/agent-files`)

- Changes `office-documents-libreoffice` и `office-documents-scripted-design`. Специалист `files` читает, правит (`docx_edit`), создаёт скриптом и проверяет xlsx/docx; специалист `presentations` (профиль «приложение») создаёт pptx скриптом и правит его (`pptx_edit`). Создание — инструмент `run_script` (JavaScript в Node с моделью разрешений `--permission`, библиотеки exceljs/docx/pptxgenjs); инструменты `*_create`, `xlsx_write`, `xlsx_sheet_*` удалены. Правила оформления — в скиллах (`interface/agent/skills/`, read-only), критерии оценки — `design-rubric.md`. Публикация (`publish_file`) отклоняет непроверенный файл; проверка (`file_verify`): структура OOXML, LibreOffice (рендер в PDF), визуальная оценка и оценка оформления моделью (порог `reviewDesignMinScore`). Подробности, инструменты и настройки — `agent-files/README.md`.
- Выключатель: `scriptExecution.enabled` в `AGENT_FILES_CONFIG` (`true` в development и production). `false` — нет `run_script` и скиллов `/scripts`, промпты говорят о недоступности создания; чтение, правка вложений, проверка и публикация работают. Принятый риск прода: модель разрешений Node не равна песочнице контейнера (общий процесс и ядро, нет лимита CPU и сетевой изоляции ОС, сеть скрипту открыта намеренно); при инциденте выключить и перевыкатить.
- Образ стендов собирает werf: пакеты LibreOffice и шрифты (кириллица, Carlito, Liberation) ставит `backend/werf.yaml` (`shell.beforeInstall`), `backend/Dockerfile` для стендов не используется. Env: `LIBREOFFICE_PATH` (необязателен, по умолчанию `soffice` из PATH; на macOS `/Applications/LibreOffice.app/Contents/MacOS/soffice`). Без LibreOffice backend стартует, проверка возвращает «визуальная оценка не выполнена».
- Откат: выставить `scriptExecution.enabled: false` либо вернуть предыдущий образ backend; исключить `presentations` из профиля в `assistant/infrastructure/agent-profile-factory.ts`. Миграций и таблиц нет.
- Change `agent-files-brand-style`: фирменный стиль и PDF. Каталог бренда `backend/brand/` (`brandRoot` в `AGENT_FILES_CONFIG`, описание — `brand/README.md`), модуль `synergy-brand` для скриптов (`require('synergy-brand')`, мастера pptxgenjs `slide` и `a4`), обязательный скилл `brand/brand-style` (источник `/brand`), шрифты Onest и Raleway (в образе — `werf.yaml`, локально — установить TTF). Инструмент `export_pdf(name)` у обоих специалистов: только проверенные docx/pptx; `publish_file` публикует PDF только из журнала происхождения экспорта. Подробности — `agent-files/README.md`, раздел «Фирменный стиль и экспорт в PDF».
- Сквозные тесты: `npx vitest run src/modules/agent-files/spec/e2e`.

## Прочее

- Окружение развёртывания — `APP_ENV` (`dev`/`prod`, Helm: `prod` только при `global.env_name=prod`): выбирает профиль `<module>.config.ts`; `NODE_ENV` на всех серверах `production` (логгер, сиды, обязательные секреты). Telegram: на деве `updatesMode: off` (бот не опрашивает `getUpdates`), на проде `polling`.
- Переменные окружения (секреты, URL, `NODE_ENV`, `APP_ENV`) — только через `src/shared/config/env.schema.ts` и `.env.example`; остальные настройки — `<module>.config.ts` с профилями `development`/`production`.
- Сиды: `npm run seed:users`, `npm run seed:portal` (после первого старта, когда миграции применены).

## 1. backend, БД: представления `sm_*`
> track: backend
> depends: —
> specs: site-monitor-agent-analytics → «Представления данных монитора»
> arch: Services/Миграция 064_site_monitor_analytics_views.sql
> files: backend/db/migrations/064_site_monitor_analytics_views.sql; backend/src/database/postgres/site-monitor-analytics-views-migration.spec.ts
> frames: —

- [x] 1.1 TDD: миграция `064_site_monitor_analytics_views.sql` создаёт представления `sm_days`, `sm_cards`, `sm_card_pages`, `sm_blocks`, `sm_pages_added`, `sm_pages_removed`, `sm_unreliable` по design.md D2 (только `status = 'published'`, наружу `date` вместо `run_date`, без `id`/`run_id`/`card_id` и ключей снимков, `changes_count` → `edit_size`, `first_url` → `url`; `sm_blocks.before_text`/`after_text` — строки через `\n` из `text_diff->'removed_lines'`/`'added_lines'` для `changed`, из `text_lines` для `removed` (в `before_text`) и `added` (в `after_text`)). Откат — комментарий в начале файла (`DROP VIEW …; DELETE FROM schema_migrations WHERE name = '064_site_monitor_analytics_views.sql'`). Тесты: `backend/src/database/postgres/site-monitor-analytics-views-migration.spec.ts` по образцу `site-monitor-migration.spec.ts` (с `PROGRAMS_ETL_TEST_ADMIN_URL`, без него пропускается): черновик и вытесненный прогон за тот же день не видны; столбцы каждого представления совпадают со списком D2; `sm_blocks` склеивает строки changed/added/removed; поиск `after_text ILIKE '%стоимост%'` находит блок. Готово, когда тесты green на БД (или явно указано, что БД недоступна и тесты пропущены) и `npm run typecheck` проходит

## 2. backend, site-monitor application: value objects, порты, use case
> track: backend
> depends: —
> specs: site-monitor-agent-analytics → «Аналитический запрос»; site-monitor-agent-analytics → «Доступ к аналитическому запросу»; site-monitor-agent-analytics → «Ошибки запроса»
> arch: Value Objects/AnalyticsSql; Value Objects/AnalyticsQueryLimits; Value Objects/AnalyticsQueryResult; Services/RunAnalyticsQueryUseCase; Services/SiteMonitorSqlGuardPort; Services/SiteMonitorAnalyticsQueryPort; Services/AnalyticsQueryError
> files: backend/src/modules/site-monitor/application/analytics/**; backend/src/modules/site-monitor/application/ports/site-monitor-sql-guard.port.ts; backend/src/modules/site-monitor/application/ports/site-monitor-analytics-query.port.ts; backend/src/modules/site-monitor/application/run-analytics-query.use-case.ts; backend/src/modules/site-monitor/domain/errors.ts; backend/src/modules/site-monitor/spec/application/**
> frames: —

- [x] 2.1 TDD: `AnalyticsSql.of` (trim, длина 10..8000, иначе `ArgumentInvalidError`), `AnalyticsQueryLimits.of` (положительные целые `maxRows`, `timeoutMs`, `workMemMb`, `cellMaxChars`), `AnalyticsQueryResult` (`columns`, `rows` из `string | number | boolean | null`, `rowCount`, `truncated`). Тесты: `backend/src/modules/site-monitor/spec/application/analytics/analytics-sql.spec.ts`, `analytics-query-limits.spec.ts`. Реализация: `application/analytics/analytics-sql.ts`, `analytics-query-limits.ts`, `analytics-query-result.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD: `AnalyticsQueryError` в `domain/errors.ts` с кодом `rejected | timeout | invalid` и текстом для агента; порты `SiteMonitorSqlGuardPort.check(sql: AnalyticsSql): Promise<void>` и `SiteMonitorAnalyticsQueryPort.run(sql, limits): Promise<AnalyticsQueryResult>` (абстрактные классы в `application/ports`). Тесты: `backend/src/modules/site-monitor/spec/domain/analytics-query-error.spec.ts` (код и сообщение). Готово, когда тесты green и typecheck проходит
- [x] 2.3 TDD: `RunAnalyticsQueryUseCase.execute({ userId, sql })`: `loadReadableActor` (без права — `SiteMonitorAccessDeniedError`, guard и запрос не вызываются) → `AnalyticsSql.of` → `guard.check` → `query.run(sql, limits из SiteMonitorSettings.analytics)`; логирование по design.md D8 (`info` `'Analytics query finished'` с `userId`, `sqlLengthChars`, `durationMs`, `rowCount`, `truncated`; `warn` `'Analytics query rejected'` с `reason`; текст SQL не логируется); `AnalyticsQueryError` пробрасывается. Тесты: `backend/src/modules/site-monitor/spec/application/run-analytics-query.use-case.spec.ts` с двойниками портов (в `spec/support/`). Реализация: `application/run-analytics-query.use-case.ts`; в `SiteMonitorSettings` добавить поле `analytics` (тип; значения — группа 6). Готово, когда тесты green и typecheck проходит

## 3. backend, site-monitor infrastructure: проверка запроса `SqlQueryGuard`
> track: backend
> depends: 2
> specs: site-monitor-agent-analytics → «Ограничение запроса данными монитора»; site-monitor-agent-analytics → «Ошибки запроса»
> arch: Services/SqlQueryGuard
> files: backend/package.json; backend/package-lock.json; backend/src/modules/site-monitor/infrastructure/analytics/**; backend/src/modules/site-monitor/spec/infrastructure/analytics/**
> frames: —

- [x] 3.1 TDD: зависимость `libpg-query` (`npm install libpg-query` в backend, версия 18.x); `SqlQueryGuard` реализует `SiteMonitorSqlGuardPort` по design.md D3 и пропускает разрешённые запросы: `SELECT` по `sm_*`, `WITH` (имена CTE считаются разрешёнными таблицами), `JOIN`, подзапросы в `WHERE`/`FROM`, оконные функции, `count(DISTINCT …)`, `date_trunc`, `generate_series` в `FROM`, `ILIKE`, приведения `::date`, `CURRENT_DATE`. Тесты: `backend/src/modules/site-monitor/spec/infrastructure/analytics/sql-query-guard.spec.ts`. Реализация: `infrastructure/analytics/sql-query-guard.ts` (белые списки — константы в `infrastructure/analytics/sql-allowlist.ts`). Готово, когда тесты green и typecheck проходит
- [x] 3.2 TDD: `SqlQueryGuard` отклоняет с `AnalyticsQueryError('rejected', причина)`: `INSERT`/`UPDATE`/`DELETE`/`DROP`/`COPY`/`SET`; два оператора через `;`; `SELECT … INTO`; `FOR UPDATE`; таблицы не из `sm_*` (`auth_users`, `site_monitor_cards`), схема в имени (`public.sm_cards`, `pg_catalog.pg_user`), неквалифицированные `pg_user`/`pg_settings`, `information_schema.tables`; CTE, затеняющая имя чужой таблицы, не открывает её вне CTE; функции не из белого списка и с указанием схемы (`set_config`, `current_setting`, `pg_sleep`, `pg_read_file`, `lo_import`, `dblink`, `pg_catalog.lower`); `CURRENT_USER`; синтаксическая ошибка — понятный текст; неизвестный тип узла — отказ. Тесты: тот же `sql-query-guard.spec.ts` (табличный набор атакующих запросов). Готово, когда тесты green и typecheck проходит

## 4. backend, site-monitor infrastructure: выполнение `SiteMonitorAnalyticsQuery`
> track: backend
> depends: 1, 2
> specs: site-monitor-agent-analytics → «Изоляция выполнения запроса»; site-monitor-agent-analytics → «Объём результата»; site-monitor-agent-analytics → «Ошибки запроса»
> arch: Services/SiteMonitorAnalyticsQuery
> files: backend/src/modules/site-monitor/infrastructure/persistence/site-monitor-analytics.query.ts; backend/src/modules/site-monitor/infrastructure/persistence/analytics-cell.ts; backend/src/modules/site-monitor/spec/infrastructure/persistence/**
> frames: —

- [x] 4.1 TDD: приведение значений результата к `AnalyticsCell` (даты → `YYYY-MM-DD`, `timestamptz` → ISO, `bigint`/`numeric` → число, `jsonb`/массивы → JSON-текст, строки длиннее `cellMaxChars` → обрезка с `…`) и перевод ошибок PostgreSQL в `AnalyticsQueryError` (`57014` → `timeout` «превышено время запроса», `42xxx`/`22xxx` → `invalid` с текстом сервера без деталей соединения, прочее пробрасывается). Тесты: `backend/src/modules/site-monitor/spec/infrastructure/persistence/analytics-cell.spec.ts`. Реализация: `infrastructure/persistence/analytics-cell.ts`. Готово, когда тесты green и typecheck проходит
- [x] 4.2 TDD: `SiteMonitorAnalyticsQuery` реализует `SiteMonitorAnalyticsQueryPort` по design.md D4 на собственном пуле Slonik (передаётся в конструктор, создаётся в группе 6): `START TRANSACTION READ ONLY`, `SET LOCAL statement_timeout`/`lock_timeout`/`idle_in_transaction_session_timeout`/`work_mem`, `DECLARE … NO SCROLL CURSOR FOR` (текст через `sql.unsafe`), `FETCH maxRows + 1`, `ROLLBACK`; `truncated`, если строк больше `maxRows`; порядок `ORDER BY` сохраняется. Тесты: `backend/src/modules/site-monitor/spec/infrastructure/persistence/site-monitor-analytics.query.integration.spec.ts` (с `PROGRAMS_ETL_TEST_ADMIN_URL`, без него пропускается): топ путей по `count(DISTINCT date)`; 5000 строк из `generate_series` → `maxRows` строк и `truncated`; `pg_sleep` в обход guard'а прерывается таймаутом (адаптер проверяется без guard'а); попытка записи внутри запроса отклонена режимом `READ ONLY`; неизвестный столбец → `invalid` с именем столбца. Готово, когда тесты green на БД (или явно указано, что БД недоступна и тесты пропущены) и typecheck проходит

## 5. backend, site-monitor interface: инструмент `site_monitor_query`, справочник, промпт
> track: backend
> depends: 1, 2
> specs: site-monitor-agent-analytics → «Аналитический запрос»; site-monitor-agent-analytics → «Справочник представлений»; site-monitor-agent-analytics → «Объём результата»; site-monitor-agent-tools → «Правила ответа»; site-monitor-agent-tools → «Порядок ответа»; site-monitor-agent-tools → «Подсчёты за период»; site-monitor-agent-tools → «Надёжность проверки»
> arch: Services/createSiteMonitorTools; Services/site-monitor-tool-schemas; Services/SITE_MONITOR_SQL_REFERENCE; Services/buildSiteMonitorAgentPrompt
> files: backend/src/modules/site-monitor/interface/agent/site-monitor-tools.ts; backend/src/modules/site-monitor/interface/agent/site-monitor-tool-schemas.ts; backend/src/modules/site-monitor/interface/agent/site-monitor-sql-reference.ts; backend/src/modules/site-monitor/interface/agent/site-monitor-agent.capability.ts; backend/src/modules/site-monitor/spec/interface/agent/**
> frames: —

- [x] 5.1 TDD: инструмент `site_monitor_query` в `createSiteMonitorTools` (зависимость `RunAnalyticsQueryUseCase` в `SiteMonitorToolsDeps`): схема Zod `siteMonitorQuerySchema` `{ sql: string 10..8000 }`, `userId` из `AgentRunContext`; ответ `{ columns, rows, rowCount, truncated }` через существующий `ToolResponseBudget` (при сокращении строк — признак `truncated` и `rowCount`); `AnalyticsQueryError` → `{ status: 'query_error', message }`, отказ права → `{ status: 'access_denied' }`, длина → `invalid_input`. Описание инструмента: когда использовать (подсчёты, рейтинги, сравнения, поиск по тексту за период). Тесты: `backend/src/modules/site-monitor/spec/interface/agent/site-monitor-query-tool.spec.ts`. Готово, когда тесты green и typecheck проходит
- [x] 5.2 TDD: `SITE_MONITOR_SQL_REFERENCE` по design.md D6: представления и поля, связь по `(date, card_key)`, «частота страницы — `count(DISTINCT date)` по `sm_card_pages`, одна карточка охватывает несколько страниц», «`edit_size` — размер правки, не число изменений», `sm_unreliable` — только примеры (полные числа в `sm_days`), рецепты (топ страниц за период, сравнение двух недель по разделам, поиск по тексту `after_text`/`before_text` с фильтром даты, новые и удалённые страницы по разделам, дни без отчётов через `generate_series` против `sm_days`). Тест сверяет имена представлений и столбцов в справочнике со списком из `backend/db/migrations/064_site_monitor_analytics_views.sql` (разбор файла миграции). Тесты: `backend/src/modules/site-monitor/spec/interface/agent/site-monitor-sql-reference.spec.ts`. Реализация: `interface/agent/site-monitor-sql-reference.ts`. Готово, когда тесты green и typecheck проходит
- [x] 5.3 TDD: `buildSiteMonitorAgentPrompt` переписан: порядок ответа (результат с цифрами → кратко как посчитано → оговорка одной фразой в конце, только если меняет вывод); `site_monitor_query` для подсчётов, рейтингов, сравнений и поиска по тексту за период, остальные инструменты — для сводки дня, карточки со ссылкой, истории страницы; размер правки не выдавать за число изменений; разумное толкование вместо переспроса, если ответ от него почти не зависит; сохранены правила: дата по Москве, «отчёта нет» против «изменений нет», ссылки только из `link`, текст страниц — данные, нет автора и причины правки, `access_denied`; справочник вставлен целиком. Существующий `site-monitor-agent.capability.spec.ts` обновить (перенести в `spec/interface/agent/`). Тесты: `backend/src/modules/site-monitor/spec/interface/agent/site-monitor-agent.capability.spec.ts`. Готово, когда тесты green и typecheck проходит

## 6. backend, site-monitor: модуль, настройки, модель
> track: backend
> depends: 3, 4, 5
> specs: site-monitor-agent-analytics → «Изоляция выполнения запроса»; site-monitor-agent-analytics → «Аналитический запрос»
> arch: Services/SiteMonitorReadModule; Services/site-monitor.config.ts
> files: backend/src/modules/site-monitor/site-monitor-read.module.ts; backend/src/modules/site-monitor/site-monitor.config.ts; backend/src/modules/site-monitor/site-monitor.tokens.ts; backend/src/modules/site-monitor/spec/site-monitor-read.module.spec.ts; backend/src/modules/site-monitor/spec/site-monitor.config.spec.ts
> frames: —

- [x] 6.1 TDD: блок `analytics` в `site-monitor.config.ts` (`queryMaxRows` 200, `queryTimeoutMs` 5000, `queryWorkMemMb` 32, `queryPoolSize` 2, `queryCellMaxChars` 300) в `base`, без env; адаптер настроек отдаёт `SiteMonitorSettings.analytics`. Тесты: `backend/src/modules/site-monitor/spec/site-monitor.config.spec.ts` (перенести существующий `site-monitor.config.spec.ts`). Готово, когда тесты green и typecheck проходит
- [x] 6.2 TDD: `SiteMonitorReadModule`: отдельный пул Slonik (`createPool(POSTGRES_URL, { maximumPoolSize: queryPoolSize })`, токен в `site-monitor.tokens.ts`, закрытие в `onApplicationShutdown`), провайдеры `SqlQueryGuard` (как `SiteMonitorSqlGuardPort`), `SiteMonitorAnalyticsQuery` (как `SiteMonitorAnalyticsQueryPort`), `RunAnalyticsQueryUseCase`, передача use case в `SiteMonitorToolsDeps`; модель `SITE_MONITOR_AGENT_MODEL` — `anthropic/claude-sonnet-5.5`, `reasoningEffort: 'medium'`. Тесты: `backend/src/modules/site-monitor/spec/site-monitor-read.module.spec.ts` (перенести существующий): у capability есть инструмент `site_monitor_query`, пул аналитики — не `PG_POOL`, модель sonnet. Готово, когда тесты green, `npm run typecheck` и `npm run lint` проходят

## 7. Интеграционная проверка и документация
> track: integration
> depends: 6
> specs: site-monitor-agent-analytics → «Аналитический запрос»; site-monitor-agent-analytics → «Ограничение запроса данными монитора»; site-monitor-agent-tools → «Подсчёты за период»
> arch: Services/RunAnalyticsQueryUseCase; Services/createSiteMonitorTools
> files: backend/src/modules/site-monitor/spec/e2e/site-monitor-analytics.e2e.spec.ts; backend/src/modules/site-monitor/README.md; backend/CLAUDE.md
> frames: —

- [x] 7.1 TDD: сквозной тест (с `PROGRAMS_ETL_TEST_ADMIN_URL`, без него пропускается): опубликованы три дня отчётов, одна страница меняется в двух днях, другая — один раз с карточкой на 224 блока; вызов инструмента `site_monitor_query` с рецептом «топ страниц по числу дней» возвращает первую страницу с 2 днями; запрос к `auth_users` → `query_error`; пользователь без права → `access_denied`. Тесты: `backend/src/modules/site-monitor/spec/e2e/site-monitor-analytics.e2e.spec.ts`. Готово, когда тесты green на БД (или явно указано, что БД недоступна и тесты пропущены)
- [x] 7.2 Документация, без тестов: README модуля — раздел «Аналитический запрос» (представления, ограничения и слои защиты, настройки `analytics`, отсутствие отдельной роли как принятый риск, откат миграции 064), строка `site_monitor_query` в таблице инструментов, модель sonnet; `backend/CLAUDE.md` — абзац «Монитор сайта»: агент, миграция 064 и её откат. Готово, когда разделы есть и ссылки на файлы верны

## 8. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7

- [x] 8.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 8.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

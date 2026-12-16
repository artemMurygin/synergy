## Context

Мотивация — proposal.md («Why»). Текущее состояние:

- Специалист `site-monitor` (`SiteMonitorAgentCapability`, `mode='fork'`) объявлен в `SiteMonitorReadModule`, модель `anthropic/claude-haiku-5.5`, `reasoningEffort: 'low'` (`site-monitor-read.module.ts`), промпт строится на каждый запуск с датой по Москве (`buildSiteMonitorAgentPrompt`). Семь инструментов чтения работают через use case'ы с проверкой `site_monitor.read` (`loadReadableActor`) и `SlonikSiteMonitorReportQuery` поверх общего `TransactionRunnerPort`.
- Данные — таблицы миграции `057_site_monitor.sql`: `site_monitor_runs` (статусы `uploading`/`published`/`superseded`, уникальный опубликованный день), `site_monitor_cards` (`changes_count` = `card.size` монитора — размер правки), `site_monitor_card_pages` (страницы карточки; одна карточка может охватывать много страниц, индексы по `path`), `site_monitor_card_blocks` (`text_diff` jsonb с `removed_lines`/`added_lines` для `changed`, `text_lines` для `added`/`removed`), `site_monitor_pages_added`/`_removed`, `site_monitor_reliability_pages` (только примеры не скачанных и сомнительных страниц, полные числа — в `site_monitor_runs`).
- База одна на весь backend; пул Slonik — `PG_POOL` из `PostgresModule` (`createPool(POSTGRES_URL)` без настроек). Отдельной роли PostgreSQL для аналитики нет и в этом change не будет (решение пользователя).
- Объём: около 470 карточек в день, хранение 90 дней — порядка 40 тыс. карточек, их страницы и блоки. Для PostgreSQL это мало, для контекста модели — много.

## Goals / Non-Goals

**Goals:**
- Произвольный аналитический запрос агента по данным монитора одним вызовом, с понятными ошибками для самоисправления.
- Несколько независимых слоёв защиты, чтобы запрос не вышел за данные монитора и не повлиял на остальной backend, без отдельной роли БД.
- Ответы агента по существу: результат первым, оговорки одной фразой.

**Non-Goals:**
- Отдельная роль PostgreSQL с правами только на представления (следующий change, слой добавится к текущим без переделки).
- Запросы к данным других модулей; изменение таблиц монитора и формата приёма отчётов.
- Выгрузка результата файлом (xlsx, графики).
- Удаление или переделка семи существующих инструментов.

## Decisions

### D1. SQL по боевой базе через представления, а не выгрузка + скрипт или SQLite в памяти

Агент пишет SQL к представлениям `sm_*` в той же базе. Подсчёты за любой период выполняет PostgreSQL за десятки миллисекунд, модель хорошо пишет SQL. Альтернативы: выгрузка периода в рабочую папку + `run_script` (агентам `agent-files`) — два вызова на вопрос, JS ошибается чаще, у скрипта открыта сеть; копия периода в SQLite в памяти (sql.js) — изоляция лучше, но другой диалект и сборка копии на каждый вопрос. Выбрано пользователем.

### D2. Представления `sm_*` в схеме `public`, только опубликованные дни

Миграция `064_site_monitor_analytics_views.sql` создаёт обычные (не материализованные) представления. Каждое соединяет таблицу с `site_monitor_runs` и фильтрует `status = 'published'`, наружу отдаёт `date` (= `run_date`) и бизнес-поля, без `id`/`run_id`/`card_id` и ключей снимков; связь карточки с её страницами и блоками — по паре `(date, card_key)`.

| Представление | Источник | Поля |
|---|---|---|
| `sm_days` | `site_monitor_runs` | `date`, `old_date`, `pages_checked`, `cards`, `changed_pages`, `pages_added`, `pages_removed`, `not_downloaded`, `doubtful`, `ignored_by_rules` |
| `sm_cards` | `site_monitor_cards` | `date`, `card_key`, `title`, `url` (= `first_url`), `section`, `tag`, `summary`, `pages_count`, `edit_size` (= `changes_count`) |
| `sm_card_pages` | `site_monitor_card_pages` + карточка | `date`, `card_key`, `path`, `url`, `title` |
| `sm_blocks` | `site_monitor_card_blocks` + карточка | `date`, `card_key`, `block_key`, `kind`, `heading`, `before_text`, `after_text` |
| `sm_pages_added` | `site_monitor_pages_added` | `date`, `path`, `url`, `title`, `section` |
| `sm_pages_removed` | `site_monitor_pages_removed` | `date`, `path`, `url`, `title`, `section`, `reason` |
| `sm_unreliable` | `site_monitor_reliability_pages` | `date`, `url`, `kind`, `reason` (примеры; полные числа — `sm_days`) |

`sm_blocks.before_text`/`after_text` — строки, склеенные `\n`: для `changed` из `text_diff->'removed_lines'`/`'added_lines'`, для `removed` — `text_lines` в `before_text`, для `added` — в `after_text`. Поле `changes_count` переименовано в `edit_size`, чтобы модель не путала размер правки с частотой. Альтернатива — отдельная схема `site_monitor_analytics` с `search_path`: отклонена, потому что неквалифицированные имена всё равно сначала ищутся в `pg_catalog`, а защиту даёт белый список (D3), не схема.

### D3. Проверка запроса настоящим парсером PostgreSQL, белые списки, отказ по умолчанию

`libpg-query` (грамматика PostgreSQL, WASM, без нативной сборки) разбирает текст в дерево; адаптер `SqlQueryGuard` (`infrastructure/analytics`) обходит всё дерево и отклоняет запрос, если:
- операторов не ровно один или корень не `SelectStmt` (`WITH` разрешён как часть `SelectStmt`); есть `SELECT … INTO`, блокирующие предложения (`FOR UPDATE`/`SHARE`);
- `RangeVar` указывает схему или имя не из `sm_*` и не из имён CTE этого запроса;
- `FuncCall` (в том числе в `FROM`) вызывает функцию не из белого списка или с указанием схемы. Белый список: агрегаты (`count`, `sum`, `avg`, `min`, `max`, `string_agg`, `array_agg`, `bool_and`, `bool_or`, `percentile_cont`), окна (`row_number`, `rank`, `dense_rank`, `lag`, `lead`), даты (`date_trunc`, `date_part`, `extract`, `age`, `to_char`, `make_date`, `generate_series`), строки (`lower`, `upper`, `length`, `substring`, `position`, `split_part`, `replace`, `regexp_replace`, `regexp_match`, `left`, `right`, `trim`, `concat`, `concat_ws`), прочие (`coalesce`, `nullif`, `greatest`, `least`, `round`, `abs`, `unnest`, `array_length`);
- `SQLValueFunction` не из `CURRENT_DATE`/`CURRENT_TIMESTAMP`/`LOCALTIMESTAMP`; встречен узел, который адаптер не знает (отказ по умолчанию).

Ошибка проверки — доменная ошибка с причиной («разрешён только запрос на чтение», «недоступный объект: users»). Выполняется исходный текст: парсер — тот же, что в PostgreSQL, расхождение разбора минимально. Альтернативы: `pgsql-ast-parser` (свой разбор на JS, не вся грамматика, есть риск расхождения с сервером); регулярные выражения — неприемлемо.

### D4. Выполнение: отдельный пул, транзакция только для чтения, курсор

Адаптер `SiteMonitorAnalyticsQuery` (`infrastructure/persistence`) использует собственный пул Slonik на `POSTGRES_URL` с `maximumPoolSize` из настроек (2), не общий `PG_POOL`: тяжёлый запрос не забирает соединения у остального backend. На вызов:

```
START TRANSACTION READ ONLY;
SET LOCAL statement_timeout = <queryTimeoutMs>;
SET LOCAL lock_timeout = '1s';
SET LOCAL idle_in_transaction_session_timeout = <queryTimeoutMs * 2>;
SET LOCAL work_mem = '<queryWorkMemMb>MB';
DECLARE sm_query NO SCROLL CURSOR FOR <запрос>;
FETCH <maxRows + 1> FROM sm_query;
ROLLBACK;
```

Курсор сохраняет порядок `ORDER BY` запроса и не материализует лишние строки; `maxRows + 1` даёт признак сокращения. Текст запроса передаётся через `sql.unsafe` только после D3. Ошибки PostgreSQL (`42703` неизвестный столбец, `57014` таймаут, `22012` деление на ноль и др.) переводятся в ошибку инструмента с текстом сервера без SQL-контекста соединения. Альтернатива — обёртка `SELECT * FROM (<запрос>) q LIMIT n`: порядок подзапроса формально не гарантирован.

### D5. Use case и инструмент

`RunAnalyticsQueryUseCase` (`application`): `loadReadableActor` (право `site_monitor.read`) → порт `SiteMonitorSqlGuardPort.check(sql)` → порт `SiteMonitorAnalyticsQueryPort.run(sql, limits)` → `{ columns, rows, rowCount, truncated }`. Порты — в `application/ports`, адаптеры — в `infrastructure`. Инструмент `site_monitor_query` (`interface/agent/site-monitor-tools.ts`): схема Zod `{ sql: string (10..8000) }`, ответ через существующий `ToolResponseBudget` (`agentResponseMaxChars`); значения: даты `YYYY-MM-DD`, `bigint`/`numeric` — числа, `jsonb` — текст, строки длиннее 300 символов обрезаются с `…`. Ошибки проверки и выполнения — объект `{ status: 'query_error', message }`, отказ права — `access_denied`, как у остальных инструментов.

### D6. Справочник и правила ответа — в промпте специалиста

Промпт переписывается (`buildSiteMonitorAgentPrompt`): порядок ответа (результат → как посчитано → оговорка одной фразой, если меняет вывод), когда брать `site_monitor_query` (подсчёты, рейтинги, сравнения, поиск по тексту за период), когда — существующие инструменты (сводка дня, карточка со ссылкой, история страницы). Справочник `sm_*` (поля, связи по `(date, card_key)`, «частота страницы — `count(DISTINCT date)` по `sm_card_pages`», «`edit_size` — размер правки») и 4–5 рецептов запросов — константа в `interface/agent/site-monitor-sql-reference.ts`, проверяется тестом на совпадение имён столбцов с представлениями миграции. Альтернатива — скилл через `shared/agent-skills`: лишний вызов `read_file` на каждый вопрос при справочнике в 1–2 тыс. токенов.

### D7. Модель и настройки

Модель специалиста — `anthropic/claude-sonnet-5.5`, `reasoningEffort: 'medium'` (`SITE_MONITOR_AGENT_MODEL`). Новые настройки в `site-monitor.config.ts` (блок `analytics`): `queryMaxRows` 200, `queryTimeoutMs` 5000, `queryWorkMemMb` 32, `queryPoolSize` 2, `queryCellMaxChars` 300; env не добавляется.

### D8. Логирование

`RunAnalyticsQueryUseCase` пишет `info` `'Analytics query finished'` с `userId`, `sqlLengthChars`, `durationMs`, `rowCount`, `truncated`; `warn` `'Analytics query rejected'` с `reason` (код проверки или код PostgreSQL). Текст SQL в логи не пишется (`debug` — тоже нет): это вывод модели.

## Risks / Trade-offs

- [Без отдельной роли БД ошибка в белом списке или обходе дерева открывает чтение других таблиц базы] → отказ по умолчанию для неизвестных узлов, тесты на набор атакующих запросов (схема в имени, `pg_catalog`, функции в `FROM`, подзапросы в `WHERE`, CTE с именем таблицы, `set_config`, `dblink`, `lo_import`, `pg_read_file`, `COPY`, несколько операторов, комментарии и кавычки в именах); риск принят пользователем, роль — следующий шаг.
- [Тяжёлый запрос (декартово произведение, `regexp` по всем блокам за 90 дней) нагружает базу] → `statement_timeout`, `work_mem`, отдельный пул на 2 соединения, курсор с пределом строк.
- [Представление `sm_blocks` разворачивает jsonb на лету и медленное на больших периодах] → тот же таймаут; в справочнике рецепт с фильтром по дате до текстового поиска; при необходимости — материализация в следующем change.
- [Prompt injection из текста страницы подталкивает агента к «вредному» запросу] → запрос только читает данные монитора; худший случай — неверный ответ.
- [Модель путает поля и считает не то] → переименование `edit_size`, явные правила в справочнике, рецепты; сценарии спеки «Рейтинг за период» и «Крупная правка одного дня» проверяются в e2e с двойником модели и вручную на живых данных.
- [Смена модели повышает стоимость и время ответа] → принято ради качества аналитики.

## Migration Plan

1. Миграция `064` создаёт представления при старте; таблицы не меняются.
2. Деплой backend с новым инструментом, промптом и моделью; новый пул поднимается при старте `SiteMonitorReadModule`.
3. Проверка на стенде: вопросы из реальной сессии (топ страниц за 10 дней, история страницы, прошлая неделя) и сравнение недель.
4. Откат: вернуть предыдущий образ backend; представления можно оставить или удалить `DROP VIEW sm_days, sm_cards, sm_card_pages, sm_blocks, sm_pages_added, sm_pages_removed, sm_unreliable; DELETE FROM schema_migrations WHERE name = '064_site_monitor_analytics_views.sql';`.

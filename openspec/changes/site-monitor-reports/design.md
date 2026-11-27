## Context

Мотивация — в proposal.md (Why). Требования — в `specs/`.

Что есть сейчас:
- **Монитор** (`synergy-site-monitor`, отдельный репозиторий) после шага `report` уже держит в памяти модель отчёта `report_model.js → buildModel(diff-full.json)`: `header`, `cards[]`, `added[]`, `removed[]`, `reliability`, плюс `descriptions.json` и `screenshots.json` рядом. За 26.11 модель без `cmsOnly`, `programLists` и `cards[].cms` вместе с описаниями и сведениями о снимках весит ≈0,9 МБ JSON (≈210 КБ gzip): 309 карточек, 446 страниц, 337 блоков. Снимков — до нескольких десятков PNG, ≈2,5 МБ в день.
- **backend**: NestJS, DDD/hexagonal-модули, Slonik, outbox (`src/shared/outbox`: подписчики событий с повторами и `RetryLaterDeliveryError` / `PermanentDeliveryError`), BullMQ, S3 (`ObjectStoragePort` экспортирует `FilesModule`, вложения задач уже лежат в общем бакете под своим префиксом), права через `AccessScopeResolver` (каталог в `auth/domain/access/permission-catalog.ts`).
- **Telegram**: `BotApiClient` в модуле `telegram` умеет `sendMessage` и классифицирует ошибки (`ChatUnavailableError`, `BotApiRateLimitedError`, `TransientDeliveryError`), но модуль ничего не экспортирует, и отправка идёт только в личные чаты пользователей через канал уведомлений. Диспетчер входящих апдейтов принимает только `chat.type = 'private'`, поэтому сообщения из группы бот игнорирует.
- Глобальный лимит JSON-тела — `DEFAULT_JSON_BODY_LIMIT` в `shared/http/configure-http.ts`, он меньше 1 МБ.

## Goals / Non-Goals

**Goals:**
- Хранить данные отчёта в нормализованных таблицах: портал фильтрует и листает их на сервере, и не тянет мегабайтный JSON.
- Публиковать день атомарно: портал никогда не видит полузагруженный прогон.
- Монитор и backend развиваются независимо: формат приёма версионирован (`schemaVersion`).
- Сводка в группу — не больше одной на день, доставка переживает рестарты и сбои Telegram.

**Non-Goals:**
- Пересчёт diff между днями на backend: каждый день хранится как прислал монитор. Запросы через дни (поиск за период, история страницы) — только чтение уже сохранённых карточек (D11), без HTTP-эндпоинтов в этом change.
- Запуск монитора с backend и показ хода прогона: `daily_run.js` по-прежнему запускается по cron на машине монитора.
- Приём сырого `diff-full.json`: модель строит монитор, backend его формат не знает.
- Портал (change `site-monitor-portal`) и код шага `upload` в репозитории монитора: здесь только контракт.

## Decisions

### D1. Принимаем модель отчёта, а не сырой diff
Монитор шлёт результат `buildModel` (без `cmsOnly`, `programLists`, `cards[].cms`), описания и сведения о снимках. Склейка карточек, `card.id`, разделы и названия страниц остаются в мониторе, и `report.html` с порталом показывают одно и то же.
*Альтернатива:* слать `diff-full.json` (7 МБ) и строить модель на backend. Логика склейки тогда живёт в двух местах на разных языках сборки и расходится при каждой правке монитора. Отклонено.

### D2. Трёхшаговый приём: черновик → снимки → публикация
`POST /site-monitor/ingest/reports` создаёт черновик (`status = 'uploading'`) со всеми строками в одной транзакции и возвращает `expectedShots`. Затем `PUT …/reports/:uploadId/shots/:cardId/:blockKey/:side` по одному PNG, затем `POST …/reports/:uploadId/publish` переключает «текущий прогон дня» одной транзакцией.
Почему так:
- снимки (несколько МБ) не раздувают JSON-тело, загружаются потоково и повторяются по одному;
- публикация — одно `UPDATE` статусов: старый прогон дня становится `superseded`, новый `published`. Читающие запросы всегда фильтруют по `status = 'published'`, поэтому портал видит день целиком;
- обрыв на середине оставляет черновик, который никому не виден и удаляется очисткой через 24 часа.

*Альтернатива:* один multipart-запрос с JSON и всеми PNG. Проще контракт, но тело 3–10 МБ буферизуется целиком, а при обрыве всё повторяется заново. Альтернатива 2: `upsert` по дате в те же строки. Тогда во время перезаписи портал видит смесь данных. Отклонено.

### D3. Схема БД (миграция `057_site_monitor.sql`)

```sql
CREATE TABLE site_monitor_runs (
    id                   uuid PRIMARY KEY,
    run_date             date NOT NULL,
    old_date             date,
    status               text NOT NULL CHECK (status IN ('uploading','published','superseded')),
    schema_version       smallint NOT NULL,
    pages_checked        integer NOT NULL,
    added_count          integer NOT NULL,
    removed_count        integer NOT NULL,
    changed_pages_count  integer NOT NULL,
    cards_count          integer NOT NULL,
    not_downloaded_count integer NOT NULL,
    doubtful_count       integer NOT NULL,
    shared_appeared      integer NOT NULL,
    shared_disappeared   integer NOT NULL,
    shared_pages_total   integer NOT NULL,
    ignored_by_rules     integer NOT NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    published_at         timestamptz,
    shots_purged_at      timestamptz           -- снимки удалены по сроку (90 дней)
);
CREATE UNIQUE INDEX site_monitor_runs_published_uq ON site_monitor_runs (run_date) WHERE status = 'published';
CREATE INDEX site_monitor_runs_status_created_idx ON site_monitor_runs (status, created_at);

CREATE TABLE site_monitor_cards (
    id              uuid PRIMARY KEY,
    run_id          uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    card_key        text NOT NULL,             -- card.id монитора (sha256 hex)
    position        integer NOT NULL,          -- порядок монитора
    tag_rank        smallint NOT NULL,         -- 0 содержательные, 1 ссылки, 2 техническое
    title           text NOT NULL,
    first_url       text NOT NULL,
    section         text NOT NULL,
    pages_count     integer NOT NULL,
    tag             text NOT NULL CHECK (tag IN ('новый контент','удалён контент','изменён текст','исправление ссылок','техническое')),
    summary         text,
    summary_source  text NOT NULL CHECK (summary_source IN ('model','template','none')),
    changes_count   integer NOT NULL,          -- card.size
    meta            jsonb NOT NULL DEFAULT '[]',   -- [{field, old, new}]
    outside         jsonb,
    search_text     text NOT NULL,             -- lower(): названия, адреса, описание, заголовки, строки блоков
    UNIQUE (run_id, card_key)
);
CREATE INDEX site_monitor_cards_order_idx ON site_monitor_cards (run_id, tag_rank, position);

CREATE TABLE site_monitor_card_pages (
    card_id   uuid NOT NULL REFERENCES site_monitor_cards(id) ON DELETE CASCADE,
    position  integer NOT NULL,
    url       text NOT NULL,
    path      text NOT NULL,                   -- pathname для фильтра по разделу
    title     text NOT NULL,
    PRIMARY KEY (card_id, position)
);

CREATE TABLE site_monitor_card_blocks (
    card_id       uuid NOT NULL REFERENCES site_monitor_cards(id) ON DELETE CASCADE,
    block_key     text NOT NULL,               -- 'changed:0' | 'added:1' | 'removed:2'
    position      integer NOT NULL,
    kind          text NOT NULL CHECK (kind IN ('changed','added','removed')),
    heading       text,
    label         text,
    text_diff     jsonb,                       -- {removed_lines, added_lines, removed_total, added_total, reordered_lines?}
    lines         integer,                     -- added/removed: число строк
    preview       text,
    text_lines    jsonb,                       -- added/removed: строки блока
    links         jsonb,                       -- {removed:[{text,href}], added:[...]}
    images        jsonb,                       -- {removed, added} | число (added/removed)
    PRIMARY KEY (card_id, block_key)
);

CREATE INDEX site_monitor_card_pages_path_idx ON site_monitor_card_pages (path);   -- история страницы через дни
CREATE INDEX site_monitor_card_pages_path_prefix_idx ON site_monitor_card_pages (path text_pattern_ops); -- раздел через дни

CREATE TABLE site_monitor_block_shots (
    card_id      uuid NOT NULL,
    block_key    text NOT NULL,
    side         text NOT NULL CHECK (side IN ('old','new')),
    expected     boolean NOT NULL,             -- монитор сообщил файл: ждём загрузку
    object_key   text,                         -- ключ в S3 после загрузки
    size_bytes   integer,
    unavailable  text,                         -- no_old_html | block_mismatch | ... | not_uploaded | expired
    PRIMARY KEY (card_id, block_key, side),
    FOREIGN KEY (card_id, block_key) REFERENCES site_monitor_card_blocks(card_id, block_key) ON DELETE CASCADE
);

CREATE TABLE site_monitor_pages_added (
    run_id uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    url text NOT NULL, path text NOT NULL, title text, section text NOT NULL,
    lastmod text, preview text,
    PRIMARY KEY (run_id, url)
);

CREATE INDEX site_monitor_pages_added_path_idx ON site_monitor_pages_added (path text_pattern_ops);

CREATE TABLE site_monitor_pages_removed (
    run_id uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    url text NOT NULL, path text NOT NULL, title text, section text NOT NULL,
    reason text NOT NULL,
    PRIMARY KEY (run_id, url)
);
CREATE INDEX site_monitor_pages_removed_path_idx ON site_monitor_pages_removed (path text_pattern_ops);

CREATE TABLE site_monitor_reliability_pages (
    run_id      uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('not_downloaded','doubtful')),
    url         text NOT NULL,
    title       text,
    result      text,                          -- not_downloaded: blocked_final | unreachable | http_error ...
    http_status integer,
    reasons     jsonb,                         -- doubtful: [{code, text}]
    PRIMARY KEY (run_id, kind, url)
);

CREATE TABLE site_monitor_digests (
    run_date            date PRIMARY KEY,      -- одна сводка на день
    run_id              uuid NOT NULL,
    status              text NOT NULL CHECK (status IN ('pending','sending','sent','failed','skipped')),
    reserved_at         timestamptz,
    sent_at             timestamptz,
    telegram_message_id bigint,
    failure_reason      text
);
```

Почему так:
- Строки карточек, страниц и блоков нормализованы: списки фильтруются и листаются в SQL, полная карточка — три точечных запроса.
- Поля, которые портал только показывает и не фильтрует (`meta`, `text_diff`, `links`, `images`, `outside`), — `jsonb`. Это «было / стало» без обрезки, раскладывать их на строки незачем.
- `search_text` — заранее склеенный текст в нижнем регистре. В отчёте около 300 карточек, `ILIKE '%q%'` в пределах одного `run_id` укладывается в миллисекунды без отдельного индекса. Полнотекстовый индекс (ParadeDB, trigram) добавим, только если появится поиск по всем дням.
- Фильтр по разделу: `EXISTS (… card_pages WHERE path = $s OR path LIKE $s || '/%')`, где `$s` экранирован для `LIKE`. В `section` карточки лежит раздел только первой страницы, а в группе могут быть страницы из других разделов.
- `site_monitor_digests` ключуется датой, а не прогоном. Так повторная публикация дня не создаёт новую строку (D6).
- На 300 карточек в день, ≈1 тыс. строк блоков и страниц и ≈100 тыс. строк в квартал хватает обычных B-tree индексов.

*Альтернатива:* хранить модель дня одним `jsonb`. Меньше таблиц, но фильтры, пагинация и поиск ложатся на JSON-пути, а пользователь просил структурированное хранение. Отклонено.

### D4. Эндпоинты

Приём (`SiteMonitorIngestGuard`: Bearer = `SITE_MONITOR_INGEST_TOKEN`, `timingSafeEqual`, без JWT):

| Метод и путь | Тело | Ответ |
|---|---|---|
| `POST /site-monitor/ingest/reports` | JSON `{schemaVersion:1, model, descriptions, screenshots}`, gzip допустим, до 16 МБ | 201 `{uploadId, date, expectedShots[]}`; 400 `SITE_MONITOR_INVALID_RUN`; 413 |
| `PUT /site-monitor/ingest/reports/:uploadId/shots/:cardId/:blockKey/:side` | `image/png`, до 5 МБ | 204; 400; 404 `SITE_MONITOR_RUN_NOT_FOUND` / `SITE_MONITOR_SHOT_NOT_EXPECTED`; 409 `SITE_MONITOR_RUN_NOT_UPLOADING` |
| `POST /site-monitor/ingest/reports/:uploadId/publish` | — | 200 `{uploadId, date, missingShots}`; 404; 409 |

Чтение (JWT + право `site_monitor.read`, guard через порт политики доступа модуля):

| Метод и путь | Назначение |
|---|---|
| `GET /site-monitor/runs?limit&before` | список дней для выбора даты |
| `GET /site-monitor/runs/:date` (`latest`) | шапка, счётчики вкладок, метки, разделы, доля описаний |
| `GET /site-monitor/runs/:date/cards?tags&substantive&section&q&page&pageSize` | вкладка «Изменённые» |
| `GET /site-monitor/runs/:date/cards/:cardId` | раскрытая карточка «было / стало» с подписанными ссылками на снимки |
| `GET /site-monitor/runs/:date/pages-added?section&q` | вкладка «Новые» |
| `GET /site-monitor/runs/:date/pages-removed?section&q&reason` | вкладка «Удалённые» |
| `GET /site-monitor/runs/:date/reliability` | вкладка «Надёжность» |
| `GET /site-monitor/shots/:token` | PNG по подписанной ссылке, без входа |

`:uploadId` — `site_monitor_runs.id` черновика (в событиях и ключах S3 он же — `runId`). `:cardId` — `card_key` монитора, а не внутренний uuid. Ссылка на карточку в отчёте дня остаётся стабильной при повторной отправке, если изменение то же. Маршруты `ingest/*` и `shots/*` объявляются до `runs/:date`.

### D5. Снимки: свой префикс в общем S3 и подписанные ссылки
PNG кладём через `ObjectStoragePort` из `FilesModule` (общий бакет, как у вложений задач) под ключом `site-monitor/<runId>/<cardKey>/<blockKey>-<side>.png`. Это не «файлы пользователя»: владельца, видов файлов и правил хранения модуля `files` у них нет. Поэтому `UploadFileUseCase` не используется, только сам порт хранилища.
Тег `<img>` в портале не передаёт заголовок `Authorization`, поэтому полная карточка возвращает подписанные ссылки. Токен — JWT (HS256) с полями `{ cardRowId, blockKey, side }` и `exp` = 1 час на секрете `SITE_MONITOR_SHOT_URL_SECRET`, по образцу токена скачивания вложений в `tasks` (`infrastructure/jwt`). Проверка подписи и срока, затем строка снимка с `object_key`, затем поток из S3.
*Альтернатива:* отдавать PNG через авторизованный эндпоинт и `fetch` + `blob:` в портале. Работает, но усложняет портал и ломает кэш браузера. Альтернатива 2: presigned URL прямо из S3. Тогда MinIO или S3 нужно выставлять наружу, а сейчас он внутренний. Отклонено.

### D6. Сводка в Telegram: outbox-подписчик и резервирование по дате
`PublishRunUseCase` в транзакции публикации пишет событие `site_monitor.run_published { runId, date, firstPublication }` в outbox. Подписчик `SiteMonitorDigestSubscriber`:
1. `INSERT … ON CONFLICT (run_date) DO NOTHING` строки `site_monitor_digests` (`pending`). При повторной публикации дня строка уже есть, и сводка не отправляется.
2. Резервирует отправку: `UPDATE … SET status='sending', reserved_at=now() WHERE run_date=$1 AND (status='pending' OR (status='sending' AND reserved_at < now() - 2 мин))`. Если строка уже `sent`, `failed` или `skipped`, выходим без ошибки. Если идёт свежая отправка, бросаем `RetryLaterDeliveryError`.
3. Строит текст (чистая функция `formatDigest` в domain) из опубликованного прогона, отправляет, сохраняет `sent` и `telegram_message_id`.
4. Ошибки: `TransientDeliveryError` и `BotApiRateLimitedError` → `RetryLaterDeliveryError` (с `retry_after`), статус возвращается в `pending`. `ChatUnavailableError` и `BotApiRejectedError` → `failed` с причиной, далее `PermanentDeliveryError`.

Ручной переотправки нет: сводка `failed` или `skipped` за день остаётся неотправленной, следующий день отправится как обычно. Схема повторяет `MessengerChannel`, где есть `deliveryReservationMs`. Дубль возможен в одном случае: процесс упал после ответа Telegram, но до записи `sent`, и резервирование протухло. Такой дубль в группе приемлем.

Отправка в группу. Модуль `telegram` получает публичный контракт `telegram/contracts/group-chat-messenger.ts` (`GroupChatMessengerPort.send(chatId, html): Promise<{ messageId }>`) с адаптером на `BotApiClient`. `TelegramModule` экспортирует только его. `site-monitor` зависит от этого порта, а не от внутренностей модуля. Id группы (`SITE_MONITOR_TELEGRAM_CHAT_ID`, отрицательное число) хранится в конфиге `site-monitor`. Если он не задан или не задан `TELEGRAM_BOT_TOKEN`, сводка получает статус `skipped` / `not_configured`.
*Альтернатива:* провести сводку через модуль `notifications`. Но он адресует сотрудников, а не чаты, и групповой «получатель» исказил бы его модель. Отклонено.

### D7. Валидация и маппинг
Zod-схема тела (`interface/http/ingest.schemas.ts`) повторяет форму модели монитора, лишние поля отбрасываются (`strip`), так что `cmsOnly`, `programLists`, `cards[].cms` молча уходят. Доменная проверка: дата, набор меток, уникальность `card.id` и `block.key` в карточке. Маппинг `model → строки` — чистая функция в application: она же считает `tag_rank`, `search_text`, `path` и `expected`-снимки из `screenshots`. Для ingest-маршрута подключается отдельный JSON-парсер с лимитом 16 МБ и `inflate: true` (регистрация в `configure-http` по префиксу `/site-monitor/ingest`), PNG принимается raw-парсером с лимитом 5 МБ. Глобальный лимит не меняется.

### D8. Очистка
Ежедневная задача BullMQ (repeatable, как `purge-expired-files`):
1. черновики `uploading` старше 24 ч: удалить объекты S3 по префиксу `site-monitor/<runId>/`, затем строку прогона (каскад);
2. `superseded`: так же (подстраховка, если удаление сразу после публикации не прошло);
3. `published` с `run_date < today − 90 дней` и `shots_purged_at IS NULL`: удалить объекты по префиксу, `UPDATE block_shots SET object_key=NULL, unavailable='expired'`, проставить `shots_purged_at`.

Сразу после публикации заменённый прогон удаляется вне транзакции публикации, лучшим усилием: сначала объекты S3, потом строки.

### D9. Право `site_monitor.read`
Право добавляется в каталог как право без области (по аналогии с `tasks.create`). В домене `admin` получает его автоматически (`adminGrants()` в `access-role.ts` — весь каталог). Права админа также сидятся строками в `auth_role_permissions` (миграция 053), поэтому `057` добавляет строку `('admin', 'site_monitor.read', NULL)` через `system_key`, чтобы БД и домен не расходились. `developer` и `employee` право не получают. Модуль `site-monitor` проверяет право через свой порт `SiteMonitorAccessPort` с адаптером на `AccessScopeResolver.effective(userId)`, домен `auth` не импортирует. Контракт «право есть» для портала — `GET /auth/me → permissions`.

### D10. Контракт для монитора (шаг `upload` в `daily_run.js`)
После `report`: собрать тело (`buildModel` → удалить `cmsOnly`, `programLists`, `cards[].cms`; добавить `descriptions`, `screenshots`) → `POST` с gzip → для каждого `expectedShots` прочитать `report-assets/<cardId>/<blockKey>-<side>.png` и выполнить `PUT` (до 4 параллельно, повтор 3 раза) → `POST publish`. Переменные: `MONITOR_API_URL`, `MONITOR_API_TOKEN`. Без них шаг пропускается с предупреждением. Ошибка шага не портит `report.html`, а `--from upload` повторяет только отправку. Пример запроса и JSON-фикстура (урезанный 26.11) лежат в `backend/src/modules/site-monitor/interface/http/__fixtures__/` и служат контракт-тестом.

### D11. Подготовка под агента: чтение через дни
Агент (change `site-monitor-agent`) подключится к оркестратору ассистента как возможность `site_monitor`, по образцу агента каталога (spec `assistant-agent-profiles`, «Возможности подключаются модулями»). Его инструменты — обёртки над use case'ами application-слоя этого модуля. Поэтому вся логика чтения живёт в use case'ах, а не в контроллерах и SQL-запросах контроллеров. HTTP и агент вызывают одни и те же use case'ы и получают одинаковые права и фильтры.

В этом change добавляются два use case'а без эндпоинтов, с тестами на реальной БД:
- `SearchChangesInPeriod({ from, to, tags?, substantive?, section?, q?, limit, cursor })` — карточки опубликованных прогонов за период (до 92 дней) с теми же фильтрами, что у списка карточек дня; элемент дополнительно несёт `date`. Порядок: дата по убыванию, затем порядок дня. Плюс агрегат `{ byDate, byTag, bySection }` для сводок.
- `GetPageHistory({ url | path, from, to, limit })` — по дням: в какие прогоны страница попадала в карточки (с меткой, описанием, `cardId`), появлялась как новая или пропадала как удалённая.

Оба принимают `actorUserId` и проверяют `site_monitor.read` через `SiteMonitorAccessPort`, как и HTTP-слой.
Индексы под них — `site_monitor_card_pages(path)` и `text_pattern_ops` по `path` в страницах карточек, новых и удалённых. Фильтр по префиксу раздела через дни идёт по индексу, а не перебором. Соединение `card_pages → cards → runs(status='published', run_date BETWEEN)` ограничено датами. На ≈1 тыс. строк страниц в день за квартал это до 100 тыс. строк, индекса достаточно.

Ограничение объёма ответов для модели (сокращённые строки «было / стало», лимиты элементов) решается в слое инструментов агента, а не здесь: use case'ы отдают полные данные с пагинацией.
*Альтернатива:* сразу добавить эндпоинты периода и вкладку «История страницы» в портал. Отложено: в макетах её нет, а use case'ы позволяют добавить её позже без изменения хранения.

## Risks / Trade-offs

- [Формат модели монитора меняется без согласования] → `schemaVersion` и строгая Zod-схема: несовместимый прогон отвергается 400 с путями полей, и монитор видит это в логе шага. Фикстура реального дня — контракт-тест в backend.
- [Монитор отправил день, но упал до `publish`] → черновик невидим и удаляется через 24 ч; повторный `daily_run --from upload` создаёт новый черновик.
- [Повторная отправка дня меняет `card_key`, и ссылки из сводки на конкретную карточку ломаются] → сводка ведёт на отчёт дня, а не на карточку. `card_key` стабилен, пока изменение то же.
- [Подписанные ссылки на снимки утекают из портала] → срок 1 час, содержимое — публичный сайт synergy.ru; токен привязан к конкретному снимку.
- [Бот в группе получает апдейты] → диспетчер принимает только `private`, групповые сообщения игнорируются; в группе рекомендуем privacy mode (по умолчанию включён).
- [Дубль сводки при падении процесса между ответом Telegram и записью `sent`] → редкий случай, принят (D6).
- [Рост таблиц] → ≈1–2 тыс. строк в день без снимков, за год меньше 1 млн. Если понадобится, добавим срок хранения отчётов, без изменения API.

## Migration Plan

1. Миграция `057_site_monitor.sql` применяется при старте: новые таблицы и право `site_monitor.read` для `admin`. Существующих данных не касается.
2. Env на сервере: `SITE_MONITOR_INGEST_TOKEN` (32+ символа), `SITE_MONITOR_SHOT_URL_SECRET` (32+), `SITE_MONITOR_TELEGRAM_CHAT_ID`. Без первого приём отвечает 503, без последнего сводка `skipped`.
3. Добавить бота `@Synergy_kd_assistant_bot` в группу, получить id группы.
4. Администратор создаёт роль «Монитор сайта» с `site_monitor.read` и назначает её.
5. В мониторе прописать `MONITOR_API_URL` и `MONITOR_API_TOKEN`, добавить шаг `upload` (D10), отправить последний день вручную: `node daily_run.js 2026-11-26 --from upload`.
6. Откат: выключить шаг `upload` в мониторе, откатить приложение, затем вручную `DROP TABLE site_monitor_digests, site_monitor_reliability_pages, site_monitor_pages_removed, site_monitor_pages_added, site_monitor_block_shots, site_monitor_card_blocks, site_monitor_card_pages, site_monitor_cards, site_monitor_runs;`, `DELETE FROM auth_role_permissions WHERE permission = 'site_monitor.read';`, `DELETE FROM schema_migrations WHERE name = '057';`, очистить префикс `site-monitor/` в S3. Текст отката — комментарием в начале файла миграции.

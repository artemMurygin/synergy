# Монитор сайта: отчёты о прогонах

Модуль принимает ежедневный отчёт монитора synergy.ru (модель изменений, описания карточек, PNG-снимки блоков), публикует его, отдаёт сотрудникам с правом `site_monitor.read` и один раз в день шлёт сводку в Telegram-группу. Фронтенд — отдельный change `site-monitor-portal`; маршрут портала `/site-monitor/:date` сохраняется.

## Приём (монитор)

Авторизация: `Authorization: Bearer <SITE_MONITOR_INGEST_TOKEN>`, без JWT сотрудника. Нет или неверный токен — 401 (токен сотрудника тоже); токен на сервере не задан — 503 `SITE_MONITOR_INGEST_DISABLED`.

| Шаг | Запрос | Ответ |
|---|---|---|
| 1 | `POST /site-monitor/ingest/reports` — JSON `{schemaVersion:1, model, descriptions, screenshots}`, gzip допустим (`Content-Encoding: gzip`), распакованное до 16 МБ | 201 `{uploadId, date, expectedShots:[{cardId, blockKey, side}]}` |
| 2 | `PUT /site-monitor/ingest/reports/:uploadId/shots/:cardId/:blockKey/:side` — raw `image/png` до 5 МБ; `side` = `old`/`new`; повтор заменяет | 204 |
| 3 | `POST /site-monitor/ingest/reports/:uploadId/publish` | 200 `{uploadId, date, missingShots}` |

- До публикации прогон — черновик (`uploading`), чтению он не виден. Публикация атомарно вытесняет прежний опубликованный прогон этого дня: повторная отправка заменяет данные, сводка второй раз не уходит. Повтор `publish` для опубликованного прогона даёт тот же ответ без нового события.
- Снимки, которых нет к моменту публикации, получают статус `not_uploaded`. Брошенный черновик удаляется через 24 часа.
- `cmsOnly`, `programLists`, `cards[].cms` игнорируются; описание на отсутствующую карточку игнорируется. `:cardId` — `id` карточки монитора (sha256 hex).

### Порядок отправки для монитора

Пример (фикстура урезанного прогона 26.11 — `interface/http/__fixtures__/monitor-report.sample.json`):

```bash
API=https://<backend>; TOKEN=<SITE_MONITOR_INGEST_TOKEN>
F=src/modules/site-monitor/interface/http/__fixtures__/monitor-report.sample.json

# 1. модель (gzip)
RESP=$(gzip -c "$F" | curl -sS -X POST "$API/site-monitor/ingest/reports" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Content-Encoding: gzip' --data-binary @-)
UPLOAD=$(echo "$RESP" | jq -r .uploadId)

# 2. снимки из expectedShots (до 4 параллельно, до 3 повторов на снимок)
echo "$RESP" | jq -r '.expectedShots[] | "\(.cardId) \(.blockKey) \(.side)"' |
while read CARD BLOCK SIDE; do
  curl -sS -X PUT "$API/site-monitor/ingest/reports/$UPLOAD/shots/$CARD/$BLOCK/$SIDE" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: image/png' \
    --data-binary @"screens/$CARD-$BLOCK-$SIDE.png"
done

# 3. публикация
curl -sS -X POST "$API/site-monitor/ingest/reports/$UPLOAD/publish" -H "Authorization: Bearer $TOKEN"
```

Шаг `upload` в `daily_run.js` монитора (вне этого репозитория): переменные `MONITOR_API_URL`, `MONITOR_API_TOKEN`, запуск с этого шага — `--from upload`.

## Чтение (сотрудники)

JWT, право `site_monitor.read` (без области; проверяется на каждый запрос; у `admin` есть автоматически, у `developer`/`employee` нет). `:date` — `YYYY-MM-DD` или `latest`.

| Запрос | Что отдаёт |
|---|---|
| `GET /site-monitor/runs?limit&before` | список дней (по убыванию даты, `nextBefore`) |
| `GET /site-monitor/runs/:date` | обзор дня: вкладки, метки, разделы, источники описаний |
| `GET /site-monitor/runs/:date/cards?tags&substantive&section&q&page&pageSize` | карточки изменённых страниц |
| `GET /site-monitor/runs/:date/cards/:cardId` | карточка: страницы, meta, блоки, ссылки на снимки |
| `GET /site-monitor/runs/:date/pages-added?section&q` | добавленные страницы |
| `GET /site-monitor/runs/:date/pages-removed?section&q&reason` | удалённые страницы |
| `GET /site-monitor/runs/:date/reliability` | не скачано, под сомнением, общие блоки |
| `GET /site-monitor/shots/:token` | PNG снимка по подписанной ссылке, без входа |

Ссылка на снимок — JWT HS256 (`SITE_MONITOR_SHOT_URL_SECRET`) на 1 час; ответ `Cache-Control: private, max-age=3600`. Для агента, без HTTP: `SearchChangesInPeriodUseCase`, `GetPageHistoryUseCase`.

## Агент (ассистент)

Change `site-monitor-agent`. Специалист `site-monitor` (`SiteMonitorAgentCapability`, `mode='fork'`, `anthropic/claude-haiku-5.5` через OpenRouter, `reasoningEffort` low) подключён в профиль «приложение» ассистента, в Telegram-профиль не входит. Провайдер объявлен в `SiteMonitorReadModule` (use case'ы чтения без `TelegramModule`, чтобы не было цикла с `AssistantModule`); `SiteMonitorModule` импортирует его.

Инструменты (`interface/agent/site-monitor-tools.ts`), в схемах нет `userId`: пользователь берётся из `AgentRunContext`, право `site_monitor.read` проверяют use case'ы на каждый вызов.

| Инструмент | Что делает |
|---|---|
| `site_monitor_list_days` | список дней (`before`, `limit` 1..100) |
| `site_monitor_day_summary` | сводка дня (`date` или `latest`) |
| `site_monitor_search_changes` | поиск карточек за день/период: `from`, `to`, `tags`, `substantive`, `section`, `q` (2..200, подстрока без учёта регистра, включая строки «было»/«стало»), `limit` 1..50 (20), `cursor`; в ответе `aggregates` и `reportDays` |
| `site_monitor_get_card` | карточка: страницы, meta, блоки, ссылки, подписи картинок; без снимков |
| `site_monitor_pages` | новые/удалённые страницы дня (`kind`, `section`, `q`, `reason`, `limit` 1..100, 30) |
| `site_monitor_page_history` | история страницы (`https://synergy.ru/media`, `synergy.ru/media`, `/media`); чужой домен — `invalid_input` |
| `site_monitor_reliability` | надёжность проверки дня |

Ошибки возвращаются объектом: `{status:'access_denied'}` (без дат и чисел), `report_not_found`, `card_not_found`, `invalid_input` (с `message`); прочее пробрасывается. Ссылки в ответах — `<portalUrl>/site-monitor/<date>` (`?tab=`, `?card=`); без `portalUrl` поля `link` нет.

Пределы: период поиска до 92 дней; ответ укладывается в `agentResponseMaxChars` (12000 символов, `ToolResponseBudget`); на блок по 12 строк «было» и «стало» (строка до 300 символов), 15 блоков, 20 страниц карточки, 20 ссылок каждого вида, 10 имён картинок, 20 разделов; рядом с усечёнными списками поле `<имя>Total`. Доступ — выдача `site_monitor.read` ролям; откат — убрать специалиста из профиля.

Тесты: `site-monitor-tools.spec.ts`, на реальной БД — `PROGRAMS_ETL_TEST_ADMIN_URL=... npx vitest run src/modules/site-monitor/interface/agent/site-monitor-tools.integration.spec.ts`.

## Коды ошибок

Формат — общий (`shared/http`).

| HTTP | Код | Когда |
|---|---|---|
| 400 | `SITE_MONITOR_INVALID_RUN` | неизвестная `schemaVersion`, нарушение схемы, дата не `YYYY-MM-DD`, повтор `card.id`/`block.key`, метка вне 5 |
| 400 | `SITE_MONITOR_INVALID_SHOT_IMAGE` | тело снимка не PNG |
| 401 | — | нет или неверный токен приёма / JWT |
| 403 | `SITE_MONITOR_ACCESS_DENIED` | нет права `site_monitor.read` |
| 404 | `SITE_MONITOR_RUN_NOT_FOUND` | нет опубликованного дня / черновика |
| 404 | `SITE_MONITOR_SHOT_NOT_EXPECTED` | снимка нет в плане `expectedShots` |
| 404 | `SITE_MONITOR_CARD_NOT_FOUND` | нет карточки |
| 404 | `SITE_MONITOR_SHOT_NOT_FOUND` | токен истёк/поддельный, снимок удалён или просрочен |
| 409 | `SITE_MONITOR_RUN_NOT_UPLOADING` | загрузка снимка или публикация прогона, уже вытесненного/опубликованного |
| 413 | — | тело больше 16 МБ (JSON) или 5 МБ (PNG) |
| 503 | `SITE_MONITOR_INGEST_DISABLED` | `SITE_MONITOR_INGEST_TOKEN` не задан |

## Срок хранения

Ежедневная очистка (BullMQ `site-monitor`): черновики старше 24 часов и вытесненные прогоны удаляются; у опубликованных старше 90 дней снимки удаляются (`unavailable = expired`), данные остаются. Значения — `site-monitor.config.ts`.

## Сводка в Telegram

После первой публикации дня (outbox-подписчик `SiteMonitorDigestSubscriber`) в группу `SITE_MONITOR_TELEGRAM_CHAT_ID` уходит одна сводка с ссылкой `<PORTAL_PUBLIC_URL>/site-monitor/<дата>`. Нет chat id или `TELEGRAM_BOT_TOKEN` — `skipped` (`not_configured`). Временный сбой — повтор, постоянный (бота нет в группе, группа не найдена) — `failed` без повторов; на публикацию сбой не влияет.

## Переменные окружения

`SITE_MONITOR_INGEST_TOKEN` (32+ символов), `SITE_MONITOR_SHOT_URL_SECRET` (32+, обязателен в production), `SITE_MONITOR_TELEGRAM_CHAT_ID` (отрицательное целое), а также `TELEGRAM_BOT_TOKEN`, `PORTAL_PUBLIC_URL`.

## Тесты

`PROGRAMS_ETL_TEST_ADMIN_URL=<admin URL> npx vitest run src/modules/site-monitor` — DB-тесты без переменной пропускаются. Сквозной сценарий: `site-monitor.e2e.spec.ts`.

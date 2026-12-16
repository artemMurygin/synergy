# Vocal AI

## Ежедневный отчёт качества

Change `vocal-ai-daily-quality-report`. Каждый день в 09:00 МСК в Telegram-канал уходит одно сообщение: общая оценка качества звонков по проекту, рейтинг отделов продаж, изменения к предыдущему отчёту того же месяца, лучший рост и сильнейшее падение. Сверху — целевой показатель (90%) и итоговые показатели, ниже — рейтинг. Модуль — `VocalAiQualityReportModule` (отдельный от `VocalAiModule`, чтобы не создавать цикл `telegram -> assistant -> vocal-ai`), подключён в `AppModule`.

### Что считается

- Проект из конфига (`projectId`, по умолчанию `515`); только звонки с `total_score IS NOT NULL AND max_score > 0`, привязка по `call_created_at`.
- Процент звонка = `total_score / max_score * 100`; оценка группы — среднее процентов. Отдел — `field3` после `btrim`; пустой или NULL учитывается только в общей оценке.
- Период (МСК): со 2-го числа — с 1-го числа текущего месяца 00:00 до момента формирования; 1-го числа — весь прошлый месяц (1 января — декабрь прошлого года) с заголовком «Итог за <месяц> <год>».
- База сравнения — последний сохранённый отчёт того же месяца с более ранней датой (статус не важен). Нет базы — сообщение без скобок, значков, строк роста и падения. Изменение считается по округлённым до десятых оценкам. Значки: 🟢 от +0,5, 🔴 от −0,5, иначе ⚪.
- Нет оценённых звонков за период: сообщение не отправляется и не сохраняется, в логе `warn`.

### Хранение и однократная доставка

Результат за дату формирования хранится числами в `vocal_ai_quality_reports` и `vocal_ai_quality_report_departments` и не пересчитывается: переоценка звонка между днями базу не меняет. Перед отправкой строка резервируется (`pending -> sending`, срок `reservationMs`), поэтому повтор job или параллельный экземпляр не шлёт второе сообщение.

| Статус | Значение |
|---|---|
| `pending` | рассчитан, не отправлен (в т.ч. после временной ошибки Telegram, будет повтор) |
| `sending` | резерв отправки |
| `sent` | отправлено, `message_id` и `sent_at` сохранены |
| `failed` | постоянный отказ Telegram (`failure_reason`, лог `error`), повторов нет |
| `skipped` | канал не настроен (`not_configured`), результат сохранён |

Временные ошибки (лимиты Telegram, сеть) повторяет BullMQ: очередь `vocal-ai-quality-report`, cron `0 9 * * *` (Europe/Moscow), 5 попыток, экспоненциальный backoff от 60 с; повтор получает ту же дату формирования.

### Конфиг

Блок `qualityReport` в `vocal-ai.config.ts`:

| Поле | По умолчанию | Смысл |
|---|---|---|
| `cron` | `0 9 * * *` | расписание (МСК) |
| `projectId` | `515` | проект Vocal AI |
| `mainMetricGroupId` | `2462` | группа критериев «Основные критерии», по которой считается оценка |
| `qualityReportChatId` (профиль) | `production`: `-1003289675141`, `development`: `null` | группа ежедневного отчёта; `null` — канал не настроен |
| `targetPercent` | `90` | целевой показатель в шапке сообщения |
| `stableDeltaPercent` | `0.5` | граница значков 🟢/🔴 |
| `reservationMs` | `120000` | срок резерва отправки |
| `attempts` / `backoffMs` | `5` / `60000` | повторы job |

Новых переменных окружения нет; бот считается настроенным при наличии `TELEGRAM_BOT_TOKEN`.

### Как включить канал

1. Добавить Telegram-бота администратором канала (право публикации сообщений).
2. Вписать id канала в `qualityReport.chatId` в `vocal-ai.config.ts` и задеплоить.
3. Пока `chatId` равен `null`, отчёты считаются и сохраняются со статусом `skipped` (`not_configured`), в Telegram ничего не уходит. Сообщения за прошлые даты задним числом не отправляются.

### Тестовая отправка

`POST /admin/vocal-ai/quality-report/send-test` (JWT, роль `admin`) считает отчёт заново и отправляет его в Telegram. Таблицы отчётов не меняются: запуск можно повторять за любую дату, ежедневной отправке он не мешает. База для сравнения берётся из уже сохранённых ежедневных отчётов.

Тело (все поля необязательны):

| Поле | Смысл |
|---|---|
| `date` | `YYYY-MM-DD` — отчёт как при запуске в 09:00 МСК этого дня; без поля — на текущий момент |
| `chatId` | id чата строкой; по умолчанию `qualityReport.chatId` (группа ежедневного отчёта). Тестовая группа — `-5435298211` |
| `dryRun` | `true` — только сформировать и вернуть HTML |

Ответ 200: `outcome` (`sent`, `dry_run`, `failed`, `no_calls`), `reportDate`, `chatId`, `html`, `messageId`, `failureReason` (`chat_not_configured`, `bot_not_configured` или код ошибки Telegram с текстом). Ошибки Telegram не повторяются.

```bash
curl -X POST "$API/admin/vocal-ai/quality-report/send-test" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"date":"2026-12-08","chatId":"-5435298211"}'
```

### Как считается оценка

Как «Основной критерий» в VocalAI: процент звонка = балл группы «Основные критерии» / её максимум × 100 (итог группы из деталей звонка, `vocal_ai_call_group_scores`); оценка отдела и компании — среднее по звонкам. Штрафные «Дополнительные критерии» не учитываются. В VocalAI то же значение даёт `POST /api/analytics/project/speech_stat` (Σ `completionSum` / Σ `callsCount` по `metricGroupId` 2462). Звонки без загруженных деталей (очередь детализации) в расчёт не попадают.

### Удаление сохранённых отчётов

`DELETE /admin/vocal-ai/quality-report/reports?from=YYYY-MM-DD&to=YYYY-MM-DD` (admin) — удалить отчёты за даты формирования включительно (например, посчитанные старой формулой). Ответ `{ from, to, deleted }`. Удалённые даты перестают быть базой сравнения; отчёт за дату можно снова сформировать `run`.

### Ручной запуск за дату

`POST /admin/vocal-ai/quality-report/run` `{ date?, send }` (JWT, роль `admin`) — тот же путь, что у запуска в 09:00, одна запись на дату:

- `send: false` — посчитать и сохранить отчёт без отправки (статус `skipped`, причина `manual_no_send`). Нужен, чтобы появилась база сравнения: например, в день первой выкатки, когда запуск в 09:00 уже прошёл, — тогда завтрашнее сообщение придёт с динамикой. Отправить этот же день потом нельзя;
- `send: true` — отправить за дату в группу отчёта, как cron (повторно за дату — `already_handled`).

Без `date` — на текущий момент, с `date` (`YYYY-MM-DD`) — как запуск в 09:00 МСК этого дня, с `at` (ISO с часовым поясом, например `2026-12-10T00:00:00+03:00`) — на этот момент. То же `date`/`at` принимает `send-test`. Ответ: `outcome` (`saved`, `already_exists`, `no_calls`, `sent`, `already_handled`, `skipped`, `failed`, `retry_later`), `reportDate`, `status` записи.

### Группа на проде

Группа — `qualityReportChatId` профиля `vocal-ai.config.ts`: `production` — `-1003289675141`, `development` — `null` (отправка выключена, отчёты сохраняются как `skipped`). Профиль выбирается по `APP_ENV` (Helm: `prod` только на проде, иначе `dev`), поэтому дев-стенды и стенды веток в основную группу не шлют, хотя у них тоже `NODE_ENV=production`.

### Миграция 061 и откат

Файл `db/migrations/061_vocal_ai_daily_quality_reports.sql` создаёт две таблицы. Откат функции — убрать `VocalAiQualityReportModule` из `AppModule`; откат схемы:

```sql
DROP TABLE vocal_ai_quality_report_departments;
DROP TABLE vocal_ai_quality_reports;
DELETE FROM schema_migrations WHERE name LIKE '061%';
```

### Тесты

Сквозной тест на реальной БД: `PROGRAMS_ETL_TEST_ADMIN_URL=... npx vitest run src/modules/vocal-ai/spec/e2e/quality-report.e2e.spec.ts`.

## Личный отчёт РОПу

Change `vocal-ai-personal-quality-report`. Каждый день в 09:00 МСК (очередь `vocal-ai-personal-report`, cron `personalReport.cron`) руководитель отдела из белого списка получает в личный Telegram сообщение о вчерашних звонках его сотрудников: оценка за период с 1-го числа месяца, изменение к последнему снимку, звонки за день и до трёх главных ошибок. 1-го числа месяца процент считается за прошлый месяц («Итог за <месяц> <год>»). Код живёт в `VocalAiQualityReportModule` (папки `personal-report/`), отдельного Nest-модуля нет.

### Получатели и белый список

Получатель - руководитель отдела (`head_user_id`), чей `userId` указан в профиле `vocal-ai.config.ts`: `personalReportRecipientUserIds` (production - id пилотного РОПа, development - пустой список: отчёты не формируются). Руководитель нескольких отделов получает по сообщению на отдел. Отдел вне списка не обрабатывается, `run` с таким `departmentIds` отвечает 400. Тестовый чат `send-test` - `personalReportTestChatId`.

Готовность доставки определяется в момент отправки (порядок проверки): `bot_not_configured`, `head_inactive`, `not_linked` (нет привязки Telegram), `notifications_off`, `ok`. При любой причине кроме `ok` отчёт и снимки сохраняются как `skipped` с этой причиной, поэтому после привязки первое сообщение придёт уже с динамикой.

### Связь сотрудника и звонков

Сотрудник отдела связывается со звонками по email (нижний регистр) = `manager_external_id`. Оценка - как в ежедневном отчёте: основная группа `mainMetricGroupId` (2462), штрафы не учитываются. В сообщение попадают сотрудники с хотя бы одним звонком за вчера (МСК), по убыванию оценки, затем по ФИО. Остальные перечислены в блоке «Нет в отчёте» с причиной: `no_email` (у сотрудника нет email) или `email_not_in_calls` (в звонках проекта такого ключа нет).

### Ошибки и LLM

Ошибка - критерий основной группы с баллом ниже максимума (кроме исключений). Показываются топ-3 по числу звонков, при равенстве по названию; формулировку «текст - K из M» для сотрудника готовит LLM (OpenRouter, `OPENROUTER_API_KEY`). В модель уходят только названия критериев, числа и пояснения оценщика (до 5 на критерий, до 400 знаков), без ФИО, email и названия отдела. Ответ проверяется строгой схемой; невалидный элемент заменяется названием критерия. Сбой, таймаут (30 с), `llm.enabled=false` или отсутствие ключа не блокируют отчёт: используются названия критериев (`phrasing='fallback'`). Сотрудник без ошибок в LLM не отправляется («ошибок нет»).

### Хранение и однократная доставка

Отчёт (готовые части сообщения `parts`, числа и снимки сотрудников) создаётся один раз на пару (дата, отдел) одной транзакцией: повторный запуск не пересчитывает и не вызывает LLM. Базой сравнения служит последний снимок сотрудника того же месяца строго раньше даты, отдел не учитывается; дата базы показывается («к 12 дек.»), если это не вчера. Часть сообщения не длиннее 3900 символов, делится по границам сотрудников. Доставка идёт по частям, `sent_parts` сохраняется после каждой: временная ошибка Telegram возвращает отчёт в `pending` и повтор шлёт только оставшиеся части, постоянная - `failed`. День без звонков - запись `skipped/no_calls`. Резерв отправки - 120 с. Задание обходит отделы по очереди, временная ошибка одного отдела переносится (`moveToDelayed`) и не мешает остальным; 5 попыток, backoff 60 с.

### Конфиг

Блок `personalReport` в `vocal-ai.config.ts`: `cron` (`0 9 * * *`), `maxMistakes` 3, `maxReasonsPerMistake` 5, `reasonMaxChars` 400, `mistakeTextMaxChars` 120, `messageMaxChars` 3900, `llm` { `model` `anthropic/claude-sonnet-4.5`, `timeoutMs` 30000, `concurrency` 4, `enabled` true }. Проект, группа, цель и порог «стабильно» берутся из `qualityReport`. Новых переменных окружения нет.

### Эндпоинты (JWT, роль `admin`)

Префикс `/admin/vocal-ai/personal-report`. `date` (YYYY-MM-DD) и `at` (ISO) одновременно нельзя (400), неизвестный отдел - 404.

- `GET recipients` - отделы белого списка: руководитель, готовность (`ok`, `not_linked`, `notifications_off`, `head_inactive`, `bot_not_configured`), число связанных сотрудников и несвязанные с причинами. Без LLM и отправки.
- `POST send-test` `{ departmentId, date?, at?, chatId?, dryRun?, llm?, debug? }` - считает заново и шлёт в `chatId` или тестовый чат (руководителю не уходит, пока `chatId` не указан явно). Ничего не сохраняет, отдел любой. Ответ: `outcome` (`sent`, `dry_run`, `failed`, `no_calls`), `parts`, `messageIds`, `failureReason`, при `debug` - `llm` (вход, выход, отброшенное).
- `POST run` `{ date?, at?, send, departmentIds? }` - как запуск в 09:00; `send=false` сохраняет отчёт как `skipped/manual_no_send` (база сравнения). Существующий отчёт за дату не меняется.
- `DELETE reports?from&to&departmentId?` - удалить сохранённые отчёты; ответ `{ from, to, deleted }`, `from > to` - 400.

```bash
curl "$API/admin/vocal-ai/personal-report/recipients" -H "Authorization: Bearer $TOKEN"

curl -X POST "$API/admin/vocal-ai/personal-report/send-test" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"departmentId":"<id отдела>","date":"2026-12-16","dryRun":true,"debug":true}'

curl -X POST "$API/admin/vocal-ai/personal-report/run" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"date":"2026-12-16","send":false}'

curl -X DELETE "$API/admin/vocal-ai/personal-report/reports?from=2026-12-15&to=2026-12-16" \
  -H "Authorization: Bearer $TOKEN"
```

### Порядок пилота

1. Деплой с id пилотного РОПа в профиле `production`; миграция 063 применяется при старте.
2. `GET recipients`: отдел есть, готовность `not_linked` или `ok`.
3. Сверка цифр: `send-test` с `dryRun` и `debug`, затем отправка в тестовый чат.
4. РОП привязывает Telegram. До этого отчёты сохраняются как `skipped/not_linked` вместе со снимками, первое сообщение придёт с динамикой.
5. Расширение - добавить `userId` в белый список и задеплоить.
6. Откат функции: очистить белый список или убрать провайдеры личного отчёта из `VocalAiQualityReportModule`; запись планировщика `vocal-ai-personal-report` в Redis при желании удалить вручную.

### Миграция 063 и откат

`backend/db/migrations/063_vocal_ai_personal_quality_reports.sql` создаёт `vocal_ai_personal_reports` и `vocal_ai_personal_report_employees` (только новые таблицы). Откат:

```sql
DROP TABLE vocal_ai_personal_report_employees;
DROP TABLE vocal_ai_personal_reports;
DELETE FROM schema_migrations WHERE name LIKE '063%';
```

### Тесты личного отчёта

Сквозной тест на реальной БД: `PROGRAMS_ETL_TEST_ADMIN_URL=... npx vitest run src/modules/vocal-ai/spec/e2e/personal-report.e2e.spec.ts`.

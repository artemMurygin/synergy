## Context

Зачем это нужно — см. proposal.md. Требования — `specs/vocal-ai-daily-quality-report/spec.md`.

Текущее состояние:
- Звонки VocalAI каждые 5 минут выгружаются в `vocal_ai_calls`. Список звонков уже содержит `total_score`, `max_score`, `field3` и `call_created_at`, поэтому детализация звонка для отчёта не нужна. Выгрузка идёт с 30.10.2026 (`backfillFromDate`).
- Похожая отправка уже есть у модуля `site-monitor`: ежедневная сводка в Telegram-группу через `GroupChatMessengerPort` модуля `telegram`. Там уже работают резерв строки, повторы и защита от повторной отправки (`SendDailyDigestUseCase`, таблица `site_monitor_digests`).
- `TelegramModule` импортирует `AssistantModule`, а тот импортирует `VocalAiModule`. Значит, `VocalAiModule` не может импортировать `TelegramModule`: получится цикл. `site-monitor` решает это так же — `SiteMonitorReadModule` для ассистента отдельно от `SiteMonitorModule` с Telegram.
- Средний процент звонка агент уже считает как `avg(total_score / max_score * 100)` (`avg_score_pct`). Отчёт берёт ту же формулу, чтобы цифры агента и отчёта совпадали.

## Goals / Non-Goals

**Goals:**
- Детерминированное сообщение: при повторе отправки за ту же дату в канал уходит тот же текст.
- Одна отправка на дату даже при нескольких экземплярах backend.
- Отчёт не зависит от агента и LLM: только SQL и форматирование.

**Non-Goals:**
- Разрез по метрикам чек-листа, по сотрудникам и по другим проектам.
- Ручной запуск отчёта через HTTP или чат и просмотр истории отчётов в портале.
- Догрузка истории звонков до 30.10.2026.
- Связь отделов из поля VocalAI с оргструктурой портала.

## Decisions

### D1. Отдельный Nest-модуль внутри папки `vocal-ai`
Новый `VocalAiQualityReportModule` (`vocal-ai-quality-report.module.ts`) подключается в `AppModule` и импортирует `TelegramModule` и `PostgresModule`. Доменный код, use case и репозиторий лежат в подпапках `quality-report/` внутри `domain`, `application`, `infrastructure` и `interface` модуля `vocal-ai`.
- Почему: данные и конфиг принадлежат `vocal-ai`, а отдельный модуль разрывает цикл `telegram → assistant → vocal-ai`.
- Альтернатива: импортировать `TelegramModule` в `VocalAiModule`. Отклонено, это цикл модулей. Ещё вариант — `forwardRef`, тоже отклонено: скрывает цикл и усложняет DI.

### D2. Расчёт одним SQL с `GROUPING SETS`
Запрос по `vocal_ai_calls` за `[periodFrom, periodTo)` для одного `project_id`, с условием `total_score IS NOT NULL AND max_score > 0`. Группировка `GROUPING SETS ((), (btrim(field3)))` за один проход даёт и общую оценку, и оценки отделов, без округления, вместе с числом звонков. Строки отдела с пустым или `NULL` ключом в рейтинг не попадают; в общей строке эти звонки учтены. Округление до 0,1 (half-up) делает домен.
- Почему: один запрос с индексами `vocal_ai_calls_project_idx` и `vocal_ai_calls_manager_created_idx` укладывается в миллисекунды (около 25 тыс. звонков в месяц).
- Альтернатива: `AggregateCallsUseCase` агента. Отклонено: он завязан на фильтр агента и резолвер сотрудников, а поле `field3` там группируется только по значениям без обрезки пробелов.

### D3. Название отдела — чистая функция домена
`SalesDepartment.fromFieldValue(raw)` возвращает пару: ключ (значение после обрезки пробелов) и отображаемое название. Регулярное выражение `^(\d+(?:\.\d+)?)\s*(ЯР|ВР|УЛ)$` (без учёта регистра) переводит значение в «<Город> · ОП <N>». Остальные значения остаются как есть. Сравнение с базой идёт по ключу, а не по названию: если правило названий поменяется, база всё равно сопоставится.

### D4. Хранение: результат отчёта и строки отделов
Миграция `061_vocal_ai_daily_quality_reports.sql`:
- `vocal_ai_quality_reports`:
  - `report_date DATE PK` (дата формирования по Москве), `report_month DATE` (1-е число месяца отчёта);
  - `project_id TEXT`, `period_from TIMESTAMPTZ`, `period_to TIMESTAMPTZ`;
  - `company_score NUMERIC(5,1)`, `calls INTEGER`;
  - `status TEXT CHECK (status IN ('pending','sending','sent','failed','skipped'))`;
  - `reserved_at`, `sent_at TIMESTAMPTZ NULL`, `message_id BIGINT NULL`, `failure_reason TEXT NULL`, `created_at TIMESTAMPTZ DEFAULT now()`;
  - индекс `(report_month, report_date)` для поиска базы.
- `vocal_ai_quality_report_departments`:
  - `report_date DATE REFERENCES ... ON DELETE CASCADE`, `department_key TEXT`, `label TEXT`;
  - `score NUMERIC(5,1)`, `calls INTEGER`;
  - `PRIMARY KEY (report_date, department_key)`.

Результат и строки отделов вставляются в одной транзакции, `INSERT ... ON CONFLICT (report_date) DO NOTHING`. Если строка за дату уже есть, расчёт не повторяется, используется сохранённый результат.
- Почему хранятся числа, а не готовый текст: текст строится заново из сохранённого результата и базы, и при повторе он тот же. Числа понадобятся и для будущей истории.
- Альтернатива: JSONB с отделами в одной строке. Отклонено, отдельная таблица проще для сравнения по ключу и для будущих выборок.

### D5. База сравнения
`SELECT ... WHERE report_month = $month AND report_date < $date ORDER BY report_date DESC LIMIT 1`, затем отделы этой базы. Изменение = текущая округлённая оценка − округлённая оценка базы, в десятых (целые числа в домене, без ошибок float). Отчёт 1-го числа (месяц отчёта — прошлый) находит последний отчёт прошлого месяца. Отчёт 2-го числа (месяц отчёта — текущий) базы не находит, поэтому выходит без изменений. Это и есть сценарии спеки.
- Статусы базы не важны: сохранённый результат дня — база, даже если в тот день сообщение не ушло (канал не настроен или ошибка Telegram).

### D6. Расписание и задание BullMQ
- Очередь `vocal-ai-quality-report`, планировщик `upsertJobScheduler` с cron `0 9 * * *`, `tz: Europe/Moscow` — по образцу `VocalAiReferenceScheduler`. `attempts` и экспоненциальный backoff задания действуют для непредвиденных ошибок (например, сбой БД).
- Дата формирования и конец периода — время срабатывания cron: `job.opts.prevMillis`, иначе `job.timestamp + opts.delay`. Сам `job.timestamp` у заданий планировщика — момент создания задания предыдущим запуском, поэтому не годится. Повторы того же задания получают ту же дату. Сохранённая строка фиксирует `period_to` при первом расчёте.
- Обработчик вызывает `SendDailyQualityReportUseCase.execute({ formedAt })`.
  - `RetryLaterDeliveryError`: задание переносится через `moveToDelayed` и `DelayedError` на `max(retryAfterMs, backoffMs × 2^n)`, где n — число уже сделанных повторов. Счётчик хранится в `job.data.transientRetries`, потому что `DelayedError` не тратит `attempts` BullMQ. Каждый перенос пишет `warn`. После `attempts` повторов — `UnrecoverableError` и лог `error`, строка отчёта остаётся `pending`.
  - `PermanentDeliveryError`: `UnrecoverableError` без повторов и лог `error`.
  - Постоянные ошибки Telegram фиксируются в строке (`failed`) самим use case и не бросаются.

### D7. Однократная доставка — как у сводки монитора сайта
- Резерв: `UPDATE ... SET status='sending', reserved_at=now() WHERE report_date=$1 AND (status='pending' OR (status='sending' AND reserved_at < $staleBefore)) RETURNING *`. Не получилось — строка уже `sent`, `failed` или `skipped` (выход `already_handled`) либо её прямо сейчас отправляет другой экземпляр (повтор позже).
- Временная ошибка Telegram: статус возвращается в `pending`, затем повтор (`retryAfterMs` из Telegram или 30 с).
- `Unavailable`, `Rejected`, `Permanent` и неклассифицированная ошибка дают `failed` с причиной и лог `error`.
- После успешной отправки `sent` сохраняется с повторами. Если сохранить не удалось — `PermanentDeliveryError` и лог `error`: повторная отправка исключена.
- Канал не настроен (`chatId === null` или бот не настроен) — `skipped` с причиной `not_configured`, лог `warn`.
- Почему не переиспользовать `SendDailyDigestUseCase`: он завязан на прогоны монитора сайта. Общий механизм резерва пока есть в двух местах, выносить его в `shared` сейчас не будем — это отдельный рефакторинг.

### D8. Форматирование
- `formatQualityReport(report, baseline, settings)` — чистая функция домена. На выходе HTML для Telegram (`parse_mode=HTML`), названия отделов экранируются (`&`, `<`, `>`).
- Числа: `Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })`, плюс замена дефиса на `−` (U+2212). Ноль без знака.
- Порог 70 и граница 0,5 берутся из конфига.
- Лучший рост: максимум среди положительных изменений; при равенстве — первый в порядке рейтинга. Падение — симметрично.
- Сообщение около 2 тыс. символов при 34 отделах, лимит Telegram — 4096.

### D9. Конфиг
В `vocal-ai.config.ts` добавляется блок `qualityReport`:
- `cron: '0 9 * * *'`;
- `projectId: '515'`;
- `chatId: null` (строка с id канала, например `'-100…'`, задаётся позже);
- `targetPercent: 90` (целевой показатель в шапке сообщения);
- `stableDeltaPercent: 0.5`;
- `reservationMs: 120_000`;
- `attempts: 5`;
- `backoffMs: 60_000`.

Id канала — не секрет, поэтому он хранится в конфиге модуля, как `telegramChatId` у `site-monitor`. Настроен ли бот, адаптер настроек модуля проверяет по наличию `TELEGRAM_BOT_TOKEN`.

## Risks / Trade-offs

- [Звонки оцениваются с задержкой. В 09:00 часть вчерашних звонков ещё без балла, они попадут в следующий отчёт. Динамика дня частично отражает дооценку, а не работу отделов] → Принято: так устроены сами данные. Показатель всегда «по оценённым на момент формирования».
- [Задание пропущено: Redis недоступен в 09:00 или backend лежал] → Следующий день сравнится с последним сохранённым отчётом месяца (D5). Пропущенная дата не досылается.
- [Значения поля «ОП» меняются в VocalAI, например «ОП 14» становится «ОП 14.1»] → Отдел с новым ключом выходит без изменения в первый день. Это ожидаемое поведение спеки.
- [Переоценка звонков задним числом] → Сравнение с сохранёнными числами, а не с пересчётом (D4, D5).
- [Отдел с одним-двумя звонками скачет на десятки процентов] → Решение пользователя: показывать все отделы. Порог числа звонков можно добавить в конфиг позже без смены схемы.
- [Неверный id канала] → Отчёт получит статус `failed` (`chat_unavailable`), лог `error`. Сохранённые результаты при этом копятся, и динамика сохранится, когда id исправят.

## Migration Plan

1. Миграция `061` применяется при старте: только новые таблицы, откат — `DROP TABLE vocal_ai_quality_report_departments; DROP TABLE vocal_ai_quality_reports; DELETE FROM schema_migrations WHERE name LIKE '061%';`.
2. Деплой с `chatId: null`: с первого же дня в 09:00 сохраняются результаты (`skipped`), в канал ничего не уходит.
3. Когда пользователь сообщит id канала: бота добавить администратором канала, вписать `chatId` в `vocal-ai.config.ts`, задеплоить. Первое сообщение уже покажет динамику к сохранённому результату предыдущего дня.
4. Откат функции: убрать `VocalAiQualityReportModule` из `AppModule`. Запись планировщика остаётся в Redis, но без обработчика задания никто не выполняет; при желании её удаляют вручную (`removeJobScheduler` очереди `vocal-ai-quality-report`).

## Open Questions

- Id Telegram-канала — пользователь сообщит позже. Это только значение в конфиге, на спеки и задачи не влияет.

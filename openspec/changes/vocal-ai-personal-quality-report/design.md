## Context

Зачем это нужно — см. proposal.md. Требования — `specs/vocal-ai-personal-quality-report/spec.md`.

Текущее состояние:
- Ежедневный отчёт по отделам (`vocal-ai-daily-quality-report`) живёт в `VocalAiQualityReportModule` (папки `quality-report/` в слоях модуля `vocal-ai`). Модуль уже импортирует `TelegramModule` и `PostgresModule`, отдельно от `VocalAiModule`, чтобы не было цикла `telegram → assistant → vocal-ai`. Там же есть механизм резерва и однократной доставки, `ReportPeriod`, `QualityScore`, `TrendMark`, форматирование чисел.
- Процент звонка считается по итогу группы «Основные критерии» (`vocal_ai_call_group_scores`, группа `mainMetricGroupId`), привязка к периоду — по `call_created_at`.
- Оценки по критериям лежат в `vocal_ai_call_metric_scores`: `metric_id`, `metric_group_id`, `score_value`, `max_score`, `reason`, `recommendations`, `is_exception`. Названия критериев — `vocal_ai_metrics.title`.
- Сотрудник звонка — `manager_external_id`, это email. Analytics агента уже связывает отделы портала со звонками через `OrgStructurePort` (`AuthOrgStructureAdapter`, кэш 5 минут) и находит несвязанных сотрудников (`no_email`, `email_not_in_calls`).
- `ListDepartmentsUseCase` модуля `auth` отдаёт руководителя отдела, но `OrgSnapshot` модуля `vocal-ai` его пока не хранит.
- Модуль `telegram` наружу отдаёт только `GroupChatMessengerPort.send({ chatId, html })`. Отправка в личку — тот же вызов с `chat_id` из `telegram_links`. Контракта «чат пользователя по `userId`» для других модулей нет.
- LLM в backend вызывается через `ChatOpenAI` (OpenRouter, `OPENROUTER_API_KEY`) с `withStructuredOutput`, за портом. Пример — `TaskExtractor`, модель задаётся в конфиге модуля (`essay-check.config.ts`).

## Goals / Non-Goals

**Goals:**
- Цифры (оценки, частоты ошибок, изменения) определяет только код; LLM влияет лишь на формулировки.
- Повтор доставки отправляет ровно тот же текст и не вызывает LLM.
- Пилот на одном РОПе без риска написать другим руководителям, в том числе с дев-стендов.
- Переиспользование домена ежедневного отчёта без изменения его поведения.

**Non-Goals:**
- Иерархия отделов: отчёт по поддереву, эскалация к руководителю родителя, сводка директору.
- Настройка получателей в портале. На пилоте — белый список в конфиге.
- История отчётов и снимков в UI портала.
- Анализ транскриптов. Источник ошибок — оценки и пояснения VocalAI.
- Штрафная группа «Дополнительные критерии» в ошибках (см. D4).

## Decisions

### D1. В том же `VocalAiQualityReportModule`, папки `personal-report/`
Код личного отчёта лежит в подпапках `personal-report/` слоёв `domain`, `application`, `infrastructure`, `interface` модуля `vocal-ai`. Провайдеры регистрируются в существующем `VocalAiQualityReportModule`; модуль дополнительно импортирует `AuthModule` для `AuthOrgStructureAdapter`.
- Почему: тот же Telegram, Postgres, конфиг и общий домен (`ReportPeriod`, `QualityScore`, `TrendMark`). Отдельный Nest-модуль ничего не разрывает.
- Альтернатива: новый `VocalAiPersonalReportModule`. Отклонено: дублирование импортов без выгоды. Выделить его можно позже, если модуль разрастётся.
- Проверить при реализации: `AuthModule` не импортирует `TelegramModule` или `assistant`, иначе появится цикл. Если цикл есть, оргструктуру берём через `VocalAiModule`, если он её экспортирует, а не напрямую.

### D2. Получатель: белый список + `head_user_id` + новый контракт Telegram
- В `OrgSnapshot` (`OrgDepartment`) добавляются `headUserId: string | null` и `parentId: string | null`, их заполняет `AuthOrgStructureAdapter` из `ListDepartmentsUseCase`. `parentId` на пилоте не используется, но без него не обойтись при иерархии, а адаптер всё равно читает отдел целиком.
- Отделы отчёта: `departments.filter(d => d.headUserId && whitelist.has(d.headUserId))`.
- В `telegram/contracts` добавляется `TelegramRecipientLookupPort.findByUserId(userId): Promise<{ chatId: bigint; notificationsEnabled: boolean } | null>`. Реализация — чтение `telegram_links` существующим репозиторием. Модуль `telegram` экспортирует провайдер.
- Готовность доставки определяется в момент отправки, а не при создании отчёта: РОП может привязать Telegram между запуском и повтором. Порядок проверок: бот не настроен → `bot_not_configured`; руководитель неактивен (`OrgEmployee.isActive`) → `head_inactive`; нет привязки → `not_linked`; уведомления выключены → `notifications_off`.
- Альтернатива: отправка через модуль уведомлений (`telegram-notifications`). Отклонено: уведомление появилось бы и в приложении, а текст отчёта — многочастный HTML, не «заголовок + текст».

### D3. Два SQL-запроса по сотрудникам
Оба запроса получают список нормализованных email сотрудников отдела.

`EmployeeScoreQuery.scoresForPeriod(projectId, groupId, emails, period, yesterday)` → по каждому email: средний процент за период, число звонков за период, число звонков за вчера. Один проход по `vocal_ai_calls ⨝ vocal_ai_call_group_scores` за `[period.from, period.to)` с условием `lower(btrim(manager_external_id)) = ANY($emails)`. Число вчерашних звонков — `COUNT(*) FILTER (WHERE call_created_at >= $yFrom AND call_created_at < $yTo)`.
- 1-го числа период — прошлый месяц, а вчера — его последний день, так что вчерашние звонки всегда внутри периода.

`EmployeeMistakesQuery.mistakesForDay(projectId, groupId, emails, yesterday, maxReasons, reasonMaxChars)` → по каждому email и критерию: `metric_id`, название, частота (`COUNT(DISTINCT call_id)`), до `maxReasons` пояснений `reason`, обрезанных до `reasonMaxChars` (сначала самые свежие звонки). Условия: оценённые звонки вчера (итог группы с `score_sum_max > 0`, как в процентах); `ms.metric_group_id = $groupId`; `NOT ms.is_exception`; `ms.score_value < ms.max_score`.
- Топ-N, сортировку при равенстве и «ошибок нет» делает домен, а не SQL: так это проще проверить тестами.

Несвязанные сотрудники: активные сотрудники отдела без email — `no_email`; с email, которого нет среди `manager_external_id` проекта, — `email_not_in_calls`. Переиспользуется `knownEmployeeKeys` порта аналитики (или такой же запрос с фильтром по проекту, если существующий не фильтрует по проекту).

### D4. Ошибка = критерий основной группы ниже максимума
- Только группа `mainMetricGroupId`: ошибки объясняют ту же оценку, что стоит рядом. Штрафные критерии считаются по другой шкале, и в сообщении появился бы минус, не связанный с процентом.
- `is_exception = true` — VocalAI сам признал, что критерий к звонку неприменим.
- Альтернатива: добавить штрафную группу отдельным списком. Отложено до отзыва пилотного РОПа, поведение спеки при этом поменяется.

### D5. LLM: вызов на сотрудника, анонимный вход, строгий выход
- Порт `MistakePhrasingPort.phrase(input): Promise<PhrasedMistakes>`; адаптер `OpenRouterMistakePhrasing` (`ChatOpenAI` + `withStructuredOutput`, temperature 0).
- Вход: `[{ criterionId, title, count, totalCalls, reasons: string[] }]`, без ФИО, email и данных клиента. Пояснения VocalAI иногда содержат имя клиента. Это принятый риск пилота (см. Risks), в модель они уходят обрезанными.
- Выход (zod): `{ items: [{ criterionId: string, text: string }] }`. Домен принимает элемент, только если `criterionId` есть во входе, `text.trim()` не пустой и не длиннее `mistakeTextMaxChars`. Иначе — название критерия.
- Промпт: короткая формулировка ошибки сотрудника в 3-м лице, глагол в настоящем времени («не выясняет бюджет»), без цифр, без советов, только на основе пояснений.
- Вызовы ограничены по параллельности (`llm.concurrency`, по умолчанию 4) и по времени (`llm.timeoutMs`). Ограничение реализуется простой очередью промисов, без новой зависимости.
- Сотрудник без ошибок в LLM не отправляется.
- Альтернатива: один вызов на отдел. Отклонено для пилота: выше риск перепутать сотрудников при проверке, и для анонимизации пришлось бы выдумывать псевдонимы.

### D6. Хранение
Миграция `063_vocal_ai_personal_quality_reports.sql`:
- `vocal_ai_personal_reports`:
  - `report_date DATE`, `department_id TEXT`, `PRIMARY KEY (report_date, department_id)`;
  - `department_name TEXT`, `head_user_id UUID`, `report_month DATE`;
  - `period_from`, `period_to`, `day_from`, `day_to TIMESTAMPTZ`;
  - `parts TEXT[] NOT NULL` — HTML частей сообщения, построенных при создании;
  - `sent_parts INTEGER NOT NULL DEFAULT 0`, `message_ids BIGINT[] NOT NULL DEFAULT '{}'`;
  - `status TEXT CHECK (status IN ('pending','sending','sent','failed','skipped'))`, `failure_reason TEXT NULL`;
  - `reserved_at`, `sent_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ DEFAULT now()`.
- `vocal_ai_personal_report_employees`:
  - `report_date`, `department_id` — FK на отчёт `ON DELETE CASCADE`; `employee_key TEXT` (нормализованный email); `PRIMARY KEY (report_date, department_id, employee_key)`;
  - `full_name TEXT`, `report_month DATE`;
  - `score NUMERIC(5,1)`, `calls_period INTEGER`, `calls_day INTEGER`;
  - `baseline_date DATE NULL`, `delta_tenths INTEGER NULL`;
  - `mistakes JSONB` — `[{ metricId, title, count, text | null }]`; `phrasing TEXT CHECK (phrasing IN ('llm','fallback','none'))`;
  - индекс `(employee_key, report_month, report_date DESC)` для базы.
- Отчёт и сотрудники вставляются одной транзакцией, `ON CONFLICT (report_date, department_id) DO NOTHING`. Если строка уже есть, расчёт и LLM не повторяются.
- Почему храним готовые части, а не только числа, как в ежедневном отчёте: текст зависит от ответа LLM, и пересборка из чисел без формулировок дала бы другой текст. Числа хранятся рядом, для базы и будущей истории.
- `no_calls`: строка отчёта сохраняется (`parts = '{}'`, `skipped`), сотрудников нет. Повторный запуск за дату тогда видит, что день обработан.

### D7. База сравнения
`SELECT score, report_date FROM vocal_ai_personal_report_employees WHERE employee_key = $1 AND report_month = $2 AND report_date < $3 ORDER BY report_date DESC LIMIT 1`. Отдел не учитывается: так работает перевод (сценарий спеки). Изменение — разность округлённых оценок в десятых, как `compareWithBaseline`. Дата базы выводится, если `baseline_date ≠ day_from` (вчера по МСК). Формат даты — «к 12 дек.» (короткий месяц в родительном падеже, `Intl` `ru-RU` `month: 'short'`).
- Снимок пишется только для сотрудника в сообщении, поэтому база — его последний рабочий день. Отдельного флага «работал» не нужно.

### D8. Агрегат и формат
- `PersonalQualityReport` (корень): отдел, руководитель, период, вчерашний день, список `EmployeeDayResult` (сотрудник, оценка, звонки, изменение, ошибки), несвязанные; статус доставки, `parts`, `sentParts`, `messageIds`. Инварианты: сотрудники уникальны по ключу; `sentParts ≤ parts.length`; переходы статусов как у `DailyQualityReport`.
- `formatPersonalReport(report, settings): string[]` — чистая функция. HTML, экранирование всех пользовательских строк, сквозная нумерация. Деление на части: строки сотрудника собираются блоком и добавляются, пока длина части ≤ `messageMaxChars` (по умолчанию 3900, запас до 4096). Шапка — в первой части, блок несвязанных — в последней.
- Числа и знаки — общий форматтер ежедневного отчёта; при реализации он выносится из `format-quality-report.ts` в общий файл `quality-report/number-format.ts`, без изменения вывода (снапшот-тест ежедневного отчёта должен остаться зелёным).

### D9. Доставка по частям
Резерв как в D7 ежедневного отчёта, по ключу `(report_date, department_id)`. После резерва:
1. Получатель по D2. Не готов — `skipped` с причиной, лог `warn`.
2. Части с индекса `sent_parts`: отправка → `sent_parts += 1`, `message_ids` дополняется, сохранение после каждой части.
3. Все части отправлены — `sent`.
- Временная ошибка: статус возвращается в `pending`, `sent_parts` сохраняется, повтор продолжает со следующей части.
- Постоянная — `failed` с причиной.
- Сбой сохранения после успешной части — `PermanentDeliveryError`, как в ежедневном отчёте. Иначе повтор отправил бы часть второй раз.

### D10. Задание и расписание
- Очередь `vocal-ai-personal-report`, планировщик по образцу `VocalAiQualityReportScheduler`, cron из `personalReport.cron` (по умолчанию `0 9 * * *`, `Europe/Moscow`). Дата формирования — время срабатывания cron, как в ежедневном отчёте.
- Одно задание обходит отделы белого списка по очереди: создать, если нет, затем доставить. Временная ошибка доставки одного отдела не мешает остальным. Если временная ошибка была хотя бы у одного отдела, задание в конце переносится (`moveToDelayed`), повтор найдёт уже `sent` отделы и пропустит их (`already_handled`).
- Почему не задание на отдел: на пилоте один отдел, а логика повторов ежедневного отчёта переиспользуется как есть.

### D11. Конфиг
В `vocal-ai.config.ts` — блок `personalReport`, остальное берётся из `qualityReport` (`projectId`, `mainMetricGroupId`, `targetPercent`, `stableDeltaPercent`):
- `cron: '0 9 * * *'`;
- `maxMistakes: 3`, `maxReasonsPerMistake: 5`, `reasonMaxChars: 400`, `mistakeTextMaxChars: 120`;
- `messageMaxChars: 3900`;
- `llm: { model: 'anthropic/claude-sonnet-4.5', timeoutMs: 30_000, concurrency: 4, enabled: true }`;
- `reservationMs: 120_000`, `attempts: 5`, `backoffMs: 60_000`.

В профиле:
- `personalReportRecipientUserIds`: `production` — `['<id пилотного РОПа>']`, `development` — `[]`;
- `personalReportTestChatId`: оба профиля — `'-5435298211'` (тестовая группа ежедневного отчёта).

Модель — та же, что у `essay-check`. При реализации её можно заменить более дешёвой: формулировки короткие.

### D12. Админские эндпоинты
Контроллер `admin/vocal-ai/personal-report` (JWT, роль `admin`), по образцу `quality-report-admin.controller.ts`:
- `GET recipients` → по отделам белого списка: отдел, руководитель, готовность доставки, число связанных, несвязанные. Без LLM и SQL по оценкам, кроме `knownEmployeeKeys`.
- `POST send-test` `{ departmentId, date? | at?, chatId?, dryRun?, llm?, debug? }` → строит отчёт тем же use case, что и cron, но без сохранения. Без `chatId` — `personalReportTestChatId`. Ответ: `outcome` (`sent`, `dry_run`, `failed`, `no_calls`), `parts`, `messageIds`, `failureReason`, при `debug` — `llm: [{ employee, input, output, rejected }]`. Ограничение «никогда не руководителю»: `chatId` руководителя не подставляется автоматически, только явно.
- `POST run` `{ date? | at?, send, departmentIds? }` → как cron или `manual_no_send`, ответ по отделам: `departmentId`, `outcome`, `status`.
- `DELETE reports?from&to&departmentId?` → `{ from, to, deleted }`.

Отсутствие отдела в `send-test` — 404; `departmentIds` вне белого списка в `run` — 400 (белый список действует и на ручной запуск).

## Risks / Trade-offs

- [В пояснениях VocalAI (`reason`) встречаются имена клиентов и детали разговора, а они уходят в LLM] → Пояснения обрезаются, ФИО сотрудника и email не передаются, OpenRouter уже используется для похожих данных (оценка эссе, резюме). Если это неприемлемо, можно передавать только названия критериев (`llm.enabled: false` даёт ровно этот режим).
- [Сотрудник звонит под чужим или устаревшим email в VocalAI] → Он попадёт в «нет звонков с этим email». РОП увидит это в сообщении, исправлять нужно в портале или VocalAI.
- [Процент сотрудника не совпадает с VocalAI, где разрез по полю «ОП»] → Формула та же, отличается только набор звонков. Для пилота сверка — `send-test` с `dryRun`.
- [Звонки оцениваются с задержкой: в 09:00 часть вчерашних ещё без балла] → Как в ежедневном отчёте, показатель — «по оценённым на момент формирования». Неоценённые вчерашние звонки не попадут ни в ошибки этого дня, ни следующего (они уже позавчерашние). Если это окажется заметным, cron сдвигается позже без изменения спеки.
- [Переоценка VocalAI задним числом сдвигает процент между рабочими днями сотрудника] → Сдвиг войдёт в изменение следующего рабочего дня. Принято для пилота.
- [LLM формулирует неверно по смыслу] → Частота и критерий всегда от кода, формулировка ограничена длиной, `send-test` с `debug` показывает вход и выход. Режим без LLM — флаг конфига.
- [Сообщение из нескольких частей частично доставлено, затем постоянный отказ] → Статус `failed`, отправленные части остаются у РОПа. Для личного отчёта это допустимо.
- [Белый список по `userId` перестанет работать, если пилотный РОП перестанет быть руководителем отдела в портале] → `GET recipients` покажет пустой список. Это проверка перед пилотом.

## Migration Plan

1. Миграция `063` применяется при старте, только новые таблицы. Откат: `DROP TABLE vocal_ai_personal_report_employees; DROP TABLE vocal_ai_personal_reports; DELETE FROM schema_migrations WHERE name LIKE '063%';`.
2. Деплой с id пилотного РОПа в профиле `production`. Проверка: `GET recipients` → отдел есть, готовность `not_linked` или `ok`.
3. Сверка цифр: `send-test` с `dryRun` и `debug`, затем отправка в тестовую группу.
4. РОП привязывает Telegram. До этого отчёты сохраняются как `skipped`/`not_linked` вместе со снимками, поэтому первое сообщение придёт с динамикой.
5. Расширение — добавить `userId` в белый список и задеплоить.
6. Откат функции: убрать провайдеры личного отчёта из `VocalAiQualityReportModule` (или очистить белый список). Запись планировщика `vocal-ai-personal-report` в Redis удаляется вручную при желании.

## Open Questions

- `userId` пилотного РОПа — пользователь сообщит. Это значение конфига, на спеки и задачи не влияет.
- Модель LLM — `claude-sonnet-4.5` по умолчанию. Можно заменить после первых прогонов `send-test`, это тоже только значение конфига.

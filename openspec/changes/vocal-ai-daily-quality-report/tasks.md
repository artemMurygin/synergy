## 1. vocal-ai, домен: value objects отчёта
> track: backend
> depends: —
> specs: vocal-ai-daily-quality-report → «Расписание и период отчёта»; vocal-ai-daily-quality-report → «Показатель качества звонков»; vocal-ai-daily-quality-report → «Отделы продаж»; vocal-ai-daily-quality-report → «Значок динамики»
> arch: Value Objects/ReportPeriod; Value Objects/QualityScore; Value Objects/SalesDepartment; Value Objects/DepartmentScore; Value Objects/TrendMark
> files: backend/src/modules/vocal-ai/domain/quality-report/**; backend/src/modules/vocal-ai/spec/domain/quality-report/**
> frames: —

- [x] 1.1 TDD: `ReportPeriod.forFormation(formedAt)`: дата и месяц отчёта по Europe/Moscow, со 2-го числа — `[1-е число 00:00 МСК, formedAt)`, 1-го числа — весь прошлый месяц `[1-е прошлого 00:00, 1-е текущего 00:00)`; переход через год (1 января → декабрь прошлого года). Тесты: backend/src/modules/vocal-ai/spec/domain/quality-report/report-period.spec.ts. Реализация: domain/quality-report/report-period.ts. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `QualityScore.fromPercent` округляет half-up до 0,1 и хранит целые десятые (76,25 → 76,3; 68,44 → 68,4), `minus` возвращает разность в десятых. Тесты: spec/domain/quality-report/quality-score.spec.ts. Реализация: domain/quality-report/quality-score.ts
- [x] 1.3 TDD: `SalesDepartment.fromFieldValue`: обрезка пробелов; «3 ЯР» → ключ «3 ЯР», название «Ярославль · ОП 3»; «1 ВР» → «Воронеж · ОП 1»; «5 УЛ» → «Ульяновск · ОП 5»; регистр суффикса не важен; «ОП 10», «ОПП 2», «ГП ОП 14.1» — как есть; пустое или `null` → `null`. `DepartmentScore` — неизменяемая строка (отдел, оценка, число звонков). Тесты: spec/domain/quality-report/sales-department.spec.ts. Реализация: domain/quality-report/sales-department.ts, domain/quality-report/department-score.ts
- [x] 1.4 TDD: `TrendMark.fromDelta(deltaTenths, stableTenths)`: +4 → stable, −3 → stable, −6 → down, +5 → up при границе 5 десятых; значок 🟢 / ⚪ / 🔴. Тесты: spec/domain/quality-report/trend-mark.spec.ts. Реализация: domain/quality-report/trend-mark.ts

## 2. vocal-ai, домен: агрегат, сравнение, формат сообщения, порты
> track: backend
> depends: 1
> specs: vocal-ai-daily-quality-report → «Сохранение результата отчёта»; vocal-ai-daily-quality-report → «Сравнение с предыдущим отчётом»; vocal-ai-daily-quality-report → «Формат сообщения»; vocal-ai-daily-quality-report → «Однократная доставка»
> arch: Entities/DailyQualityReport; Aggregates/DailyQualityReport; Services/compareWithBaseline; Services/formatQualityReport; Services/DailyQualityReportRepositoryPort; Services/QualityScoreQueryPort
> files: backend/src/modules/vocal-ai/domain/quality-report/**; backend/src/modules/vocal-ai/domain/ports/daily-quality-report-repository.port.ts; backend/src/modules/vocal-ai/domain/ports/quality-score-query.port.ts; backend/src/modules/vocal-ai/spec/domain/quality-report/**
> frames: —

- [x] 2.1 TDD: агрегат `DailyQualityReport`: `create` сортирует отделы по убыванию оценки, при равенстве по названию, ключи уникальны; `restore` из хранилища; переходы pending → sending → sent / failed / skipped, sending → pending (`releaseForRetry`); из sent, failed и skipped переходов нет (доменная ошибка); `sent` требует `sentAt` и `messageId`, `failed` и `skipped` — причину. Тесты: spec/domain/quality-report/daily-quality-report.spec.ts. Реализация: domain/quality-report/daily-quality-report.ts
- [x] 2.2 TDD: `compareWithBaseline(current, baseline)`: изменение общей оценки и отделов в десятых по ключу отдела; без базы — `null` везде; отдел, которого нет в базе, — `null`. Тесты: spec/domain/quality-report/compare-with-baseline.spec.ts. Реализация: domain/quality-report/compare-with-baseline.ts
- [x] 2.3 TDD: `formatQualityReport` по спеке «Формат сообщения»: заголовок, «Общая оценка по компании: 76,3% (+1,4%)», пустые строки как в примере, строки рейтинга «🟢 1. ОП 10 — 82,2% (+4,1%)», «−» U+2212, «0,0%» без знака; «📈 Лучший рост» и «📉 Сильнейшее падение» только при положительных или отрицательных изменениях (при равенстве — первый по рейтингу); «⚠️ Ниже порога 70%» — все отделы ниже порога через запятую, иначе строки нет; без базы — без скобок, значков и строк роста и падения; для отчёта 1-го числа строка «Итог за декабрь 2026» после заголовка; экранирование `&`, `<`, `>` в названиях. Эталон — сообщение пользователя из proposal (34 отдела) как snapshot-тест. Тесты: spec/domain/quality-report/format-quality-report.spec.ts. Реализация: domain/quality-report/format-quality-report.ts
- [x] 2.4 Порты `DailyQualityReportRepositoryPort` (`createIfAbsent`, `find`, `findBaseline`, `reserve`, `save`) и `QualityScoreQueryPort` (`scoresForPeriod`) с сигнатурами из architecture.md, без тестов: только абстрактные классы-контракты, проверяются typecheck и тестами групп 3–4

## 3. vocal-ai, хранилище: миграция, репозиторий, расчёт
> track: backend
> depends: 2
> specs: vocal-ai-daily-quality-report → «Показатель качества звонков»; vocal-ai-daily-quality-report → «Отделы продаж»; vocal-ai-daily-quality-report → «Сохранение результата отчёта»; vocal-ai-daily-quality-report → «Сравнение с предыдущим отчётом»; vocal-ai-daily-quality-report → «Однократная доставка»
> arch: Services/DailyQualityReportRepository; Services/QualityScoreQuery
> files: backend/db/migrations/061_vocal_ai_daily_quality_reports.sql; backend/src/modules/vocal-ai/infrastructure/persistence/quality-report/**; backend/src/modules/vocal-ai/spec/infrastructure/persistence/quality-report/**; backend/src/database/postgres/spec/**
> frames: —

- [x] 3.1 TDD: миграция `061_vocal_ai_daily_quality_reports.sql` по design.md D4: таблицы `vocal_ai_quality_reports` (`report_date` PK, CHECK статуса, индекс `(report_month, report_date)`) и `vocal_ai_quality_report_departments` (PK `(report_date, department_key)`, FK ON DELETE CASCADE); откат в комментарии в начале файла. Тесты: backend/src/database/postgres/spec/vocal-ai-quality-report-migration.spec.ts (по образцу существующих `*-migration.spec.ts`; нужен `PROGRAMS_ETL_TEST_ADMIN_URL`, см. backend/CLAUDE.md «Тесты»). Готово, когда тест миграции green
- [x] 3.2 TDD: `QualityScoreQuery.scoresForPeriod(projectId, from, to)`: один SQL с `GROUPING SETS ((), (btrim(field3)))` по `vocal_ai_calls`; только `project_id = $1`, `total_score IS NOT NULL AND max_score > 0`, `call_created_at` в `[from, to)`; среднее `total_score / max_score * 100` без округления и число звонков; звонки с пустым `field3` входят в общую строку, но не возвращаются отделом; `company: null`, если звонков нет; результат валидируется Zod. Тесты: spec/infrastructure/persistence/quality-report/quality-score.query.spec.ts (БД: другой проект, неоценённые звонки, граница периода, пробелы в `field3`). Реализация: infrastructure/persistence/quality-report/quality-score.query.ts
- [x] 3.3 TDD: `DailyQualityReportRepository`: `createIfAbsent` вставляет отчёт и отделы в одной транзакции с `ON CONFLICT (report_date) DO NOTHING` и возвращает сохранённый (повторный вызов не создаёт второй и не меняет первый); `find`; `findBaseline(month, beforeDate)` — последний того же месяца строго раньше даты; `reserve` — условный UPDATE `pending` или протухший `sending` → `sending`, иначе `null` (два параллельных `reserve` — ровно один успех); `save` — статус, `reserved_at`, `sent_at`, `message_id`, `failure_reason`; строки валидируются Zod. Тесты: spec/infrastructure/persistence/quality-report/daily-quality-report.repository.spec.ts. Реализация: infrastructure/persistence/quality-report/daily-quality-report.repository.ts

## 4. vocal-ai, application: сценарий отправки
> track: backend
> depends: 2
> specs: vocal-ai-daily-quality-report → «Сохранение результата отчёта»; vocal-ai-daily-quality-report → «Сравнение с предыдущим отчётом»; vocal-ai-daily-quality-report → «Отсутствие оценённых звонков»; vocal-ai-daily-quality-report → «Однократная доставка»; vocal-ai-daily-quality-report → «Канал не настроен»
> arch: Services/QualityReportSettingsPort; Services/SendDailyQualityReportUseCase; Services/GroupChatMessengerPort; Services/ClockPort
> files: backend/src/modules/vocal-ai/application/quality-report/**; backend/src/modules/vocal-ai/spec/application/quality-report/**; backend/src/modules/vocal-ai/spec/support/quality-report/**
> frames: —

- [x] 4.1 Порт `QualityReportSettingsPort` (`projectId`, `chatId: bigint | null`, `isBotConfigured`, `belowThresholdPercent`, `stableDeltaPercent`, `reservationMs`) и in-memory двойники портов репозитория, расчёта и мессенджера в `spec/support/quality-report/`, без тестов: контракт и тестовая инфраструктура, проверяются тестами 4.2–4.3
- [x] 4.2 TDD: `SendDailyQualityReportUseCase.execute({ formedAt })`, основной путь: период → `find`, иначе `scoresForPeriod` → `create` + `createIfAbsent`; нет звонков — `no_calls`, ничего не сохраняется и не отправляется, лог `warn`; база через `findBaseline`; `reserve`; текст через `formatQualityReport`; `send` → `markSent` → `save` → `sent`; повторный вызов за ту же дату после `sent` — `already_handled`, второго `send` нет; повтор после сохранения без отправки использует сохранённый результат, а не пересчёт. Тесты: spec/application/quality-report/send-daily-quality-report.use-case.spec.ts. Реализация: application/quality-report/send-daily-quality-report.use-case.ts
- [x] 4.3 TDD: ошибки и настройки по design.md D7: `chatId === null` или бот не настроен — `skipped` (`not_configured`), результат сохранён, лог `warn`; `GroupChatTransientError` — `releaseForRetry` и `RetryLaterDeliveryError` (`retryAfterMs` или 30 с); `Unavailable`, `Rejected`, `Permanent` и неизвестная ошибка — `failed` с причиной, лог `error`, исключение не бросается; резерв занят свежим `sending` — `RetryLaterDeliveryError`; не удалось сохранить `sent` — повторы, затем `PermanentDeliveryError` без повторной отправки. Тесты: тот же файл spec. Реализация: тот же use case

## 5. vocal-ai, подключение: конфиг, планировщик, обработчик, модуль
> track: backend
> depends: 3, 4
> specs: vocal-ai-daily-quality-report → «Расписание и период отчёта»; vocal-ai-daily-quality-report → «Значок динамики»; vocal-ai-daily-quality-report → «Формат сообщения»; vocal-ai-daily-quality-report → «Однократная доставка»; vocal-ai-daily-quality-report → «Канал не настроен»
> arch: Services/QualityReportSettings; Services/VocalAiQualityReportScheduler; Services/VocalAiQualityReportProcessor; Services/VocalAiQualityReportModule
> files: backend/src/modules/vocal-ai/vocal-ai.config.ts; backend/src/modules/vocal-ai/infrastructure/config/quality-report-settings.ts; backend/src/modules/vocal-ai/infrastructure/queue/**; backend/src/modules/vocal-ai/interface/queue/vocal-ai-quality-report.processor.ts; backend/src/modules/vocal-ai/vocal-ai-quality-report.module.ts; backend/src/app.module.ts; backend/src/modules/vocal-ai/spec/infrastructure/**; backend/src/modules/vocal-ai/spec/interface/queue/**
> frames: —

- [x] 5.1 TDD: блок `qualityReport` в `vocal-ai.config.ts` (`cron '0 9 * * *'`, `projectId '515'`, `chatId: null`, `belowThresholdPercent 70`, `stableDeltaPercent 0.5`, `reservationMs 120000`, `attempts 5`, `backoffMs 60000`) и адаптер `QualityReportSettings`: `chatId` строкой → `bigint` или `null`, некорректная строка — ошибка при старте; `isBotConfigured` по наличию `TELEGRAM_BOT_TOKEN`. Тесты: spec/infrastructure/config/quality-report-settings.spec.ts. Реализация: infrastructure/config/quality-report-settings.ts
- [x] 5.2 TDD: `VocalAiQualityReportScheduler.register` вызывает `upsertJobScheduler` очереди `vocal-ai-quality-report` с cron из конфига и `tz: 'Europe/Moscow'`, `attempts` и экспоненциальным backoff; константы очереди и job в `infrastructure/queue/queue.constants.ts`. Тесты: spec/infrastructure/queue/vocal-ai-quality-report-scheduler.spec.ts. Реализация: infrastructure/queue/vocal-ai-quality-report-scheduler.ts
- [x] 5.3 TDD: `VocalAiQualityReportProcessor.process(job)` передаёт в use case `formedAt` = время срабатывания cron (`opts.prevMillis`, иначе `timestamp + delay`; повторы — та же дата), логирует исход (`info`); `RetryLaterDeliveryError` — перенос задания с экспоненциальной паузой и счётчиком повторов в `job.data`, после `attempts` — `UnrecoverableError`; `PermanentDeliveryError` — `UnrecoverableError`; остальные исходы не бросает. Тесты: spec/interface/queue/vocal-ai-quality-report.processor.spec.ts. Реализация: interface/queue/vocal-ai-quality-report.processor.ts
- [x] 5.4 Модуль `VocalAiQualityReportModule`: провайдеры групп 3–5, импорт `TelegramModule`, `PostgresModule`, регистрация очереди BullMQ; подключение в `AppModule`; `VocalAiModule` не меняется (без цикла `telegram → assistant → vocal-ai`). Без отдельных тестов: проверяется сквозным тестом группы 6 и `npm run typecheck`, `npm run lint`

## 6. Интеграционная проверка и документация
> track: integration
> depends: 5
> specs: vocal-ai-daily-quality-report → «Расписание и период отчёта»; vocal-ai-daily-quality-report → «Сравнение с предыдущим отчётом»; vocal-ai-daily-quality-report → «Формат сообщения»; vocal-ai-daily-quality-report → «Однократная доставка»
> arch: Services/VocalAiQualityReportModule; Services/SendDailyQualityReportUseCase
> files: backend/src/modules/vocal-ai/spec/e2e/quality-report.e2e.spec.ts; backend/src/modules/vocal-ai/README.md; backend/CLAUDE.md
> frames: —

- [x] 6.1 TDD: сквозной тест на реальной БД с фейковым `GroupChatMessengerPort` и фиксированными часами: засев звонков проекта 515 и другого проекта; отчёт 7 декабря без базы (без скобок) → отчёт 8 декабря с изменениями и значками к сохранённому 7-му, переоценка звонка между днями не меняет базу; повторный запуск 8-го не шлёт второе сообщение; 1 января — «Итог за декабрь» со сравнением с 31 декабря; 2 января — без изменений; `chatId: null` — `skipped` с сохранённым результатом. Тесты: backend/src/modules/vocal-ai/spec/e2e/quality-report.e2e.spec.ts (нужен `PROGRAMS_ETL_TEST_ADMIN_URL`)
- [x] 6.2 Документация, без тестов: раздел «Ежедневный отчёт качества» в `backend/src/modules/vocal-ai/README.md` (что, когда, конфиг `qualityReport`, как включить канал: добавить бота администратором канала и вписать `chatId`, миграция 061 и откат) и короткий раздел в `backend/CLAUDE.md`. Новых env нет — `.env.example` не меняется. Готово, когда полный `npm test`, `npm run typecheck` и `npm run lint` в backend зелёные

## 6a. Тестовая отправка и группы
> track: backend
> depends: 5

- [x] 6a.1 TDD: `qualityReport.chatId` остаётся `null` до добавления бота в основную группу `-1003289675141`; тестовая группа `-5435298211` передаётся в запросе. Тесты: spec/infrastructure/config/quality-report-settings.spec.ts, vocal-ai.config.spec.ts
- [x] 6a.2 TDD: расчёт отчёта вынесен в `calculateQualityReport`; `SendTestQualityReportUseCase` считает отчёт заново за дату (09:00 МСК) или текущий момент, сравнивает с сохранённой базой и шлёт в `chatId` из запроса, по умолчанию в `qualityReport.chatId`; таблицы отчётов не меняет; `dryRun` возвращает HTML; ошибки Telegram — `failed` с причиной. Тесты: spec/application/quality-report/send-test-quality-report.use-case.spec.ts
- [x] 6a.3 `POST /admin/vocal-ai/quality-report/send-test` (admin), Zod-схема тела. Тесты: spec/interface/http/quality-report-admin.schemas.spec.ts. Документация — README модуля, backend/CLAUDE.md

## 6b. Формат шапки, ручной запуск и группа на проде
> track: backend
> depends: 6a

- [x] 6b.1 TDD: шапка сообщения — жирный «Целевой показатель: 90%» (`targetPercent` вместо `belowThresholdPercent`), пустая строка, «Период: D1–D2 <месяц> <год>», общая оценка, лучший рост и падение; блок «Ниже порога» убран. Тесты: spec/domain/quality-report/format-quality-report.spec.ts
- [x] 6b.2 TDD: группа отчёта — `qualityReportChatId` профиля конфига; профиль выбирается по `APP_ENV` (6d.1), env `VOCAL_AI_QUALITY_REPORT_CHAT_ID` удалена. Тесты: src/shared/config/env.schema.spec.ts, spec/infrastructure/config/quality-report-settings.spec.ts
- [x] 6b.3 TDD: `RunQualityReportUseCase` и `POST /admin/vocal-ai/quality-report/run` `{ date?, send }`: без отправки — сохранить `skipped`/`manual_no_send` как базу; с отправкой — как cron. Тесты: spec/application/quality-report/run-quality-report.use-case.spec.ts, spec/interface/http/quality-report-admin.schemas.spec.ts

## 6c. Расчёт как в VocalAI, момент формирования, удаление отчётов
> track: backend
> depends: 6b

- [x] 6c.1 TDD: показатель — среднее по звонкам `score_sum / score_sum_max` группы «Основные критерии» (`vocal_ai_call_group_scores`, `qualityReport.mainMetricGroupId` = 2462), как «Основной критерий» VocalAI (`analytics/project/speech_stat`: Σ completionSum / Σ callsCount по группе); штрафы «Дополнительных критериев» не учитываются. Тесты: spec/infrastructure/persistence/quality-report/quality-score.query.spec.ts, spec/e2e/quality-report.e2e.spec.ts
- [x] 6c.2 TDD: `at` (ISO с часовым поясом) в `send-test` и `run` — отчёт на заданный момент; вместе с `date` нельзя. Тесты: spec/application/quality-report/*.spec.ts, spec/interface/http/quality-report-admin.schemas.spec.ts
- [x] 6c.3 TDD: `DELETE /admin/vocal-ai/quality-report/reports?from&to` (admin) — удаление сохранённых отчётов за даты включительно (`DeleteQualityReportsUseCase`, `deleteBetween`). Тесты: spec/application/quality-report/delete-quality-reports.use-case.spec.ts, spec/infrastructure/persistence/quality-report/daily-quality-report.repository.spec.ts

## 6d. Окружение развёртывания APP_ENV
> track: backend
> depends: 6c

- [x] 6d.1 TDD: `APP_ENV` (`dev`/`prod`) в `env.schema.ts`; `configProfile` выбирает профиль по `APP_ENV`, без него — по `NODE_ENV`; пустая строка из Helm — как отсутствие. Telegram на деве `off`, на проде `polling`; группа отчёта в профиле `production`. Тесты: src/shared/config/config-profile.spec.ts, env.schema.spec.ts, telegram-settings.spec.ts, spec/infrastructure/config/quality-report-settings.spec.ts, vocal-ai.config.spec.ts. Helm: `APP_ENV` = `prod` только при `global.env_name=prod`

## 7. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6

- [ ] 7.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 7.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

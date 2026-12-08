# Architecture: vocal-ai-daily-quality-report

## Scope

Только backend: новый Nest-модуль `VocalAiQualityReportModule` в папке `backend/src/modules/vocal-ai/`. В нём расчёт по `vocal_ai_calls`, хранение результатов дня (миграция `061`), задание BullMQ по расписанию и отправка в Telegram через существующий `GroupChatMessengerPort`. Фронтенд не меняется.

Корень путей ниже: `backend/src/modules/vocal-ai/`.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `DailyQualityReport` (`domain/quality-report/daily-quality-report.ts`) | new | да | `period: ReportPeriod`, `projectId`, `company: QualityScore`, `companyCalls`, `departments: DepartmentScore[]`, `status: 'pending'\|'sending'\|'sent'\|'failed'\|'skipped'`, `reservedAt`, `sentAt`, `messageId`, `failureReason` | Результат отчёта за дату формирования и состояние его доставки в Telegram |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| DailyQualityReport | `DailyQualityReport` | `ReportPeriod`, `DepartmentScore[]`, `QualityScore` | Один результат на дату формирования; отделы уникальны по ключу; переходы статуса: pending → sending → sent / failed / skipped; sending → pending (временный сбой); из sent, failed и skipped переходов нет; у `sent` есть `sentAt` и `messageId`, у `failed` и `skipped` — причина |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `ReportPeriod` (`domain/quality-report/report-period.ts`) | `reportDate` (YYYY-MM-DD по МСК), `reportMonth` (1-е число), `from`, `to` | Вычисляется из момента формирования по правилам спеки (1-е число — прошлый месяц целиком); неизменяем |
| `QualityScore` (`domain/quality-report/quality-score.ts`) | `tenths: number` (целые десятые процента) | Округление half-up до 0,1 из сырого процента; разность двух оценок в десятых без ошибок float |
| `SalesDepartment` (`domain/quality-report/sales-department.ts`) | `key`, `label` | `fromFieldValue(raw)`: обрезка пробелов, правило «N ЯР/ВР/УЛ» → «Город · ОП N», иначе как есть; пустое значение даёт `null` |
| `DepartmentScore` (`domain/quality-report/department-score.ts`) | `department: SalesDepartment`, `score: QualityScore`, `calls` | Строка рейтинга; неизменяема |
| `TrendMark` (`domain/quality-report/trend-mark.ts`) | `'up'\|'stable'\|'down'` | `fromDelta(deltaTenths, stableTenths)`: 🟢 / ⚪ / 🔴 по границе из конфига |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `compareWithBaseline` (`domain/quality-report/compare-with-baseline.ts`) | domain | Изменения общей оценки и отделов к базе (по ключу отдела); без базы и для новых отделов изменения нет |
| `formatQualityReport` (`domain/quality-report/format-quality-report.ts`) | domain | HTML-текст сообщения по спеке «Формат сообщения»: числа ru-RU, «−», экранирование, итоговые строки |
| `DailyQualityReportRepositoryPort` (`domain/ports/daily-quality-report-repository.port.ts`) | domain (порт) | Создать результат, если его нет; найти по дате; найти базу; зарезервировать отправку; сохранить статус |
| `QualityScoreQueryPort` (`domain/ports/quality-score-query.port.ts`) | domain (порт) | Сырые средние проценты за период: по компании и по значениям поля «ОП», с числом звонков |
| `QualityReportSettingsPort` (`application/quality-report/quality-report-settings.port.ts`) | application (порт) | `projectId`, `chatId`, `isBotConfigured`, `belowThresholdPercent`, `stableDeltaPercent`, `reservationMs` |
| `SendDailyQualityReportUseCase` (`application/quality-report/send-daily-quality-report.use-case.ts`) | application | Сценарий целиком: период → результат (создать или взять сохранённый) → база → резерв → текст → отправка → статус |
| `DailyQualityReportRepository` (`infrastructure/persistence/quality-report/daily-quality-report.repository.ts`) | infrastructure | Slonik: таблицы `vocal_ai_quality_reports`, `vocal_ai_quality_report_departments`, транзакция вставки, условный UPDATE резерва |
| `QualityScoreQuery` (`infrastructure/persistence/quality-report/quality-score.query.ts`) | infrastructure | Slonik: один SQL с `GROUPING SETS` по `vocal_ai_calls` |
| `QualityReportSettings` (`infrastructure/config/quality-report-settings.ts`) | infrastructure | Блок `qualityReport` из `vocal-ai.config.ts` и наличие `TELEGRAM_BOT_TOKEN` |
| `VocalAiQualityReportScheduler` (`infrastructure/queue/vocal-ai-quality-report-scheduler.ts`) | infrastructure | `upsertJobScheduler` очереди `vocal-ai-quality-report`, cron из конфига, `Europe/Moscow` |
| `VocalAiQualityReportProcessor` (`interface/queue/vocal-ai-quality-report.processor.ts`) | interface | Обработчик задания: `formedAt = job.timestamp` → use case; `RetryLaterDeliveryError` бросает дальше для повтора BullMQ |
| `VocalAiQualityReportModule` (`vocal-ai-quality-report.module.ts`) | module | Провайдеры выше; импорт `TelegramModule`, `PostgresModule`, очереди; подключение в `AppModule` |
| `GroupChatMessengerPort` (`modules/telegram/contracts/group-chat-messenger.ts`) | existing (telegram) | Отправка HTML в канал, классы ошибок Transient / Unavailable / Rejected / Permanent |
| `ClockPort` (`domain/ports/clock.port.ts`) | existing | Текущее время для резерва и `sentAt` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `ReportPeriod.forFormation` | `formedAt: Date` | `ReportPeriod` | Дата и месяц отчёта по МСК, границы `[from, to)` |
| `QualityScore.fromPercent` | `percent: number` | `QualityScore` | Округление half-up до 0,1 |
| `QualityScore.minus` | `other: QualityScore` | `number` (десятые) | Изменение в десятых п.п. |
| `SalesDepartment.fromFieldValue` | `raw: string \| null` | `SalesDepartment \| null` | Ключ и название отдела |
| `TrendMark.fromDelta` | `deltaTenths: number, stableTenths: number` | `TrendMark` | Значок по границе |
| `DailyQualityReport.create` | `{ period, projectId, company, companyCalls, departments }` | `DailyQualityReport` | Новый результат в `pending`, отделы отсортированы по рейтингу |
| `DailyQualityReport.markSent` / `fail` / `skip` / `releaseForRetry` | `sentAt, messageId` / `reason` / `reason` / — | `void` | Переходы статуса доставки |
| `compareWithBaseline` | `current: DailyQualityReport, baseline: DailyQualityReport \| null` | `ReportComparison` (`companyDelta`, `deltaByKey`) | Изменения в десятых или `null` |
| `formatQualityReport` | `{ report, comparison, belowThresholdPercent, stableDeltaPercent }` | `string` (HTML) | Текст сообщения |
| `QualityScoreQueryPort.scoresForPeriod` | `projectId: string, from: Date, to: Date` | `{ company: { percent, calls } \| null, departments: { fieldValue, percent, calls }[] }` | Сырые средние; `company: null`, если оценённых звонков нет |
| `DailyQualityReportRepositoryPort.createIfAbsent` | `report: DailyQualityReport` | `DailyQualityReport` (сохранённый) | `ON CONFLICT (report_date) DO NOTHING`, затем чтение |
| `DailyQualityReportRepositoryPort.find` | `reportDate: string` | `DailyQualityReport \| null` | Результат за дату |
| `DailyQualityReportRepositoryPort.findBaseline` | `reportMonth: string, beforeDate: string` | `DailyQualityReport \| null` | Последний результат того же месяца раньше даты |
| `DailyQualityReportRepositoryPort.reserve` | `reportDate: string, now: Date, staleBefore: Date` | `DailyQualityReport \| null` | `pending` или протухший `sending` → `sending` |
| `DailyQualityReportRepositoryPort.save` | `report: DailyQualityReport` | `void` | Статус, `reservedAt`, `sentAt`, `messageId`, `failureReason` |
| `SendDailyQualityReportUseCase.execute` | `{ formedAt: Date }` | `{ outcome: 'sent' \| 'already_handled' \| 'skipped' \| 'no_calls' \| 'failed' }` | Временный сбой — `RetryLaterDeliveryError`; постоянный — `failed` без исключения |
| `VocalAiQualityReportScheduler.register` | — | `Promise<void>` | Регистрация cron при старте |

---

## Frontend — UI Model

Не затрагивается: результат фичи — сообщение в Telegram-канале, страниц и компонентов нет.

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| — | — | — | — | — |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| — | — | — | — |

### Паттерны, которые нужно учесть при проектировании
Не применимо (фронтенд не меняется).

---

## Diagrams

### 1. Domain Entity Interaction
`DailyQualityReport` (корень) владеет `ReportPeriod`, `QualityScore` (общая оценка) и списком `DepartmentScore` (`SalesDepartment` + `QualityScore` + calls). `compareWithBaseline` читает два агрегата (текущий и базу) и сопоставляет отделы по `SalesDepartment.key`; `TrendMark` строится из изменения. `formatQualityReport` получает агрегат и результат сравнения.

Miro link: https://miro.com/app/board/uXjVEFC5tiU=/?moveToWidget=3458764692740438205

### 2. External Modules Interaction
`AppModule` → `VocalAiQualityReportModule`. Модуль импортирует `TelegramModule` (`GroupChatMessengerPort` → Telegram Bot API `sendMessage`, синхронно в рамках задания) и `PostgresModule`. BullMQ (Redis): планировщик кладёт задание в 09:00 МСК, обработчик исполняет его асинхронно. Данные читаются из таблиц `vocal_ai_calls`, которые наполняет существующая синхронизация `VocalAiModule`; с `VocalAiModule` прямой зависимости нет. Цикла `telegram → assistant → vocal-ai` нет.

Miro link: https://miro.com/app/board/uXjVEFC5tiU=/?moveToWidget=3458764692740438204

### 3. Layer Interaction — от задания до отправки
`VocalAiQualityReportScheduler` (cron) → BullMQ → `VocalAiQualityReportProcessor.process(job)` → `SendDailyQualityReportUseCase.execute({ formedAt })`:
1. `ReportPeriod.forFormation`;
2. `repository.find(date)`, иначе `QualityScoreQuery.scoresForPeriod`. Нет звонков — `no_calls` и лог `warn`, конец. Иначе `DailyQualityReport.create` и `repository.createIfAbsent`;
3. `repository.findBaseline`;
4. `repository.reserve`. `null` — `already_handled` или `RetryLaterDeliveryError`;
5. канал не настроен — `skip` и `save`;
6. `compareWithBaseline` и `formatQualityReport`;
7. `GroupChatMessengerPort.send`, затем `markSent` и `save` с повторами. Transient — `releaseForRetry`, `save` и `RetryLaterDeliveryError`, повтор BullMQ. Остальные ошибки — `fail`, `save` и лог `error`.

Miro link: https://miro.com/app/board/uXjVEFC5tiU=/?moveToWidget=3458764692740438207

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронтенд не затрагивается)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

# Architecture: vocal-ai-personal-quality-report

## Scope
Backend: модуль `vocal-ai` (папки `personal-report/` во всех слоях, регистрация в `VocalAiQualityReportModule`), небольшие расширения `OrgSnapshot` и общего форматирования ежедневного отчёта, новый контракт модуля `telegram`. Миграция `063`. Фронтенда нет: интерфейс — сообщение в Telegram и админские эндпоинты.

Пути ниже — относительно `backend/src/modules/vocal-ai/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `PersonalQualityReport` (`domain/personal-report/personal-quality-report.ts`) | new | да | `reportDate`, `department: ReportDepartment`, `headUserId`, `period: ReportPeriod`, `day: ReportDay`, `employees: EmployeeDayResult[]`, `unlinked`, `parts: string[]`, `sentParts`, `messageIds`, `status`, `failureReason`, `reservedAt`, `sentAt` | Личный отчёт отдела за дату: результат расчёта, готовый текст и состояние доставки по частям |
| `EmployeeDayResult` (`domain/personal-report/employee-day-result.ts`) | new | нет (в составе отчёта) | `employeeKey`, `fullName`, `score: QualityScore`, `callsPeriod`, `callsDay`, `baseline: { date, score } \| null`, `mistakes: EmployeeMistake[]`, `phrasing` | Строка сотрудника в отчёте и его снимок для будущих сравнений |
| `DailyQualityReport` | existing | да | — | Не меняется; служит образцом переходов статусов |
| `OrgSnapshot` / `OrgDepartment` (`domain/analytics/org-snapshot.ts`) | existing (расширяется) | — | + `headUserId: string \| null`, `parentId: string \| null` | Руководитель отдела для выбора получателя |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Личный отчёт | `PersonalQualityReport` | `EmployeeDayResult`, `EmployeeMistake`, `ReportPeriod`, `ReportDay`, `ReportDepartment`, `UnlinkedEmployee` | Сотрудники уникальны по `employeeKey`; у всех `callsDay ≥ 1`; `0 ≤ sentParts ≤ parts.length`; `no_calls` ⇔ пустые `employees` и `parts`; переходы `pending → sending → sent/pending/failed`, `pending → skipped`; `sent` только при `sentParts = parts.length` |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `EmployeeMistake` (`domain/personal-report/employee-mistake.ts`) | `metricId`, `title`, `count`, `text: string \| null` | Неизменяемая строка ошибки; `count ≥ 1`; отображаемый текст — `text ?? title` |
| `ReportDay` (`domain/personal-report/report-day.ts`) | `date` (YYYY-MM-DD МСК), `from`, `to` | Вчерашние сутки по МСК от даты формирования; `forFormation(formedAt)` |
| `ReportDepartment` (`domain/personal-report/report-department.ts`) | `id`, `name` | Отдел портала в отчёте, название не пустое |
| `RecipientReadiness` (`domain/personal-report/recipient-readiness.ts`) | `'ok' \| 'not_linked' \| 'notifications_off' \| 'head_inactive' \| 'bot_not_configured'` | Результат проверки получателя, одна функция `resolveReadiness(...)` для `recipients` и доставки |
| `ReportPeriod`, `QualityScore`, `TrendMark` | existing | Переиспользуются без изменений |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `selectMistakes` (`domain/personal-report/select-mistakes.ts`) | domain | Топ-N критериев по частоте, при равенстве по названию; пусто → «ошибок нет» |
| `acceptPhrasing` (`domain/personal-report/accept-phrasing.ts`) | domain | Проверка ответа LLM: `criterionId` из входа, непустой текст, лимит длины; список отброшенного |
| `formatPersonalReport` (`domain/personal-report/format-personal-report.ts`) | domain | HTML-части сообщения, экранирование, сквозная нумерация, деление по сотрудникам |
| `number-format` (`domain/quality-report/number-format.ts`) | domain (existing, выносится) | Общие форматтеры процентов, изменений и дат из `format-quality-report.ts` |
| `BuildPersonalReportUseCase` (`application/personal-report/build-personal-report.use-case.ts`) | application | Расчёт отчёта отдела: оргструктура → запросы → базы → ошибки → LLM → агрегат с частями. Без сохранения; используют `run` и `send-test` |
| `RunPersonalReportsUseCase` (`application/personal-report/run-personal-reports.use-case.ts`) | application | Для отделов белого списка (или указанных): создать, если нет (`createIfAbsent`), затем доставить или пометить `manual_no_send` |
| `DeliverPersonalReportUseCase` (`application/personal-report/deliver-personal-report.use-case.ts`) | application | Резерв, проверка получателя, отправка частей с `sentParts`, фиксация статусов |
| `SendTestPersonalReportUseCase` (`application/personal-report/send-test-personal-report.use-case.ts`) | application | Построить отчёт отдела и отправить в указанный или тестовый чат, без сохранения; выдача отладки LLM |
| `ListPersonalReportRecipientsUseCase` (`application/personal-report/list-personal-report-recipients.use-case.ts`) | application | Отделы белого списка с готовностью доставки и несвязанными |
| `DeletePersonalReportsUseCase` (`application/personal-report/delete-personal-reports.use-case.ts`) | application | Удаление за даты (опционально по отделу) |
| `PersonalReportSettingsPort` / `PersonalReportSettings` (`application/personal-report/personal-report-settings.port.ts`, `infrastructure/config/personal-report-settings.ts`) | application / infrastructure | Значения блока `personalReport` и профиля |
| `EmployeeScoreQueryPort` / `EmployeeScoreQuery` (`domain/ports/employee-score-query.port.ts`, `infrastructure/persistence/personal-report/employee-score.query.ts`) | domain / infrastructure | Оценки сотрудников за период и число звонков за вчера |
| `EmployeeMistakesQueryPort` / `EmployeeMistakesQuery` (`domain/ports/employee-mistakes-query.port.ts`, `infrastructure/persistence/personal-report/employee-mistakes.query.ts`) | domain / infrastructure | Проваленные критерии основной группы за вчера с частотами и пояснениями |
| `PersonalReportRepositoryPort` / `PersonalReportRepository` (`domain/ports/personal-report-repository.port.ts`, `infrastructure/persistence/personal-report/personal-report.repository.ts`) | domain / infrastructure | Отчёты и снимки: вставка, поиск, базы, резерв, сохранение, удаление |
| `MistakePhrasingPort` / `OpenRouterMistakePhrasing` (`application/personal-report/mistake-phrasing.port.ts`, `infrastructure/llm/openrouter-mistake-phrasing.ts`) | application / infrastructure | Формулировки ошибок через LLM, таймаут, structured output |
| `TelegramRecipientLookupPort` (`backend/src/modules/telegram/contracts/telegram-recipient-lookup.ts`) | contract модуля `telegram` (new) | Чат и флаг уведомлений привязанного пользователя по `userId` |
| `AuthOrgStructureAdapter` | infrastructure (existing, расширяется) | Заполняет `headUserId`, `parentId` |
| `VocalAiPersonalReportScheduler` (`infrastructure/queue/vocal-ai-personal-report-scheduler.ts`) | infrastructure | Cron `personalReport.cron`, очередь `vocal-ai-personal-report` |
| `VocalAiPersonalReportProcessor` (`interface/queue/vocal-ai-personal-report.processor.ts`) | interface | Задание → `RunPersonalReportsUseCase`, переносы при временных ошибках |
| `PersonalReportAdminController` (`interface/http/personal-report-admin.controller.ts` + `.schemas.ts`, `.responses.ts`) | interface | `GET recipients`, `POST send-test`, `POST run`, `DELETE reports` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `PersonalQualityReport.create` | `{ reportDate, department, headUserId, period, day, employees, unlinked, parts }` | `PersonalQualityReport` (`pending`, или `skipped/no_calls` при пустых сотрудниках) | Новый отчёт после расчёта |
| `PersonalQualityReport.reserve / markPartSent / releaseForRetry / markSent / markFailed / skip` | `now`, `messageId`, `reason` | `void` | Переходы статусов и продвижение `sentParts` |
| `ReportDay.forFormation` | `formedAt: Date` | `ReportDay` | Вчерашние сутки по МСК |
| `selectMistakes` | `rows: MistakeRow[]`, `max: number` | `MistakeRow[]` | Топ-N с сортировкой при равенстве |
| `acceptPhrasing` | `input: PhrasingInput`, `output: PhrasingOutput`, `maxChars` | `{ texts: Map<metricId, string>, rejected: PhrasingOutputItem[] }` | Принять или отбросить формулировки |
| `formatPersonalReport` | `report: PersonalQualityReport` (без `parts`), `settings: { targetPercent, stableDeltaPercent, messageMaxChars }` | `string[]` | Части HTML |
| `resolveReadiness` | `{ isBotConfigured, head: OrgEmployee \| null, link: { chatId, notificationsEnabled } \| null }` | `RecipientReadiness` | Готовность доставки |
| `BuildPersonalReportUseCase.execute` | `{ departmentId, formedAt, llm: boolean }` | `{ report: PersonalQualityReport, debug: PhrasingDebug[] }` | Расчёт одного отдела |
| `RunPersonalReportsUseCase.execute` | `{ formedAt, send: boolean, departmentIds?: string[] }` | `PersonalRunResult[]` (`departmentId`, `outcome`, `status`, `retryAfterMs?`) | Cron и ручной `run` |
| `DeliverPersonalReportUseCase.execute` | `{ reportDate, departmentId, now }` | `'sent' \| 'already_handled' \| 'skipped' \| 'failed' \| { retryAfterMs }` | Доставка частей |
| `SendTestPersonalReportUseCase.execute` | `{ departmentId, formedAt, chatId?, dryRun, llm, debug }` | `{ outcome, parts, messageIds, failureReason, llm? }` | Тестовая отправка |
| `ListPersonalReportRecipientsUseCase.execute` | — | `RecipientRow[]` | Диагностика |
| `DeletePersonalReportsUseCase.execute` | `{ from, to, departmentId? }` | `{ deleted: number }` | Удаление |
| `EmployeeScoreQueryPort.scoresForPeriod` | `projectId, groupId, emails: string[], period: {from,to}, day: {from,to}` | `{ employeeKey, percent, callsPeriod, callsDay }[]` | Оценки сотрудников |
| `EmployeeMistakesQueryPort.mistakesForDay` | `projectId, groupId, emails: string[], day: {from,to}, maxReasons, reasonMaxChars` | `{ employeeKey, metricId, title, count, reasons: string[] }[]` | Проваленные критерии |
| `PersonalReportRepositoryPort.createIfAbsent` | `report` | `PersonalQualityReport` (сохранённый) | Вставка с сотрудниками одной транзакцией |
| `PersonalReportRepositoryPort.find` | `reportDate, departmentId` | `PersonalQualityReport \| null` | Сохранённый отчёт |
| `PersonalReportRepositoryPort.findBaselines` | `employeeKeys: string[], reportMonth, beforeDate` | `Map<employeeKey, { date, score }>` | Последние снимки сотрудников месяца |
| `PersonalReportRepositoryPort.reserve` | `reportDate, departmentId, now, staleBefore` | `PersonalQualityReport \| null` | `pending`/протухший `sending` → `sending` |
| `PersonalReportRepositoryPort.save` | `report` | `void` | Статус, `sentParts`, `messageIds` |
| `PersonalReportRepositoryPort.deleteBetween` | `from, to, departmentId?` | `number` | Удаление с каскадом |
| `MistakePhrasingPort.phrase` | `PhrasingInput: { items: { criterionId, title, count, totalCalls, reasons }[] }` | `PhrasingOutput: { items: { criterionId, text }[] }` | Вызов LLM (бросает при ошибке/таймауте) |
| `TelegramRecipientLookupPort.findByUserId` | `userId: string` | `{ chatId: bigint; notificationsEnabled: boolean } \| null` | Привязка пользователя |
| `CallAnalyticsQueryPort.knownEmployeeKeys` | `keys: string[]` | `string[]` | existing; проверить фильтр по проекту |

---

## Frontend — UI Model

Изменений во фронтенде нет: отчёт — сообщение Telegram, управление — админские HTTP-эндпоинты.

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
Неприменимо: фронтенд не затрагивается.

---

## Diagrams

Miro в этой сессии недоступен (сервер требует авторизации). Диаграммы описаны текстом; ссылки на доску добавятся после авторизации Miro.

### 1. Domain Entity Interaction
`PersonalQualityReport` (корень) владеет `ReportDepartment`, `ReportPeriod` (с 1-го числа, существующий VO), `ReportDay` (вчера), списком `EmployeeDayResult` и списком `UnlinkedEmployee`. `EmployeeDayResult` содержит `QualityScore` (оценка с начала месяца), опциональную базу `{ date, QualityScore }` и до N `EmployeeMistake`. Изменение и `TrendMark` вычисляются из `score` и базы. `selectMistakes` и `acceptPhrasing` готовят ошибки до создания агрегата; `formatPersonalReport` читает агрегат и возвращает `parts`, которые агрегат хранит. Состояние доставки (`status`, `sentParts`, `messageIds`) меняют только методы корня.

Miro link: `нет — Miro не авторизован`

### 2. External Modules Interaction
`AppModule` → `VocalAiQualityReportModule` (existing), который импортирует:
- `PostgresModule` — таблицы `vocal_ai_calls`, `vocal_ai_call_group_scores`, `vocal_ai_call_metric_scores`, `vocal_ai_metrics` (наполняет синхронизация `VocalAiModule`, прямой зависимости нет) и новые `vocal_ai_personal_reports`, `vocal_ai_personal_report_employees`;
- `TelegramModule` — `GroupChatMessengerPort.send` (Telegram Bot API `sendMessage`, синхронно в задании) и новый `TelegramRecipientLookupPort` (чтение `telegram_links`);
- `AuthModule` (новый импорт) — `ListDepartmentsUseCase`, `ListEmployeesUseCase` через `AuthOrgStructureAdapter`; проверить отсутствие цикла.

Внешние системы:
- OpenRouter через `OpenRouterMistakePhrasing` — синхронно в задании, с таймаутом и ограничением параллельности;
- BullMQ (Redis): планировщик в 09:00 МСК кладёт задание в очередь `vocal-ai-personal-report`, обработчик исполняет его асинхронно.

Цикла `telegram → assistant → vocal-ai` нет: `VocalAiModule` не импортирует ни `TelegramModule`, ни новый код.

Miro link: `нет — Miro не авторизован`

### 3. Layer Interaction — от задания и контроллера до ответа
Cron: `VocalAiPersonalReportScheduler` → BullMQ → `VocalAiPersonalReportProcessor.process(job)` → `RunPersonalReportsUseCase.execute({ formedAt, send: true })`, по каждому отделу белого списка:
1. `repository.find(date, dept)`; если нет — `BuildPersonalReportUseCase`:
   - `OrgStructurePort.snapshot()` → сотрудники и email, несвязанные (+ `knownEmployeeKeys`);
   - `EmployeeScoreQuery` → оставить `callsDay ≥ 1`; если пусто — отчёт `skipped/no_calls`;
   - `repository.findBaselines`;
   - `EmployeeMistakesQuery` → `selectMistakes` → `MistakePhrasingPort.phrase` (ошибка → фолбэк) → `acceptPhrasing`;
   - `PersonalQualityReport.create`, `formatPersonalReport` → `repository.createIfAbsent`.
2. `DeliverPersonalReportUseCase`: `repository.reserve` → `resolveReadiness` (`TelegramRecipientLookupPort`, `OrgSnapshot`) → не готов: `skip(reason)` → иначе части с `sentParts` через `GroupChatMessengerPort.send`, `save` после каждой → `sent`.
   - `GroupChatTransientError` → `releaseForRetry`, результат `retryAfterMs`;
   - `Unavailable`/`Rejected`/`Permanent` → `failed`;
   - сбой `save` после отправки → `PermanentDeliveryError`.
3. Процессор: был `retryAfterMs` → `moveToDelayed` + `DelayedError` (счётчик в `job.data`); исчерпано → `UnrecoverableError`, лог `error`.

HTTP: `PersonalReportAdminController` (JWT, `@Roles('admin')`, zod-схемы) → use case → ответ DTO из `.responses.ts`:
- `GET recipients` → `ListPersonalReportRecipientsUseCase`;
- `POST send-test` → `SendTestPersonalReportUseCase` (`BuildPersonalReportUseCase` + `GroupChatMessengerPort`, без репозитория);
- `POST run` → `RunPersonalReportsUseCase` (`send:false` → `skip('manual_no_send')`);
- `DELETE reports` → `DeletePersonalReportsUseCase`.

Ошибки: неизвестный отдел — 404, отдел вне белого списка в `run` — 400, одновременно `date` и `at` или `from > to` — 400.

Miro link: `нет — Miro не авторизован`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронта нет)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (текстом, без Miro)
- [x] Пользователь подтвердил переход к tasks.md

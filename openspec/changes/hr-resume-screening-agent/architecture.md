# Architecture: hr-resume-screening-agent

## Scope

Только backend. Новый модуль `src/modules/recruiting`: шлюз hh.ru, Google Sheets, LLM-оценщик, фоновая задача отбора и специалист оркестратора. Точечные правки затрагивают:
- `assistant`: регистрация специалиста, темы системных сообщений;
- `auth`: каталог прав;
- `notifications`: правило уведомления;
- `agent-files`: экспорт контракта чтения изображения.

Фронтенд не меняется: CC показывает специалиста через существующий чат.

Пути ниже даны относительно `backend/src/modules/`.

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение | Файл |
|---|---|---|---|---|---|
| `Screening` | new | да | `id`, `number`, `ownerId`, `sessionId`, `plan: ScreeningPlan`, `status: ScreeningStatus`, `outcome: ScreeningOutcome \| null`, `counters: ScreeningCounters`, `cursor: SearchCursor`, `cancelRequested`, `createdAt`, `startedAt`, `finishedAt` | Задача отбора: план, жизненный цикл, прогресс | `recruiting/domain/screening.ts` |
| `ResumeEvaluation` | new | нет (принадлежит `Screening` по `screeningId`, хранится отдельно из-за объёма) | `screeningId`, `resumeId`, `resumeUrl`, `verdict: ResumeVerdict`, `writtenAt \| null`, `evaluatedAt` | Итог оценки одного резюме, отметка записи в таблицу | `recruiting/domain/resume-evaluation.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты, которые защищает |
|---|---|---|---|
| Screening | `Screening` | `ScreeningPlan`, `ScreeningCounters`, `SearchCursor`, `ScreeningOutcome` | <ul><li>переходы `queued → running → completed / failed / cancelled`; конечный статус не меняется</li><li>`completed` всегда с причиной, `failed` всегда с кодом</li><li>`written ≤ target`; `viewed ≤ maxViewed`</li><li>план неизменяем после создания</li><li>отмена конечной задачи — ошибка домена `ScreeningAlreadyFinishedError`</li><li>условия остановки вычисляет только агрегат (`nextAfterPage`)</li></ul> |

`ResumeEvaluation` не входит в агрегат по составу: на задачу их до 2000. Агрегат держит только счётчики, а уникальность `(screeningId, resumeId)` обеспечивает репозиторий.

### Value Objects
| Name | Поля | Почему VO | Файл |
|---|---|---|---|
| `ScreeningPlan` | `title`, `search: SearchParams`, `criteria: ScreeningCriteria`, `target`, `maxViewed`, `sheet: SheetTarget` | Неизменяем; при создании проверяет диапазоны (`target` 1..200, `maxViewed` 1..2000, значение по умолчанию `min(target×20, 2000)`) | `recruiting/domain/screening-plan.ts` |
| `SearchParams` | словарь параметров `GET /resumes` | Белый список ключей (`text`, `area`, `experience`, `salary_from`, `salary_to`, `currency`, `age_from`, `age_to`, `gender`, `education_level`, `employment`, `schedule`, `period`, `order_by`, `label`, `professional_role`, `relocation`, `citizenship`, `job_search_status`); `page` и `per_page` запрещены | `recruiting/domain/search-params.ts` |
| `ScreeningCriteria` | `mustHave[]`, `niceToHave[]`, `dealBreakers[]` | Пункт — непустая строка ≤300; есть хотя бы один `mustHave` или `niceToHave` | `recruiting/domain/screening-criteria.ts` |
| `SheetTarget` | `spreadsheetId`, `sheetId`, `sheetTitle`, `linkColumn`, `summaryColumn`, `createHeaders` | Колонки — буквы A..ZZ, разные; `spreadsheetId` непустой | `recruiting/domain/sheet-target.ts` |
| `SheetLink` | `spreadsheetId`, `gid \| null` | Разбор ссылки `docs.google.com/spreadsheets/d/<id>/…#gid=`; чужая ссылка — `InvalidSheetLinkError` | `recruiting/domain/sheet-link.ts` |
| `ScreeningStatus` | `queued \| running \| completed \| failed \| cancelled` | Закрытый набор, переходы в `Screening` | `recruiting/domain/screening-status.ts` |
| `ScreeningOutcome` | `{ kind: 'completed', reason: target_reached \| limit_reached \| exhausted }`, `{ kind: 'failed', code: hh_auth_lost \| hh_daily_limit \| sheet_access_lost \| internal }` или `{ kind: 'cancelled' }` | Причина и код неотделимы от конечного статуса | `recruiting/domain/screening-outcome.ts` |
| `ScreeningCounters` | `viewed`, `evaluated`, `matched`, `written` | Неотрицательные; `written ≤ matched ≤ evaluated` | `recruiting/domain/screening-counters.ts` |
| `SearchCursor` | `nextPage`, `perPage=100` | Не выходит за глубину 2000 (`isExhausted`) | `recruiting/domain/search-cursor.ts` |
| `ResumeVerdict` | `decision: match \| reject`, `score 0..10`, `summary ≤500`, `unverifiable[]` | Результат оценки, проверяется при создании; `toSheetSummary()` добавляет строку «Не видно в выдаче: …» | `recruiting/domain/resume-verdict.ts` |
| `ResumeProjection` | `key`, `title`, `age`, `area`, `salary`, `totalExperienceMonths`, `experience[]`, `education`, `citizenship[]` | Проекция элемента выдачи без персональных данных; строится только из элемента выдачи (`fromSearchItem`) | `recruiting/domain/resume-projection.ts` |
| `SearchResumeItem` | `id`, `alternateUrl`, остальной элемент выдачи как есть | Типизированный элемент выдачи hh | `recruiting/domain/search-resume-item.ts` |

### Ports (domain/ports)
| Port | Методы | Адаптер | Файл порта |
|---|---|---|---|
| `HhAccessTokenPort` | `getAccessToken(): string \| null` | `CodeHhAccessToken` (константа из `hh-test-token.ts`) | `recruiting/domain/ports/hh-access-token.port.ts` |
| `HhResumeSearchPort` | `searchPage(params, page, perPage)` | `HttpHhResumeSearch` | `recruiting/domain/ports/hh-resume-search.port.ts` |
| `SpreadsheetPort` | `describeSheet(link)`, `readColumn(target, column)`, `writeHeaders(target)`, `appendRows(target, rows)`, `serviceAccountEmail()` | `GoogleSheetsSpreadsheet` | `recruiting/domain/ports/spreadsheet.port.ts` |
| `ResumeEvaluatorPort` | `evaluate(criteria, projections[])` | `LlmResumeEvaluator` | `recruiting/domain/ports/resume-evaluator.port.ts` |
| `ScreeningRepositoryPort` | `nextNumber()`, `insert`, `save`, `findOwned(id, ownerId)`, `findLatestOwned(ownerId)`, `findActiveOwned(ownerId)`, `findById(id)` | `SlonikScreeningRepository` | `recruiting/domain/ports/screening-repository.port.ts` |
| `ResumeEvaluationRepositoryPort` | `evaluatedIds(screeningId, ids)`, `insertMany`, `markWritten(screeningId, ids, at)`, `findByResume(screeningId, resumeId)`, `topWritten(screeningId, limit)` | `SlonikResumeEvaluationRepository` | `recruiting/domain/ports/resume-evaluation-repository.port.ts` |
| `ScreeningQueuePort` | `enqueueStep(screeningId, delayMs?)` | `BullmqScreeningQueue` | `recruiting/domain/ports/screening-queue.port.ts` |
| `RecruitingAccessPort` | `canScreen(userId)` | `AccessScopeRecruitingAccess` | `recruiting/domain/ports/recruiting-access.port.ts` |
| `ImageReaderPort` | `read(ctx, fileId, question)` | `AgentFilesImageReader` (через контракт `agent-files`) | `recruiting/domain/ports/image-reader.port.ts` |
| `ScreeningNotifierPort` | `finished(screening, top[])` | `SystemMessageScreeningNotifier` (через `PostSystemMessagePort`) | `recruiting/domain/ports/screening-notifier.port.ts` |
| `ClockPort` | `now()` | `SystemClock` | `recruiting/domain/ports/clock.port.ts` |

### Services
| Service | Слой | Ответственность | Файл |
|---|---|---|---|
| `InspectSheetUseCase` | application | Ссылка → `SheetTarget`: лист по gid, колонки по заголовкам или предложение свободных; доступ к таблице → понятная ошибка | `recruiting/application/inspect-sheet.use-case.ts` |
| `PreviewSearchUseCase` | application | Один запрос первой страницы: `found`, `available`, до 5 примеров | `recruiting/application/preview-search.use-case.ts` |
| `StartScreeningUseCase` | application | Проверка права, одной активной задачи и плана; создание `Screening` и первого шага в очереди | `recruiting/application/start-screening.use-case.ts` |
| `GetScreeningUseCase` | application | Статус своей задачи по номеру или последней | `recruiting/application/get-screening.use-case.ts` |
| `CancelScreeningUseCase` | application | Флаг отмены; `queued` отменяется сразу с итоговым сообщением | `recruiting/application/cancel-screening.use-case.ts` |
| `ExplainEvaluationUseCase` | application | Вердикт, балл и саммари резюме из результатов задачи | `recruiting/application/explain-evaluation.use-case.ts` |
| `RunScreeningStepUseCase` | application | Один шаг конвейера: страница → дедуп → оценка пачками → запись → счётчики → следующий шаг или финал | `recruiting/application/run-screening-step.use-case.ts` |
| `ScreeningSummaryFormatter` | domain | Шаблон итогового сообщения: статус, причина, счётчики, ссылка на лист, топ-5, подсказка для `failed` | `recruiting/domain/format-screening-summary.ts` |
| `RecruitingPermissionGuard` | application | `ensureCanScreen(userId)` → `RecruitingAccessDeniedError`; вызывается первым в каждом use case инструментов | `recruiting/application/recruiting-permission-guard.ts` |
| `HttpHhClient` | infrastructure | Заголовки `Authorization` и `HH-User-Agent`, разбор ошибок hh в ошибки домена, до 3 повторов 5xx | `recruiting/infrastructure/hh/http-hh-client.ts` |
| `HttpHhResumeSearch` | infrastructure | `GET /resumes` через `HttpHhClient`, граница глубины 2000 | `recruiting/infrastructure/hh/http-hh-resume-search.ts` |
| `CodeHhAccessToken` | infrastructure | Временный адаптер токена тестового этапа | `recruiting/infrastructure/hh/code-hh-access-token.ts` + `hh-test-token.ts` |
| `GoogleSheetsSpreadsheet` | infrastructure | `googleapis` Sheets v4 от сервисного аккаунта; 403/404 → `SheetAccessDeniedError` | `recruiting/infrastructure/google/google-sheets-spreadsheet.ts` |
| `LlmResumeEvaluator` | infrastructure | Промпт оценщика и структурированный вывод (Zod) на пачку | `recruiting/infrastructure/llm/llm-resume-evaluator.ts`, `resume-evaluator-prompt.ts` |
| `SlonikScreeningRepository`, `SlonikResumeEvaluationRepository` | infrastructure | Хранение задач и результатов | `recruiting/infrastructure/persistence/*.repository.ts` |
| `BullmqScreeningQueue`, `ScreeningStepProcessor` | infrastructure | Очередь `recruiting-screening` (concurrency 1, `jobId = <id>:<page>`); процессор вызывает `RunScreeningStepUseCase` и решает о повторе по типу ошибки | `recruiting/infrastructure/queue/*.ts` |
| `ScreeningRecoveryOnBoot` | infrastructure | При старте ставит шаг для задач `running` и `queued` без job в очереди | `recruiting/infrastructure/queue/screening-recovery.on-boot.ts` |
| `AccessScopeRecruitingAccess` | infrastructure | `recruiting.screen` через `AccessScopeResolver` на каждый вызов | `recruiting/infrastructure/auth/access-scope-recruiting-access.ts` |
| `SystemMessageScreeningNotifier` | infrastructure | Итог → `PostSystemMessagePort.request` с темой `resume-screening.*` и `dedupKey = screening:<id>:<status>` | `recruiting/infrastructure/assistant/system-message-screening-notifier.ts` |
| `RecruitingAgentCapability` | interface | `name='recruiting'`, `mode` как у специалистов с историей чата, промпт и инструменты | `recruiting/interface/agent/recruiting-agent.capability.ts`, `recruiting-agent-prompt.ts` |
| `recruiting-tools` | interface | Инструменты: `inspect_sheet`, `preview_search`, `read_portrait_image`, `start_screening`, `screening_status`, `cancel_screening`, `explain_resume`; Zod-схемы и представление ответов | `recruiting/interface/agent/recruiting-tools.ts`, `recruiting-tool-schemas.ts`, `present-recruiting.ts` |
| `recruitingConfig` | config | Модели специалиста и оценщика, `batchSize=10`, `targetMax=200`, `maxViewedCap=2000`, `defaultViewedPerTarget=20`, повторы | `recruiting/recruiting.config.ts` |

**Правки существующих модулей:**

| Где | Status | Что | Файл |
|---|---|---|---|
| `auth` | existing | `recruiting.screen` в `PERMISSIONS` (без области) и в каталоге с описанием «Подбор резюме hh.ru через агента» | `auth/domain/access/permission.ts`, `permission-catalog.ts` |
| `assistant` | existing | Темы `resume-screening.completed\|failed\|cancelled`; `subject` — объединение `{ fileId, fileName }` \| `{ screeningId, title }` по теме | `assistant/contracts/system-message.command.ts`, `chat-system-message-posted.event.ts` |
| `assistant` | existing | Специалист `recruiting` в профиле «приложение»; правило маршрутизации в промпте оркестратора | `assistant/infrastructure/agent-profile-factory.ts`, `assistant.module.ts` |
| `notifications` | existing | Тип `resume-screening.completed\|failed`, правило по теме системного сообщения; `cancelled` пропускается | `notifications/domain/notification-type.ts`, `resume-screening-notification.rule.ts`, `application/chat-system-message-posted.subscriber.ts` |
| `agent-files` | existing | Экспорт контракта чтения изображения поверх `ViewImageUseCase` | `agent-files/contracts/read-attached-image.port.ts`, `agent-files.module.ts` |
| `recruiting` | new | Доступы тестового этапа константами: `HH-User-Agent`, email и private key сервисного аккаунта Google | `recruiting/infrastructure/test-credentials.ts` |
| БД | new | `recruiting_screenings`, `recruiting_resume_evaluations` | `db/migrations/NNN_recruiting_screenings.sql` |

### Method Signatures
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `InspectSheetUseCase.execute` | `{ userId, url }` | `SheetInspection { target: SheetTarget, headersFound: boolean }` | Ошибки: `RecruitingAccessDeniedError`, `InvalidSheetLinkError`, `SheetAccessDeniedError(serviceAccountEmail)`, `SheetNotFoundError` |
| `PreviewSearchUseCase.execute` | `{ userId, search: SearchParams }` | `SearchPreview { found, available, samples[≤5] }` | Ошибки: `HhAuthorizationLostError`, `HhInvalidParamsError(message)`, `HhDailyLimitError`, `RecruitingNotConfiguredError` |
| `ImageReaderPort.read` | `ctx, fileId, question` | `string` | Текст портрета со скриншота; сбой → `ImageUnreadableError` |
| `StartScreeningUseCase.execute` | `{ userId, sessionId, plan: ScreeningPlanInput }` | `{ screeningId, number }` | Ошибки: `InvalidScreeningPlanError(violations[])`, `ActiveScreeningExistsError(number)` |
| `GetScreeningUseCase.execute` | `{ userId, number? }` | `ScreeningView { number, title, status, outcome, counters, target, maxViewed, sheetUrl }` | Без `number` — последняя задача; чужая или отсутствующая → `ScreeningNotFoundError` |
| `CancelScreeningUseCase.execute` | `{ userId, number? }` | `ScreeningView` | `ScreeningAlreadyFinishedError` для конечной задачи |
| `ExplainEvaluationUseCase.execute` | `{ userId, number?, resumeUrlOrId }` | `{ verdict: ResumeVerdict, written: boolean }` | `ResumeNotEvaluatedError`, если резюме не оценивалось в задаче |
| `RunScreeningStepUseCase.execute` | `{ screeningId }` | `StepResult: 'continued' \| 'finished' \| 'skipped'` | `skipped` для конечной задачи; бросает `TransientStepError` для повтора процессором |
| `Screening.create` | `{ id, number, ownerId, sessionId, plan, now }` | `Screening` | Статус `queued` |
| `Screening.start` | `now` | `void` | `queued → running` (идемпотентно для `running`) |
| `Screening.recordPage` | `{ viewed, evaluated, matched, written, pageWasEmpty }` | `void` | Двигает курсор и счётчики |
| `Screening.nextAfterPage` | — | `'continue' \| ScreeningOutcome` | Порядок проверки: отмена → `target_reached` → `limit_reached` → `exhausted` |
| `Screening.remainingToWrite` / `remainingToView` | — | `number` | `target − written` / `maxViewed − viewed` |
| `Screening.requestCancel` | `now` | `'cancelled_now' \| 'after_step'` | `queued` — сразу в `cancelled` |
| `Screening.finish` | `outcome, now` | `void` | В конечный статус; повтор — ошибка домена |
| `Screening.fail` | `code, now` | `void` | `failed` с кодом |
| `HhResumeSearchPort.searchPage` | `params: SearchParams, page, perPage` | `SearchPage { found, pages, items: SearchResumeItem[] }` | За глубиной 2000 — пустая страница без запроса |
| `ResumeEvaluatorPort.evaluate` | `criteria, projections: ResumeProjection[]` | `Map<key, ResumeVerdict>` | Пропущенный `key` в ответе → `TransientStepError` |
| `SpreadsheetPort.describeSheet` | `SheetLink` | `{ spreadsheetId, sheetId, sheetTitle, headerRow: string[] }` | — |
| `SpreadsheetPort.readColumn` | `target, column` | `string[]` | Значения колонки ссылок для дедупа |
| `SpreadsheetPort.appendRows` | `target, rows: { link, summary }[]` | `void` | `values.append`, `INSERT_ROWS`, `RAW` |
| `ScreeningNotifierPort.finished` | `screening, top: ResumeEvaluation[]` | `void` | Итоговое сообщение в чат `sessionId` |
| `RecruitingAccessPort.canScreen` | `userId` | `Promise<boolean>` | Свежие права на каждый вызов |

---

## Frontend — UI Model

Изменений нет. Специалист работает в существующем чате CC (`control-center`): план, статус и итоги приходят обычными сообщениями агента, итог задачи — системным сообщением, уведомления — через существующие каналы.

### Pages
| Page | Route | Структура | Назначение |
|---|---|---|---|
| — | — | — | — |

### Features
| Feature | Статус | Публичный API | model/ | Назначение |
|---|---|---|---|---|
| — | — | — | — | — |

### UI-компоненты
| Component | Расположение | Props | Назначение |
|---|---|---|---|
| — | — | — | — |

### Hooks (model)
| Hook | Расположение | Тип | Возвращает |
|---|---|---|---|
| — | — | — | — |

### Паттерны, которые нужно учесть при проектировании
Не применимо: фронтенд не меняется.

---

## Diagrams

Доска: https://miro.com/app/board/uXjVEEzggU4=/. Исходники диаграмм — [diagrams.md](diagrams.md).

### 1. Domain Entity Interaction
Miro link: https://miro.com/app/board/uXjVEEzggU4=/?moveToWidget=3458764692935574493

### 2. External Modules Interaction
Miro link: https://miro.com/app/board/uXjVEEzggU4=/?moveToWidget=3458764692935574488

### 3. Layer Interaction — от инструмента агента до итогового сообщения
Miro link: https://miro.com/app/board/uXjVEEzggU4=/?moveToWidget=3458764692935574500

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — не применимо, фронт не меняется
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

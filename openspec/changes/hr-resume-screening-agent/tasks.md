## 1. recruiting, домен: план задачи и value objects
> track: backend
> depends: —
> specs: resume-screening → «План задачи отбора»; resume-screening-agent-tools → «Разбор таблицы по ссылке»; resume-screening → «Оценка по данным выдачи»
> arch: Value Objects/ScreeningPlan; Value Objects/SearchParams; Value Objects/ScreeningCriteria; Value Objects/SheetTarget; Value Objects/SheetLink; Value Objects/ResumeVerdict; Value Objects/ResumeProjection; Value Objects/SearchResumeItem
> files: backend/src/modules/recruiting/domain/{screening-plan,search-params,screening-criteria,sheet-target,sheet-link,resume-verdict,resume-projection,search-resume-item,errors}.ts, backend/src/modules/recruiting/spec/domain/**
> frames: —

- [ ] 1.1 TDD: `SearchParams` принимает только ключи из белого списка, `page` и `per_page` запрещены; ошибка перечисляет допустимые ключи. `ScreeningCriteria` требует непустые пункты до 300 символов и хотя бы один `mustHave` или `niceToHave`. Тесты: backend/src/modules/recruiting/spec/domain/search-params.spec.ts, screening-criteria.spec.ts. Реализация: domain/search-params.ts, domain/screening-criteria.ts, domain/errors.ts. Готово, когда тесты green и typecheck проходит
- [ ] 1.2 TDD: `ScreeningPlan.create` проверяет `target` в диапазоне 1..200 и `maxViewed` в диапазоне 1..2000; без `maxViewed` подставляет `min(target×20, 2000)`; `title` до 100 символов. Нарушения возвращаются списком в `InvalidScreeningPlanError`. `SheetTarget`: колонки — буквы A..ZZ, и они разные. Тесты: spec/domain/screening-plan.spec.ts, sheet-target.spec.ts. Реализация: domain/screening-plan.ts, domain/sheet-target.ts. Готово, когда тесты green
- [ ] 1.3 TDD: `SheetLink.parse` извлекает `spreadsheetId` и `gid` из `#gid=` или `?gid=`; без `gid` возвращает `null`; ссылка не на Google Таблицу даёт `InvalidSheetLinkError`. Тесты: spec/domain/sheet-link.spec.ts. Реализация: domain/sheet-link.ts. Готово, когда тесты green
- [ ] 1.4 TDD: `ResumeProjection.fromSearchItem` строит проекцию без ФИО, фото, `owner`, `id`, ссылок и контактов: `title`, `age`, `area.name`, `salary`, `total_experience.months`, `experience[]` (`company`, `position`, `start`, `end`, `area`), `education.level`/`primary`, `citizenship`, плюс ключ пачки. Фикстура — элемент выдачи из explore. `ResumeVerdict` проверяет `score` 0..10 и `summary` до 500 символов; `toSheetSummary()` при непустом `unverifiable` добавляет строку «Не видно в выдаче: …». Тесты: spec/domain/resume-projection.spec.ts, resume-verdict.spec.ts; фикстура spec/support/search-item.fixture.json. Реализация: domain/resume-projection.ts, resume-verdict.ts, search-resume-item.ts. Готово, когда тесты green

## 2. recruiting, домен: агрегат `Screening`, итоговое сообщение и порты
> track: backend
> depends: 1
> specs: resume-screening → «Жизненный цикл задачи»; resume-screening → «Отмена задачи»; resume-screening → «Отбор по странице выдачи»; resume-screening → «Итоговое сообщение в чат»
> arch: Entities/Screening; Entities/ResumeEvaluation; Aggregates/Screening; Value Objects/ScreeningStatus; Value Objects/ScreeningOutcome; Value Objects/ScreeningCounters; Value Objects/SearchCursor; Services/ScreeningSummaryFormatter; Ports (domain/ports)
> files: backend/src/modules/recruiting/domain/{screening,resume-evaluation,screening-status,screening-outcome,screening-counters,search-cursor,format-screening-summary}.ts, backend/src/modules/recruiting/domain/ports/*.port.ts, backend/src/modules/recruiting/spec/domain/**
> frames: —

- [ ] 2.1 TDD: переходы статусов `Screening` (`create` даёт `queued`, `start`, `finish`, `fail`); конечный статус не меняется, повтор даёт ошибку домена; `completed` всегда с причиной, `failed` всегда с кодом. `SearchCursor.isExhausted` срабатывает на глубине 2000. Тесты: spec/domain/screening.spec.ts, search-cursor.spec.ts. Реализация: domain/screening.ts, screening-status.ts, screening-outcome.ts, screening-counters.ts, search-cursor.ts. Готово, когда тесты green
- [ ] 2.2 TDD: `recordPage` двигает курсор и счётчики (`written ≤ matched ≤ evaluated`). `nextAfterPage` проверяет условия по порядку: отмена → `target_reached` → `limit_reached` → `exhausted`, иначе возвращает `continue`. `remainingToWrite` и `remainingToView` считают остаток. `requestCancel`: `queued` переходит в `cancelled` сразу, `running` — после шага, конечная задача даёт `ScreeningAlreadyFinishedError`. Тесты: spec/domain/screening.spec.ts. Реализация: domain/screening.ts, domain/resume-evaluation.ts. Готово, когда тесты green
- [ ] 2.3 TDD: `formatScreeningSummary` по шаблону выводит номер, название, статус и причину или код, счётчики, ссылку на лист и до 5 записанных резюме с наибольшим баллом (ссылка, балл, первая фраза саммари). Для каждого кода `failed` есть подсказка: обновить токен hh, вернуть доступ к таблице, повторить завтра. Тесты: spec/domain/format-screening-summary.spec.ts. Реализация: domain/format-screening-summary.ts. Готово, когда тесты green
- [ ] 2.4 Порты `HhAccessTokenPort`, `HhResumeSearchPort`, `SpreadsheetPort`, `ResumeEvaluatorPort`, `ScreeningRepositoryPort`, `ResumeEvaluationRepositoryPort`, `ScreeningQueuePort`, `RecruitingAccessPort`, `ImageReaderPort`, `ScreeningNotifierPort`, `ClockPort` (abstract class, сигнатуры — из architecture.md, «Method Signatures») и in-memory test doubles в spec/support/. Без тестов: только контракты и двойники, их поведение проверяют тесты групп 3–4. Готово, когда typecheck проходит

## 3. recruiting, application: инструменты до запуска и запуск
> track: backend
> depends: 2
> specs: resume-screening-agent-tools → «Доступ по праву»; resume-screening-agent-tools → «Разбор таблицы по ссылке»; resume-screening-agent-tools → «Фильтры поиска и предпросмотр»; resume-screening → «Одна активная задача на пользователя»; resume-screening → «План задачи отбора»
> arch: Services/RecruitingPermissionGuard; Services/InspectSheetUseCase; Services/PreviewSearchUseCase; Services/StartScreeningUseCase; Method Signatures/InspectSheetUseCase.execute; Method Signatures/PreviewSearchUseCase.execute; Method Signatures/StartScreeningUseCase.execute
> files: backend/src/modules/recruiting/application/{recruiting-permission-guard,inspect-sheet.use-case,preview-search.use-case,start-screening.use-case,errors}.ts, backend/src/modules/recruiting/spec/application/**
> frames: —

- [ ] 3.1 TDD: `RecruitingPermissionGuard.ensureCanScreen` без права бросает `RecruitingAccessDeniedError`, при пустом токене hh — `RecruitingNotConfiguredError`; права читаются на каждый вызов. Тесты: spec/application/recruiting-permission-guard.spec.ts. Реализация: application/recruiting-permission-guard.ts, application/errors.ts. Готово, когда тесты green
- [ ] 3.2 TDD: `InspectSheetUseCase` находит лист по gid, а без gid берёт первый. Колонки «Ссылка» и «Саммари» ищет без учёта регистра и пробелов; если их нет, предлагает первые свободные колонки строки 1 с `createHeaders=true`. Нет доступа → `SheetAccessDeniedError` с адресом сервисного аккаунта. Без права обращений к таблице нет. Тесты: spec/application/inspect-sheet.use-case.spec.ts. Реализация: application/inspect-sheet.use-case.ts. Готово, когда тесты green
- [ ] 3.3 TDD: `PreviewSearchUseCase` делает один запрос страницы 0 и возвращает `found`, `available = min(found, 2000)` и до 5 примеров (должность, город, стаж). Ошибки hh (`HhAuthorizationLostError`, `HhInvalidParamsError`, `HhDailyLimitError`) пробрасываются как есть. Тесты: spec/application/preview-search.use-case.spec.ts. Реализация: application/preview-search.use-case.ts. Готово, когда тесты green
- [ ] 3.4 TDD: `StartScreeningUseCase` проверяет право, отсутствие активной задачи (иначе `ActiveScreeningExistsError` с номером) и план, затем создаёт `Screening` (`queued`, следующий `number`, `sessionId` чата) и ставит первый шаг в очередь. Невалидный план не создаёт задачу. Тесты: spec/application/start-screening.use-case.spec.ts. Реализация: application/start-screening.use-case.ts. Готово, когда тесты green

## 4. recruiting, application: шаг конвейера, статус, отмена, объяснение
> track: backend
> depends: 2
> specs: resume-screening → «Отбор по странице выдачи»; resume-screening → «Оценка по данным выдачи»; resume-screening → «Запись подходящих в таблицу»; resume-screening → «Устойчивость к сбоям»; resume-screening → «Отмена задачи»; resume-screening → «Итоговое сообщение в чат»; resume-screening-agent-tools → «Статус и отмена из чата»
> arch: Services/RunScreeningStepUseCase; Services/GetScreeningUseCase; Services/CancelScreeningUseCase; Services/ExplainEvaluationUseCase; Method Signatures/RunScreeningStepUseCase.execute; Method Signatures/GetScreeningUseCase.execute; Method Signatures/CancelScreeningUseCase.execute; Method Signatures/ExplainEvaluationUseCase.execute
> files: backend/src/modules/recruiting/application/{run-screening-step,get-screening,cancel-screening,explain-evaluation}.use-case.ts, backend/src/modules/recruiting/spec/application/**
> frames: —

- [ ] 4.1 TDD: `RunScreeningStepUseCase`, сценарий «первый шаг и страница»:
  - переводит задачу в `running`;
  - при `createHeaders` пишет заголовки;
  - читает колонку ссылок;
  - отбрасывает резюме, которые уже оценены в задаче или уже есть на листе;
  - оценивает пачками по `batchSize`, учитывая `remainingToView`;
  - сохраняет вердикты;
  - дописывает `match` не больше `remainingToWrite`, затем ставит `markWritten`;
  - обновляет счётчики и ставит следующий шаг.
  
  Тесты: spec/application/run-screening-step.use-case.spec.ts. Реализация: application/run-screening-step.use-case.ts. Готово, когда тесты green
- [ ] 4.2 TDD: `RunScreeningStepUseCase`, сценарий «финал и ошибки»:
  - `target_reached`, `limit_reached`, `exhausted` и отмена → `finish` и `ScreeningNotifierPort.finished` с топ-5;
  - `HhAuthorizationLostError` → `failed/hh_auth_lost`, `HhDailyLimitError` → `failed/hh_daily_limit`, `SheetAccessDeniedError` → `failed/sheet_access_lost`, каждый случай с итоговым сообщением;
  - временный сбой → `TransientStepError`;
  - конечная задача → `skipped`;
  - повтор шага после падения не записывает ссылки, которые уже есть на листе.
  
  Тесты: тот же файл. Реализация: тот же файл. Готово, когда тесты green
- [ ] 4.3 TDD: `GetScreeningUseCase` без номера возвращает последнюю задачу пользователя, чужая задача даёт `ScreeningNotFoundError`. `CancelScreeningUseCase`: `queued` → `cancelled` сразу и итоговое сообщение; `running` → флаг; конечная задача → `ScreeningAlreadyFinishedError`. `ExplainEvaluationUseCase` находит результат по ссылке или id резюме, иначе бросает `ResumeNotEvaluatedError`. Все три use case сначала проверяют право. Тесты: spec/application/get-screening.use-case.spec.ts, cancel-screening.use-case.spec.ts, explain-evaluation.use-case.spec.ts. Реализация: соответствующие use case. Готово, когда тесты green

## 5. recruiting, infrastructure: hh.ru
> track: backend
> depends: 2
> specs: hh-gateway → «Служебный токен тестового этапа»; hh-gateway → «Обязательные заголовки запросов к hh»; hh-gateway → «Поиск резюме по странице»; hh-gateway → «Ошибки hh»
> arch: Services/HttpHhClient; Services/HttpHhResumeSearch; Services/CodeHhAccessToken; Method Signatures/HhResumeSearchPort.searchPage
> files: backend/src/modules/recruiting/infrastructure/hh/**, backend/src/modules/recruiting/spec/infrastructure/hh/**
> frames: —

- [ ] 5.1 `hh-test-token.ts` с экспортом пустой строки `HH_TEST_ACCESS_TOKEN` и комментарием «временно до change авторизации, токен вписывается вручную» и `CodeHhAccessToken` (пустая строка → `null`). Без тестов: константа и тривиальный адаптер. Готово, когда typecheck проходит
- [ ] 5.2 TDD: `HttpHhClient` (`fetch`):
  - ставит заголовки `Authorization: Bearer` и `HH-User-Agent` из конфига;
  - разбирает ошибки: `token_expired`, `token_revoked`, `bad_authorization` и прочие 401/403 → `HhAuthorizationLostError`; 429 с `daily_resume_search_limit_*` → `HhDailyLimitError`; 400 → `HhInvalidParamsError` с текстом hh;
  - повторяет 5xx и сетевые ошибки до 3 раз с паузой, затем бросает `HhTemporaryError`;
  - не пишет токен в логи.
  
  Тесты: spec/infrastructure/hh/http-hh-client.spec.ts (подменённый `fetch`). Реализация: infrastructure/hh/http-hh-client.ts. Готово, когда тесты green
- [ ] 5.3 TDD: `HttpHhResumeSearch.searchPage` вызывает `GET /resumes` с параметрами, `page` и `per_page`, массивы передаёт повтором ключа и возвращает `{ found, pages, items }`. Если `page × perPage ≥ 2000`, возвращает пустую страницу без запроса. Тесты: spec/infrastructure/hh/http-hh-resume-search.spec.ts. Реализация: infrastructure/hh/http-hh-resume-search.ts. Готово, когда тесты green

## 6. recruiting, infrastructure: Google Sheets и LLM-оценщик
> track: backend
> depends: 2
> specs: resume-screening → «Запись подходящих в таблицу»; resume-screening → «Оценка по данным выдачи»; resume-screening-agent-tools → «Разбор таблицы по ссылке»
> arch: Services/GoogleSheetsSpreadsheet; Services/LlmResumeEvaluator; Method Signatures/SpreadsheetPort.describeSheet; Method Signatures/SpreadsheetPort.readColumn; Method Signatures/SpreadsheetPort.appendRows; Method Signatures/ResumeEvaluatorPort.evaluate
> files: backend/src/modules/recruiting/infrastructure/google/**, backend/src/modules/recruiting/infrastructure/llm/**, backend/src/modules/recruiting/spec/infrastructure/{google,llm}/**
> frames: —

- [ ] 6.1 TDD: `GoogleSheetsSpreadsheet` на `googleapis` Sheets v4 с JWT сервисного аккаунта из `GOOGLE_SERVICE_ACCOUNT_JSON`:
  - `describeSheet` вызывает `spreadsheets.get` (только `sheets.properties`) и читает строку 1;
  - `readColumn`;
  - `writeHeaders`;
  - `appendRows` (`values.append`, `INSERT_ROWS`, `RAW`, диапазон от `linkColumn` до `summaryColumn`);
  - 403/404 → `SheetAccessDeniedError` / `SheetNotFoundError`;
  - `serviceAccountEmail` берётся из ключа.
  
  Тесты: spec/infrastructure/google/google-sheets-spreadsheet.spec.ts (подменённый клиент). Реализация: infrastructure/google/google-sheets-spreadsheet.ts. Готово, когда тесты green
- [ ] 6.2 TDD: `LlmResumeEvaluator` строит промпт с критериями и проекциями пачки и получает структурированный вывод (Zod) `{ key, verdict, score, summary, unverifiable[] }` на каждое резюме. Правила промпта: стоп-фактор или явно невыполненный обязательный критерий → `reject`; непроверяемое по выдаче — не причина для `reject`; саммари по-русски. Пропущенный `key` или 429/5xx модели дают `TransientStepError`. Тесты: spec/infrastructure/llm/llm-resume-evaluator.spec.ts (фейковая модель), resume-evaluator-prompt.spec.ts. Реализация: infrastructure/llm/llm-resume-evaluator.ts, resume-evaluator-prompt.ts. Готово, когда тесты green

## 7. recruiting, infrastructure: БД, очередь, права, итоговое сообщение
> track: backend
> depends: 3, 4
> specs: resume-screening → «Устойчивость к сбоям»; resume-screening → «Одна активная задача на пользователя»; resume-screening → «Итоговое сообщение в чат»; resume-screening-agent-tools → «Доступ по праву»
> arch: Services/SlonikScreeningRepository, SlonikResumeEvaluationRepository; Services/BullmqScreeningQueue, ScreeningStepProcessor; Services/ScreeningRecoveryOnBoot; Services/AccessScopeRecruitingAccess; Services/SystemMessageScreeningNotifier
> files: backend/db/migrations/062_recruiting_screenings.sql, backend/src/modules/recruiting/infrastructure/{persistence,queue,auth,assistant}/**, backend/src/modules/recruiting/spec/infrastructure/**, backend/src/database/postgres/*migration.spec.ts
> frames: —

- [ ] 7.1 TDD: миграция `062_recruiting_screenings.sql` (номер — следующий после последнего на момент реализации). Таблицы:
  - `recruiting_screenings`: `id`, `number` (уникальный), `owner_id`, `session_id`, `plan jsonb`, `status`, `outcome_reason`, `outcome_code`, счётчики, `next_page`, `cancel_requested`, времена; частичный уникальный индекс `(owner_id) WHERE status IN ('queued','running')`;
  - `recruiting_resume_evaluations`: `UNIQUE (screening_id, resume_id)`, вердикт, балл, саммари, `unverifiable jsonb`, `written_at`.
  
  Плюс `SlonikScreeningRepository` и `SlonikResumeEvaluationRepository` по портам. Тесты: spec/infrastructure/persistence/slonik-recruiting.repositories.spec.ts (реальная БД, пропуск без `PROGRAMS_ETL_TEST_ADMIN_URL`). Готово, когда тесты green или явно отмечено, что DB-тесты не прогнаны
- [ ] 7.2 TDD: `BullmqScreeningQueue` — очередь `recruiting-screening`, `jobId = <id>:<page>`. `ScreeningStepProcessor` работает с concurrency 1: на `TransientStepError` делает повтор с backoff до 5 попыток, затем `fail(internal)` и итоговое сообщение. `ScreeningRecoveryOnBoot` при старте ставит шаг для задач `queued` и `running`. Тесты: spec/infrastructure/queue/screening-step.processor.spec.ts, screening-recovery.on-boot.spec.ts. Реализация: infrastructure/queue/*.ts. Готово, когда тесты green
- [ ] 7.3 TDD: `AccessScopeRecruitingAccess.canScreen` проверяет `recruiting.screen` через `AccessScopeResolver` на каждый вызов. `SystemMessageScreeningNotifier` вызывает `PostSystemMessagePort.request` с темой `resume-screening.completed|failed|cancelled`, `dedupKey = screening:<id>:<status>`, `subject { screeningId, title }` и текстом от `formatScreeningSummary`. Тесты: spec/infrastructure/auth/access-scope-recruiting-access.spec.ts, spec/infrastructure/assistant/system-message-screening-notifier.spec.ts. Готово, когда тесты green

## 8. Правки соседних модулей: auth, assistant (контракт), notifications, agent-files
> track: backend
> depends: —
> specs: access-control → «Каталог прав»; notifications → «Уведомление об итогах задачи отбора резюме»; resume-screening-agent-tools → «Портрет соискателя из текста или скриншота»
> arch: Правки существующих модулей
> files: backend/src/modules/auth/domain/access/{permission,permission-catalog}.ts, backend/src/modules/assistant/contracts/{system-message.command,chat-system-message-posted.event}.ts, backend/src/modules/notifications/domain/{notification-type,resume-screening-notification.rule}.ts, backend/src/modules/notifications/application/chat-system-message-posted.subscriber.ts, backend/src/modules/agent-files/contracts/read-attached-image.port.ts, backend/src/modules/agent-files/agent-files.module.ts, соответствующие *.spec.ts
> frames: —

- [ ] 8.1 TDD: `recruiting.screen` добавлен в каталог прав без области, с описанием «Подбор резюме hh.ru через агента»; у `admin` оно есть, у `employee` и `developer` по умолчанию нет; `GET /admin/permissions` его отдаёт. Тесты: существующие spec прав `auth`, расширенные новым правом. Реализация: auth/domain/access/permission.ts, permission-catalog.ts. Готово, когда тесты green
- [ ] 8.2 TDD: темы `SystemMessageCommand` дополнены `resume-screening.completed|failed|cancelled`; `subject` стал объединением по теме (`{ fileId, fileName }` для расшифровок, `{ screeningId, title }` для отбора); событие `chat.system-message-posted` переносит его без потерь; расшифровка встреч работает как раньше. Тесты: spec контракта и `post-system-message.use-case.spec.ts`. Реализация: assistant/contracts/*. Готово, когда тесты green
- [ ] 8.3 TDD: типы уведомлений `resume-screening.completed` и `resume-screening.failed`. Правило по теме системного сообщения: объект `chat`, в заголовке номер и название задачи, без саммари и ссылок; для `cancelled` уведомления нет; повтор события не создаёт дубль. Тесты: notifications/domain/resume-screening-notification.rule.spec.ts, chat-system-message-posted.subscriber.spec.ts. Реализация: notification-type.ts, resume-screening-notification.rule.ts, subscriber. Готово, когда тесты green
- [ ] 8.4 TDD: `agent-files` экспортирует контракт `ReadAttachedImagePort.read(ctx, fileId, question): Promise<string>` поверх `ViewImageUseCase`; сбой vision-модели бросает `ImageUnreadableError`. Тесты: agent-files spec контракта. Реализация: agent-files/contracts/read-attached-image.port.ts, адаптер, экспорт в agent-files.module.ts. Готово, когда тесты green

## 9. recruiting, interface: специалист, инструменты, модуль и подключение к оркестратору
> track: backend
> depends: 5, 6, 7, 8
> specs: resume-screening-agent-tools → «Доступ по праву»; resume-screening-agent-tools → «Фильтры поиска и предпросмотр»; resume-screening-agent-tools → «Портрет соискателя из текста или скриншота»; resume-screening-agent-tools → «Согласование плана перед запуском»; resume-screening-agent-tools → «Ход агента не ждёт задачу»; resume-screening-agent-tools → «Статус и отмена из чата»; assistant-agent-profiles → «Состав профиля «приложение»»; hh-gateway → «Служебный токен тестового этапа»
> arch: Services/RecruitingAgentCapability; Services/recruiting-tools; Services/recruitingConfig
> files: backend/src/modules/recruiting/interface/agent/**, backend/src/modules/recruiting/recruiting.{module,config,tokens}.ts, backend/src/modules/recruiting/infrastructure/agent-files-image-reader.ts, backend/src/shared/config/env.schema.ts, backend/src/modules/assistant/infrastructure/agent-profile-factory.ts, backend/src/modules/assistant/assistant.module.ts, backend/src/modules/recruiting/spec/interface/**
> frames: —

- [ ] 9.1 Конфигурация: `recruiting.config.ts` (`defineModuleConfig`: модели специалиста и оценщика, `batchSize=10`, `targetMax=200`, `maxViewedCap=2000`, `defaultViewedPerTarget=20`, повторы); необязательные `HH_USER_AGENT` и `GOOGLE_SERVICE_ACCOUNT_JSON` в `env.schema.ts`; `recruiting.module.ts` с DI портов и адаптеров. Модуль стартует без секретов. Тесты: spec/recruiting.config.spec.ts, recruiting.module.spec.ts (сборка модуля без секретов). Готово, когда тесты green
- [ ] 9.2 TDD: инструменты `inspect_sheet`, `preview_search`, `read_portrait_image`, `start_screening`, `screening_status`, `cancel_screening`, `explain_resume`. Zod-схемы входа, вызов use case с `userId` и `threadId` из `AgentRunContext`, ошибки домена переводятся в понятные агенту тексты: «доступно по роли», «не настроен», «поделитесь с …», «токен hh недействителен», «уже идёт №N». Тесты: spec/interface/agent/recruiting-tools.spec.ts. Реализация: interface/agent/recruiting-tools.ts, recruiting-tool-schemas.ts, present-recruiting.ts. Готово, когда тесты green
- [ ] 9.3 TDD: промпт специалиста:
  - собрать фильтры, портрет, N и таблицу; недостающее спросить;
  - скриншот прочитать через `read_portrait_image`;
  - разобрать портрет на группы критериев;
  - выполнить предпросмотр и показать план целиком;
  - вызывать `start_screening` только после явного согласия, после правки показывать план заново;
  - после запуска сразу завершить ход.
  
  `RecruitingAgentCapability` (`name='recruiting'`, история чата). Тесты: spec/interface/agent/recruiting-agent-prompt.spec.ts, recruiting-agent.capability.spec.ts. Готово, когда тесты green
- [ ] 9.4 TDD: специалист `recruiting` подключён в профиль «приложение» `agent-profile-factory`, а `RecruitingModule` — в `assistant.module`. Промпт оркестратора направляет подбор резюме (и скриншот портрета в такой просьбе) специалисту по подбору. Тесты: assistant/infrastructure/agent-profile-factory.spec.ts (состав профиля), тест промпта оркестратора. Готово, когда тесты green

## 10. Интеграционная проверка и документация
> track: integration
> depends: 9
> specs: resume-screening → «Итоговое сообщение в чат»; resume-screening-agent-tools → «Согласование плана перед запуском»; resume-screening → «Запись подходящих в таблицу»
> arch: Services/RecruitingAgentCapability; Services/RunScreeningStepUseCase
> files: backend/src/modules/recruiting/recruiting.e2e.spec.ts, backend/src/modules/recruiting/README.md, backend/CLAUDE.md, backend/.env.example
> frames: —

- [ ] 10.1 TDD: сквозной сценарий с фейками hh, Sheets и LLM:
  1. пользователь с правом запускает задачу через инструменты;
  2. процессор проходит 2 страницы;
  3. в таблицу дописаны подходящие без дублей;
  4. задача `completed/target_reached`;
  5. в чат пришло одно итоговое сообщение, создано уведомление `resume-screening.completed`.
  
  Второй прогон того же поиска ничего не дублирует. Тесты: backend/src/modules/recruiting/recruiting.e2e.spec.ts. Готово, когда тесты green
- [ ] 10.2 Документация, без тестов: `recruiting/README.md` (поток, статусы, как вписать тестовый токен hh в `hh-test-token.ts`, как открыть таблицу сервисному аккаунту, откат); раздел в `backend/CLAUDE.md`; `HH_USER_AGENT` и `GOOGLE_SERVICE_ACCOUNT_JSON` в `.env.example`. Готово, когда файлы обновлены, а `npm run typecheck` и `npm run lint` проходят

## 11. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10

- [ ] 11.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 11.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

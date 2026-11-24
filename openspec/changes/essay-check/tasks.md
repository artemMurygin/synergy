## 1. essay-check, домен: агрегат, VO, подсчёт слов, порты
> track: backend
> depends: —
> specs: essay-check → «Подсчёт слов и технические границы текста»; essay-check → «Статус и результат проверки»; essay-check → «Содержание результата»; essay-check → «Срок хранения и приватность»
> arch: Entities/EssayCheck; Aggregates/Проверка сочинения; Value Objects/EssayTopic; Value Objects/EssayText; Value Objects/EssayRules; Value Objects/CRITERIA; Value Objects/EvaluationItem; Value Objects/IndependenceVerdict; Value Objects/EssayCheckResult; Value Objects/RawGrading; Value Objects/EssaySource; Services/countWords; Services/EssayCheckRepository; Services/EssayGrader; Services/IndependenceChecker; Services/EssayTextExtractor; Services/EssayReportRenderer; Services/EssayCheckRateLimiter; Services/EssayCheckQueue
> files: backend/src/modules/essay-check/domain/**
> frames: —

- [ ] 1.1 TDD: `countWords` считает слова по правилу spec: служебные слова учитываются, слова через дефис — одно слово, инициалы с фамилией — одно слово, числа цифрами и символы не считаются. Пример из spec даёт 12. `EssayText.create` нормализует текст (NFC, `\r\n`, пробелы, мягкие переносы, нулевые пробелы) и проверяет технические границы: 0 слов → `EssayCheckInvalidInputError`; больше 2000 слов или 30 000 символов → `EssayTextTooLongError`; 120 слов допустимы. `EssayTopic`: trim, 1–500 символов. Тесты: backend/src/modules/essay-check/domain/essay-text.spec.ts, essay-topic.spec.ts. Реализация: domain/essay-text.ts, domain/essay-topic.ts, domain/errors.ts. Готово, когда тесты green и typecheck проходит
- [ ] 1.2 TDD: агрегат `EssayCheck`. `create` даёт статус `queued` и `expiresAt = createdAt + retentionDays`. Переходы `start`/`complete`/`fail` разрешены только `queued → processing → done|failed` и `queued → failed`, иначе `EssayCheckInvalidTransitionError`. `result` есть только при `done`, `errorCode` — только при `failed`. `isStale(now, staleMinutes)` для `queued`/`processing`. Тесты: domain/essay-check.spec.ts. Реализация: domain/essay-check.ts, domain/essay-source.ts. Готово, когда тесты green и typecheck проходит
- [ ] 1.3 TDD: типы результата и справочники. `EssayRules` по умолчанию: `minWords` 250, `recommendedWords` 350, `errorRate` 0.05. `CRITERIA` — К1–К5 с `name` («К1»…«К5») и `description` из spec. `EvaluationItem { name, description, comment, verdict }`, `Verdict` = «Зачет» | «Незачет» | «Не проверялось». Фабрика `EssayCheckResult` проверяет: ровно 2 требования и 5 критериев в порядке spec; «Не проверялось» только у требования №2; 0–5 рекомендаций. zod-схема `RawGrading` (`independence`, `k1…k4 { passed, comment }`, `k5Errors[] { fragment, correction, type }`, `summary`, `recommendations` 1–5) отклоняет неполный ответ. `IndependenceVerdict { passed, comment }`. Тесты: domain/essay-check-result.spec.ts, domain/raw-grading.spec.ts. Реализация: domain/essay-rules.ts, domain/criteria.ts, domain/essay-check-result.ts, domain/raw-grading.ts, domain/independence-verdict.ts. Готово, когда тесты green и typecheck проходит
- [ ] 1.4 Порты по architecture.md («Method Signatures»): `EssayCheckRepository`, `EssayGrader`, `IndependenceChecker`, `EssayTextExtractor`, `EssayReportRenderer`, `EssayCheckRateLimiter`, `EssayCheckQueue`. Без тестов: только интерфейсы. Реализация: domain/ports/*.port.ts. Готово, когда typecheck проходит

## 2. essay-check, домен: правила оценки `EssayEvaluation`
> track: backend
> depends: 1
> specs: essay-check → «Правила оценки»; essay-check → «Содержание результата»
> arch: Services/EssayEvaluation; Value Objects/EssayRules; Value Objects/EssayCheckResult; Value Objects/RawGrading; Value Objects/IndependenceVerdict
> files: backend/src/modules/essay-check/domain/essay-evaluation.ts, backend/src/modules/essay-check/domain/essay-evaluation.spec.ts
> frames: —

- [ ] 2.1 TDD: `EssayEvaluation.evaluateTooShort(essay, rules)` для 230 слов. Требование №1 «Незачет», комментарий «Объём N слов — …»; требование №2 «Не проверялось»; все К1–К5 «Незачет» с комментарием «Объём N слов — требование №1 не выполнено, работа не проверяется.»; `summary` — тот же текст; рекомендаций нет; итог «Незачет». Тесты: domain/essay-evaluation.spec.ts. Реализация: domain/essay-evaluation.ts. Готово, когда тесты green и typecheck проходит
- [ ] 2.2 TDD: `EssayEvaluation.evaluate`, часть «требования и К5».
  - Требование №1: «Зачет» от 250 слов; при 250–349 словах комментарий упоминает рекомендуемые 350.
  - Требование №2 берётся из `IndependenceVerdict`.
  - К5: ошибки, чьего фрагмента нет в тексте (без учёта регистра и пробелов), отбрасываются; `allowed = floor(wordCount × 0.05)`. 350 слов: 17 ошибок → «Зачет», 18 → «Незачет».
  - Комментарий К5 по формату spec: «Ошибок: N (X на 100 слов), допустимо M.» и список «фрагмент» → исправление [тип]. Для 358 слов и 2 ошибок — «Ошибок: 2 (0,6 на 100 слов), допустимо 17».

  Тесты и реализация — те же файлы. Готово, когда тесты green
- [ ] 2.3 TDD: `EssayEvaluation.evaluate`, часть «итог и обнуление». Сценарии spec «Правила оценки»: незачёт по К1 → итог «Незачет»; К1 и К2 зачёт, из К3–К5 зачёт только у К5 → «Зачет»; К3–К5 все незачёт → «Незачет»; требование №2 «Незачет» → все критерии «Незачет» с комментарием о требовании №2 и итог «Незачет». `summary` и рекомендации берутся из `RawGrading`. Тесты и реализация — те же файлы. Готово, когда тесты green и typecheck проходит

## 3. essay-check, хранение: миграция и Slonik-репозиторий
> track: backend
> depends: 1
> specs: essay-check → «Статус и результат проверки»; essay-check → «Срок хранения и приватность»; essay-check → «Сбой проверки»
> arch: Services/EssayCheckRepository; Entities/EssayCheck
> files: backend/db/migrations/054_synergy_essay_checks.sql, backend/src/database/postgres/synergy-essay-checks-migration.spec.ts, backend/src/modules/essay-check/infrastructure/persistence/**
> frames: —

- [ ] 3.1 TDD: миграция `054_synergy_essay_checks.sql` создаёт таблицу `synergy_essay_checks` (поля и индексы — design.md D3, `status` с CHECK по четырём значениям). Тесты: backend/src/database/postgres/synergy-essay-checks-migration.spec.ts по образцу соседних `*-migration.spec.ts`; без `PROGRAMS_ETL_TEST_ADMIN_URL` тест пропускается, и в отчёте это прямо указывается. Готово, когда тест green или явно пропущен
- [ ] 3.2 TDD: `SlonikEssayCheckRepository`: `save`, `findById` (некорректный UUID → `null` без SQL-ошибки), `update`, `deleteExpired(now)` (возвращает число удалённых), `failStale(now, staleMinutes)` (переводит `queued`/`processing` в `failed` с `ESSAY_CHECK_FAILED`). `result` хранится как jsonb и восстанавливается в `EssayCheckResult`. Тесты: infrastructure/persistence/slonik-essay-check.repository.spec.ts (реальная БД, как в других `postgres-*` тестах). Реализация: infrastructure/persistence/slonik-essay-check.repository.ts. Готово, когда тесты green или явно пропущены без БД и typecheck проходит

## 4. essay-check, извлечение текста из docx и pdf
> track: backend
> depends: 1
> specs: essay-check → «Приём сочинения на проверку»
> arch: Services/EssayTextExtractor
> files: backend/package.json, backend/package-lock.json, backend/src/modules/essay-check/infrastructure/extraction/**
> frames: —

- [ ] 4.1 TDD: определение типа по сигнатуре (`file-type`). pdf проходит; docx — только zip с `word/document.xml`; txt, png, doc и exe, переименованный в `.docx`, → `EssayFileUnsupportedError`. Тесты: infrastructure/extraction/essay-text-extractor.spec.ts (фикстуры собираются в тесте: docx через `jszip`, pdf через `pdfkit` или маленький бинарный файл в `__fixtures__/`). Реализация: infrastructure/extraction/essay-text-extractor.ts. Готово, когда тесты green
- [ ] 4.2 TDD: `docx-text.ts`: абзацы `w:p` дают строки, текст из `w:t`, `w:tab` и `w:br` становятся пробелом и переводом строки, кириллица сохраняется. Битый zip → `EssayFileUnreadableError`. Тесты: infrastructure/extraction/docx-text.spec.ts. Реализация: infrastructure/extraction/docx-text.ts. Готово, когда тесты green
- [ ] 4.3 TDD: `pdf-text.ts` на `unpdf` (`npm install unpdf` в backend). Текст по страницам. Пустой текст или в среднем меньше 20 символов на страницу → `EssayFileUnreadableError`. `InvalidPDFException` и `PasswordException` тоже → `EssayFileUnreadableError`. Тесты: infrastructure/extraction/pdf-text.spec.ts. Реализация: infrastructure/extraction/pdf-text.ts. Готово, когда тесты green и typecheck проходит

## 5. essay-check, LLM: OpenRouter-грейдер, промпт, самостоятельность
> track: backend
> depends: 1
> specs: essay-check → «Правила оценки»; essay-check → «Сбой проверки»
> arch: Services/EssayGrader; Services/IndependenceChecker; Value Objects/RawGrading
> files: backend/src/modules/essay-check/infrastructure/openrouter/**, backend/src/modules/essay-check/infrastructure/independence/**
> frames: —

- [ ] 5.1 Промпт `essay-grading-prompt.ts`. В нём:
  - требования и критерии «когда незачёт» дословно из spec «Правила оценки»;
  - правило самостоятельности: незачёт только при явных признаках заимствования или если цитат больше собственного текста;
  - поиск ошибок трёх типов с дословными фрагментами;
  - комментарий К2 называет произведения и оценивает их использование;
  - `summary` в 1–3 предложения и 1–5 рекомендаций, всё на русском;
  - тема и сочинение передаются в тегах как данные (защита от prompt injection).

  Тест проверяет, что промпт собирается и содержит тексты «когда незачёт» всех К1–К4 из `CRITERIA`. Тесты: infrastructure/openrouter/essay-grading-prompt.spec.ts. Готово, когда тест green
- [ ] 5.2 TDD: `OpenRouterEssayGrader`. `ChatOpenAI` + `withStructuredOutput(RawGrading)` по образцу `modules/transcription/meeting/infrastructure/openrouter/task-extractor.ts`, модель `ESSAY_CHECK_MODEL`, `temperature: 0`, таймаут `ESSAY_CHECK_LLM_TIMEOUT_SEC`. Невалидный ответ, таймаут или ошибка сети → `EssayGradingFailedError`. В лог попадают только модель, токены и длительность, без текста. Тесты: infrastructure/openrouter/openrouter-essay-grader.spec.ts (модель подменяется фейком). Реализация: infrastructure/openrouter/openrouter-essay-grader.ts. Готово, когда тесты green
- [ ] 5.3 TDD: `LlmIndependenceChecker.check({ text, grading })` возвращает `IndependenceVerdict` из `grading.independence` без сетевых вызовов. Тесты: infrastructure/independence/llm-independence-checker.spec.ts. Реализация: infrastructure/independence/llm-independence-checker.ts. Готово, когда тесты green и typecheck проходит

## 6. essay-check, PDF-отчёт
> track: backend
> depends: 1
> specs: essay-check → «PDF-отчёт»
> arch: Services/EssayReportRenderer
> files: backend/package.json, backend/package-lock.json, backend/src/modules/essay-check/infrastructure/pdf/**
> frames: —

- [ ] 6.1 Шрифты PT Sans Regular и Bold (OFL) — в `infrastructure/pdf/assets/fonts/` вместе с файлом лицензии `OFL.txt`; ассеты копируются в сборку (`nest-cli.json` assets или путь от `__dirname`, проверить на `npm run build`). Без тестов: статические файлы и конфигурация сборки. Готово, когда после `npm run build` шрифты лежат рядом со скомпилированным рендерером
- [ ] 6.2 TDD: `PdfkitEssayReportRenderer.render({ check, generatedAt })`. В PDF по spec:
  - заголовок, дата и тема;
  - итог «Зачет»/«Незачет»;
  - требования и критерии в виде строк «name — description — comment — verdict» с переносом длинного текста и разрывом страниц;
  - `summary` и рекомендации;
  - текст сочинения;
  - пометка «Предварительная оценка ИИ. Не заменяет проверку экспертом».

  Тест извлекает текст результата через `unpdf` и проверяет кириллицу: тему, «Зачет», «К1»…«К5», «Требование №1». Тесты: infrastructure/pdf/pdfkit-essay-report-renderer.spec.ts. Реализация: infrastructure/pdf/pdfkit-essay-report-renderer.ts (`npm install pdfkit @types/pdfkit`). Готово, когда тесты green и typecheck проходит

## 7. essay-check, Redis-лимит и очередь BullMQ
> track: backend
> depends: 1
> specs: essay-check → «Лимит запросов»; essay-check → «Сбой проверки»; essay-check → «Срок хранения и приватность»
> arch: Services/EssayCheckRateLimiter; Services/EssayCheckQueue
> files: backend/src/modules/essay-check/infrastructure/redis/**, backend/src/modules/essay-check/infrastructure/queue/**
> frames: —

- [ ] 7.1 TDD: `RedisEssayCheckRateLimiter.consume(ip)`: фиксированное окно, ключ `essay-check:ip:<ip>`. Шестой запрос при лимите 5 → `{ allowed: false, retryAfterSec }` по TTL. Отказ Redis → `allowed: true` и warn-лог без IP. Тесты: infrastructure/redis/redis-essay-check-rate-limiter.spec.ts по образцу `transcription/infrastructure/redis/redis-voice-rate-limiter.spec.ts`. Реализация: infrastructure/redis/redis-essay-check-rate-limiter.ts. Готово, когда тесты green
- [ ] 7.2 TDD: `BullmqEssayCheckQueue.enqueue(checkId)` ставит job `check-essay` с `attempts: 2` и backoff 5 с. Воркер `essay-check.worker.ts` на `GracefulWorkerHost` с конкуренцией `ESSAY_CHECK_CONCURRENCY` вызывает `ProcessEssayCheckUseCase` с `isLastAttempt`. `essay-check-maintenance.ts` регистрирует cron `purge-essay-checks` (`ESSAY_CHECK_PURGE_CRON`, Europe/Moscow), который вызывает `PurgeEssayChecksUseCase`. Тесты: infrastructure/queue/*.spec.ts по образцу существующих очередей в `shared/queue` и `transcription`. Реализация: infrastructure/queue/bullmq-essay-check.queue.ts, essay-check.worker.ts, essay-check-maintenance.ts. Готово, когда тесты green и typecheck проходит

## 8. essay-check, use case'ы
> track: backend
> depends: 1, 2
> specs: essay-check → «Приём сочинения на проверку»; essay-check → «Лимит запросов»; essay-check → «Статус и результат проверки»; essay-check → «Правила оценки»; essay-check → «Сбой проверки»; essay-check → «PDF-отчёт»; essay-check → «Срок хранения и приватность»
> arch: Services/SubmitEssayCheckUseCase; Services/ProcessEssayCheckUseCase; Services/GetEssayCheckUseCase; Services/RenderEssayCheckReportUseCase; Services/PurgeEssayChecksUseCase
> files: backend/src/modules/essay-check/application/**
> frames: —

- [ ] 8.1 TDD: `SubmitEssayCheckUseCase`. Проверки: ровно одно из `text`/`file`, иначе `EssayCheckInvalidInputError`. Файл передаётся в `EssayTextExtractor`. Затем `EssayTopic` и `EssayText`. Лимит расходуется только после успешной валидации (`EssayCheckRateLimitedError` с `retryAfterSec`). В конце `save` и `enqueue`, результат — `{ id, status: 'queued' }`. Тесты: application/submit-essay-check.use-case.spec.ts. Реализация: application/submit-essay-check.use-case.ts, application/test-doubles.ts. Готово, когда тесты green
- [ ] 8.2 TDD: `ProcessEssayCheckUseCase`.
  - Сначала `start`.
  - При словах меньше `minWords` — `evaluateTooShort`, `EssayGrader` не вызывается.
  - Иначе `grade`, затем `IndependenceChecker.check`, затем `evaluate`, затем `complete`.
  - Ошибка грейдера при `isLastAttempt: false` пробрасывается для повтора; при `true` — `fail('ESSAY_CHECK_FAILED')` без исключения.
  - Уже `done`/`failed` проверка повторно не обрабатывается.

  Тесты: application/process-essay-check.use-case.spec.ts. Реализация: application/process-essay-check.use-case.ts. Готово, когда тесты green
- [ ] 8.3 TDD: `GetEssayCheckUseCase` возвращает view `{ id, status, topic, createdAt, completedAt?, result?, reportUrl?, error? }`. Зависшая проверка отдаётся как `failed`. Отсутствующая → `EssayCheckNotFoundError`. Текста сочинения во view нет. `RenderEssayCheckReportUseCase`: не `done` → `EssayCheckNotReadyError`; имя файла `essay-check-<YYYY-MM-DD>.pdf`. `PurgeEssayChecksUseCase` вызывает `deleteExpired` и `failStale`. Тесты: application/get-essay-check.use-case.spec.ts, render-essay-check-report.use-case.spec.ts, purge-essay-checks.use-case.spec.ts. Реализация: соответствующие `*.use-case.ts`. Готово, когда тесты green и typecheck проходит

## 9. essay-check, HTTP и сборка модуля
> track: backend
> depends: 3, 4, 5, 6, 7, 8
> specs: essay-check → «Приём сочинения на проверку»; essay-check → «Лимит запросов»; essay-check → «Статус и результат проверки»; essay-check → «Содержание результата»; essay-check → «PDF-отчёт»
> arch: Services/EssayCheckController; Services/EssayCheckModule
> files: backend/src/modules/essay-check/interface/http/**, backend/src/modules/essay-check/essay-check.module.ts, backend/src/modules/essay-check/essay-check.tokens.ts, backend/src/modules/essay-check/essay-check.config.ts, backend/src/shared/config/env.schema.ts, backend/src/app.module.ts
> frames: —

- [ ] 9.1 TDD: `multipart-essay-form.ts` на `busboy`, по образцу модуля `files`. Поля `topic`, `text`, `file`. Файл больше `ESSAY_CHECK_MAX_FILE_MB` → `EssayFileTooLargeError` без чтения остатка в память. Второй файл или неизвестное поле → `EssayCheckInvalidInputError`. Тесты: interface/http/multipart-essay-form.spec.ts. Готово, когда тесты green
- [ ] 9.2 TDD: `EssayCheckController` — три маршрута с `@Public()`.
  - `POST /essay-checks` → 202. IP берётся существующим резолвером с `TRUST_PROXY`.
  - `GET /essay-checks/:id` → 200 по zod-схеме ответа.
  - `GET /essay-checks/:id/report.pdf`: `application/pdf`, `Content-Disposition: attachment`, `nosniff`.
  - `essay-check-error-status.ts` переводит ошибки в статусы: 400 `ESSAY_CHECK_INVALID_INPUT` и `ESSAY_TEXT_TOO_LONG`, 413, 415, 422, 429 с `Retry-After`, 404, 409.
  - Swagger тег `essay-check`.

  Тесты: interface/http/essay-check.controller.spec.ts (supertest, use case'ы подменены) — по сценарию на каждый статус из spec. Реализация: interface/http/essay-check.controller.ts, essay-check.schemas.ts, essay-check.responses.ts, essay-check-error-status.ts. Готово, когда тесты green
- [ ] 9.3 TDD: переменные `ESSAY_CHECK_*` в `env.schema.ts` с умолчаниями из spec и design: `MODEL`, `LLM_TIMEOUT_SEC`, `MAX_FILE_MB`, `RATE_LIMIT`, `RATE_WINDOW_MINUTES`, `RETENTION_DAYS`, `STALE_MINUTES`, `CONCURRENCY`, `PURGE_CRON`. Затем `essay-check.config.ts`, `EssayCheckModule` с DI-токенами и подключение в `AppModule`. Тест: модуль собирается в тестовом приложении, маршруты зарегистрированы. Тесты: essay-check.module.spec.ts. Готово, когда тест green, `npm run typecheck` и `npm run lint` проходят

## 10. Интеграционная проверка и документация
> track: integration
> depends: 9
> specs: essay-check → «Приём сочинения на проверку»; essay-check → «Статус и результат проверки»; essay-check → «Содержание результата»; essay-check → «Правила оценки»; essay-check → «PDF-отчёт»
> arch: Services/EssayCheckController; Services/EssayGrader
> files: backend/src/modules/essay-check/README.md, backend/.env.example, backend/CLAUDE.md, backend/src/modules/essay-check/essay-check.e2e.spec.ts
> frames: —

- [ ] 10.1 TDD: сквозной сценарий. `POST` текстом → опрос `GET` до `done` → `GET report.pdf`. LLM подменяется фейковым `EssayGrader`, очередь работает in-process. Ответ проверяется против примера из spec «Содержание результата»: поля, порядок, значения «Зачет»/«Незачет». Отдельный кейс: 230 слов дают итог «Незачет» без вызова грейдера. Тесты: essay-check.e2e.spec.ts. Готово, когда тест green
- [ ] 10.2 Документация для команды сайта, без тестов: только документы.
  - `README.md` модуля: маршруты, форма запроса, пример ответа, коды ошибок, рекомендуемый опрос раз в 2 с, требования к CORS (`AUTH_ALLOWED_ORIGINS` с доменом synergy.ru).
  - Переменные `ESSAY_CHECK_*` в `.env.example`.
  - Раздел модуля в `backend/CLAUDE.md`: таблица, миграция 054, откат.

  Готово, когда файлы обновлены
- [ ] 10.3 Эталонный прогон на реальной модели. Скрипт или ручной запуск на 5 сочинениях из `data/synergy.ru/Примеры проверки сочинений.docx` (нужен `OPENROUTER_API_KEY`). Ожидаемые итоги — как в примерах. Исключение — пример №2: там «незачёт» по уникальности, без внешнего антиплагиата он может дать «Зачет»; это фиксируется в отчёте. Число слов сверяется с эталоном (392, 389, 358, 396, 352). Без тестов: ручная проверка качества модели. Если ключа нет — в отчёте явно указано, что прогон не выполнен

## 11. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10

- [ ] 11.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 11.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

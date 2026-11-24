# Architecture: essay-check

## Scope

Backend:
- новый модуль `backend/src/modules/essay-check/`: публичный HTTP API, очередь проверки, LLM-оценка, порт самостоятельности, PDF;
- миграция `054_synergy_essay_checks.sql`;
- переменные `ESSAY_CHECK_*`;
- подключение в `AppModule`.

Фронтенда в репозитории нет: страница synergy.ru вне монорепозитория, change отдаёт ей контракт API.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `EssayCheck` (`domain/essay-check.ts`) | new | да | `id`, `status`, `topic: EssayTopic`, `essay: EssayText`, `source`, `result: EssayCheckResult \| null`, `errorCode`, `createdAt`, `startedAt`, `completedAt`, `expiresAt` | одна проверка сочинения и её жизненный цикл `queued → processing → done \| failed` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Проверка сочинения | `EssayCheck` | `EssayTopic`, `EssayText`, `EssayCheckResult` | статусы переходят только `queued → processing → done/failed` или `queued → failed`; `result` есть только при `done`, `errorCode` — только при `failed`; `expiresAt = createdAt + retention`; зависшая проверка (`isStale(now)`) отдаётся как `failed` |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `EssayTopic` (`domain/essay-topic.ts`) | `value` | trim, 1–500 символов, иначе `EssayCheckInvalidInputError` |
| `EssayText` (`domain/essay-text.ts`) | `value`, `wordCount` | нормализация, подсчёт слов через `countWords`; технические границы: минимум 1 слово, максимум 2000 слов и 30 000 символов (`EssayCheckInvalidInputError` / `EssayTextTooLongError`) |
| `EssayRules` (`domain/essay-rules.ts`) | `minWords: 250`, `recommendedWords: 350`, `errorRate: 0.05` | пороги оценки в одном месте (spec, «Правила оценки») |
| `CRITERIA` (`domain/criteria.ts`) | ключ `k1..k5`, `name` («К1»…«К5»), `description` («Соответствие теме» …) | справочник критериев в фиксированном порядке — единственный источник названий для API, PDF и промпта |
| `EvaluationItem` (`domain/essay-check-result.ts`) | `name`, `description`, `comment`, `verdict: Verdict` | один пункт результата — требование или критерий; `Verdict` = «Зачет» \| «Незачет» \| «Не проверялось»; последнее допустимо только у требования №2 |
| `IndependenceVerdict` (`domain/independence-verdict.ts`) | `passed`, `comment` | ответ порта самостоятельности; одинаков для LLM и будущего внешнего сервиса |
| `EssayCheckResult` (`domain/essay-check-result.ts`) | `verdict: «Зачет» \| «Незачет»`, `wordCount`, `summary`, `requirements: EvaluationItem[2]`, `criteria: EvaluationItem[5]`, `recommendations[0..5]` | порядок и состав пунктов фиксированы, `verdict` согласован с правилом итога — проверяется в фабрике; JSON-форма равна `result` в API (spec, «Содержание результата») |
| `RawGrading` (`domain/raw-grading.ts`) | `independence: { passed, comment }`, `k1…k4: { passed, comment }`, `k5Errors[]: { fragment, correction, type }`, `summary`, `recommendations` | ответ модели до доменных правил; по той же zod-схеме валидируется ответ LLM |
| `EssaySource` (`domain/essay-source.ts`) | `text \| docx \| pdf` | откуда получен текст |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `countWords` (`domain/essay-text.ts`) | domain | подсчёт слов по правилу spec |
| `EssayEvaluation` (`domain/essay-evaluation.ts`) | domain | сборка `EssayCheckResult`. Без оценки — вердикт «Объём не выполнен» (`evaluateTooShort`). С оценкой (`evaluate`) — из `RawGrading` и `IndependenceVerdict`: фильтр ошибок К5, порог, вердикт и комментарий К5, обнуление критериев при невыполненном требовании, итоговый вердикт |
| `SubmitEssayCheckUseCase` (`application/submit-essay-check.use-case.ts`) | application | валидация темы и текста (или извлечение из файла), лимит по IP, сохранение `EssayCheck`, постановка job |
| `ProcessEssayCheckUseCase` (`application/process-essay-check.use-case.ts`) | application | `processing`. Если слов меньше `minWords` — `evaluateTooShort`. Иначе вызов `EssayGrader`, затем `IndependenceChecker`, затем `evaluate`. В конце — `done`; на последней неудачной попытке — `failed` |
| `GetEssayCheckUseCase` (`application/get-essay-check.use-case.ts`) | application | чтение проверки по id с учётом `isStale`; отсутствующая — `EssayCheckNotFoundError` |
| `RenderEssayCheckReportUseCase` (`application/render-essay-check-report.use-case.ts`) | application | PDF для проверки в статусе `done`, иначе `EssayCheckNotReadyError` |
| `PurgeEssayChecksUseCase` (`application/purge-essay-checks.use-case.ts`) | application | удаление просроченных и перевод зависших в `failed` |
| `EssayCheckRepository` (порт `domain/ports/essay-check-repository.port.ts`; адаптер `infrastructure/persistence/slonik-essay-check.repository.ts`) | domain port / infrastructure | `synergy_essay_checks`: сохранить, найти, обновить, очистка |
| `EssayGrader` (порт `domain/ports/essay-grader.port.ts`; адаптер `infrastructure/openrouter/openrouter-essay-grader.ts` с `essay-grading-prompt.ts`) | domain port / infrastructure | структурированный вызов LLM через OpenRouter, таймаут, валидация ответа по схеме `RawGrading` |
| `IndependenceChecker` (порт `domain/ports/independence-checker.port.ts`; адаптер `infrastructure/independence/llm-independence-checker.ts`) | domain port / infrastructure | вердикт по самостоятельности; LLM-адаптер берёт его из `RawGrading.independence` без отдельного вызова |
| `EssayTextExtractor` (порт `domain/ports/essay-text-extractor.port.ts`; адаптер `infrastructure/extraction/essay-text-extractor.ts` с `docx-text.ts`, `pdf-text.ts`) | domain port / infrastructure | определение типа по сигнатуре и извлечение текста из docx и pdf; ошибки `EssayFileUnsupportedError`, `EssayFileUnreadableError` |
| `EssayReportRenderer` (порт `domain/ports/essay-report-renderer.port.ts`; адаптер `infrastructure/pdf/pdfkit-essay-report-renderer.ts`, шрифты `infrastructure/pdf/assets/fonts/`) | domain port / infrastructure | PDF-отчёт с кириллицей по `EssayCheck` |
| `EssayCheckRateLimiter` (порт `domain/ports/essay-check-rate-limiter.port.ts`; адаптер `infrastructure/redis/redis-essay-check-rate-limiter.ts`) | domain port / infrastructure | фиксированное окно по IP, fail-open при сбое Redis |
| `EssayCheckQueue` (порт `domain/ports/essay-check-queue.port.ts`; адаптер `infrastructure/queue/bullmq-essay-check.queue.ts`, воркер `infrastructure/queue/essay-check.worker.ts`, очистка `infrastructure/queue/essay-check-maintenance.ts`) | domain port / infrastructure | постановка job `check-essay` (`attempts: 2`, backoff), воркер с `ESSAY_CHECK_CONCURRENCY`, cron очистки |
| `EssayCheckController` (`interface/http/essay-check.controller.ts`) с `essay-check.schemas.ts`, `essay-check.responses.ts`, `multipart-essay-form.ts`, `essay-check-error-status.ts` | interface | три публичных маршрута (`@Public()`), разбор multipart (`busboy`, лимит размера), zod-схемы ответов, маппинг доменных ошибок в HTTP-статусы, Swagger тег `essay-check` |
| `EssayCheckModule` (`essay-check.module.ts`), `essay-check.tokens.ts`, `essay-check.config.ts` | interface/DI | сборка модуля, настройки из `env.schema.ts` |
| Clock (`shared`), резолвер IP клиента с `TRUST_PROXY` | existing | время и IP клиента |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `EssayCheck.create` | `{ id, topic: EssayTopic, essay: EssayText, source, now, retentionDays }` | `EssayCheck` | новая проверка в `queued` |
| `EssayCheck.start` / `complete` / `fail` | `now` / `(result, now)` / `(errorCode, now)` | `void` | переходы статусов, иначе `EssayCheckInvalidTransitionError` |
| `EssayCheck.isStale` | `now, staleMinutes` | `boolean` | `queued`/`processing` дольше порога |
| `EssayText.create` | `raw: string` | `EssayText` | нормализация, подсчёт слов, технические границы |
| `countWords` | `text: string` | `number` | правило подсчёта слов |
| `EssayEvaluation.evaluateTooShort` | `essay: EssayText, rules: EssayRules` | `EssayCheckResult` | требование №1 не выполнено: всё «Незачет», требование №2 «Не проверялось» |
| `EssayEvaluation.evaluate` | `{ essay: EssayText, grading: RawGrading, independence: IndependenceVerdict, rules: EssayRules }` | `EssayCheckResult` | доменные правила оценки и итог |
| `SubmitEssayCheckUseCase.execute` | `{ topic: string, text?: string, file?: { buffer, fileName }, clientIp }` | `{ id, status: 'queued' }` | 400/413/415/422/429 через доменные ошибки |
| `ProcessEssayCheckUseCase.execute` | `{ checkId, isLastAttempt }` | `void` | обработка job; бросает ошибку для повтора BullMQ |
| `GetEssayCheckUseCase.execute` | `{ id: string }` | `EssayCheckView` | статус, результат, `reportUrl` |
| `RenderEssayCheckReportUseCase.execute` | `{ id: string }` | `{ fileName, buffer }` | PDF |
| `PurgeEssayChecksUseCase.execute` | `{ now }` | `{ deleted, markedFailed }` | очистка |
| `EssayCheckRepository.save` / `findById` / `update` / `deleteExpired` / `failStale` | `EssayCheck` / `id` / `EssayCheck` / `now` / `(now, staleMinutes)` | `void` / `EssayCheck \| null` / `void` / `number` / `number` | персистентность |
| `EssayGrader.grade` | `{ topic: string, text: string }` | `Promise<RawGrading>` | вызов LLM; `EssayGradingFailedError` при сбое или невалидном ответе |
| `IndependenceChecker.check` | `{ text: string, grading: RawGrading }` | `Promise<IndependenceVerdict>` | вердикт по самостоятельности |
| `EssayTextExtractor.extract` | `{ buffer: Buffer, fileName: string }` | `Promise<{ text, source: 'docx' \| 'pdf' }>` | извлечение текста |
| `EssayReportRenderer.render` | `{ check: EssayCheck, generatedAt }` | `Promise<Buffer>` | PDF |
| `EssayCheckRateLimiter.consume` | `clientIp: string` | `Promise<{ allowed: true } \| { allowed: false, retryAfterSec }>` | лимит по IP |
| `EssayCheckQueue.enqueue` | `checkId: string` | `Promise<void>` | постановка job |

---

## Frontend — UI Model

Фронтенда в этом change нет: страница synergy.ru не входит в монорепозиторий. Контракт API для команды сайта описывается в `backend/src/modules/essay-check/README.md` и Swagger.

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
Не применимо: фронтенда нет.

---

## Diagrams

Исходники диаграмм — [diagrams.md](diagrams.md) (mermaid). На Miro переносятся после согласования.

### 1. Domain Entity Interaction
- `EssayCheck` (агрегат) владеет `EssayTopic`, `EssayText` и `EssayCheckResult`.
- `EssayCheckResult` содержит `requirements` (2 × `EvaluationItem`) и `criteria` (5 × `EvaluationItem`); названия критериев берутся из `CRITERIA`.
- `EssayEvaluation` превращает `RawGrading` и `IndependenceVerdict` в `EssayCheckResult` по `EssayRules`.

Miro link: `ожидает переноса` — исходник: [diagrams.md → 1](diagrams.md#1-domain-entity-interaction)

### 2. External Modules Interaction
- Браузер synergy.ru → `EssayCheckController` (sync HTTP) → PostgreSQL и Redis (лимит).
- Контроллер → BullMQ (async) → воркер → OpenRouter (LLM). Позже воркер будет ходить и во внешний антиплагиат через `IndependenceChecker`.
- От модуля `auth` используются только `@Public()` и CORS; модуль `files` не используется.

Miro link: `ожидает переноса` — исходник: [diagrams.md → 2](diagrams.md#2-external-modules-interaction)

### 3. Layer Interaction — от Controller до Response
- `POST`: контроллер → multipart → `SubmitEssayCheckUseCase` → `EssayTextExtractor` / `EssayText` → `EssayCheckRateLimiter` → `EssayCheckRepository.save` → `EssayCheckQueue.enqueue` → 202.
- Воркер: `ProcessEssayCheckUseCase` → (меньше 250 слов: `evaluateTooShort`) иначе `EssayGrader` → `IndependenceChecker` → `EssayEvaluation.evaluate` → `update`.
- `GET`: `GetEssayCheckUseCase` → репозиторий → view.
- PDF: `RenderEssayCheckReportUseCase` → `EssayReportRenderer`.
- Доменные ошибки → `essay-check-error-status.ts` → HTTP-статусы.

Miro link: `ожидает переноса` — исходник: [diagrams.md → 3](diagrams.md#3-layer-interaction)

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — фронтенда нет
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

# Architecture: vocal-ai-full-call-sync

## Scope
Только бэкенд, модуль `backend/src/modules/vocal-ai`: справочники VocalAI, полная карточка звонка, очередь детализации, изменение синхронизации и тулов агента. Фронтенда нет.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `Call` (`domain/entities/call.entity.ts`) | existing, расширяется | да | + `managerExternalId`, `mark`, `spaceId`, `connectionTitle`, `file: CallFileInfo`, `speech: CallSpeechStats`, `emotions`, `isTranscription`, `isScored`, `transcriptionFailedAttempts`, `customFields: CallCustomFields`, `detailSyncedAt`, `detailVersion` | Полная карточка звонка; решает, нужна ли детализация (`needsDetail(previous)`) |
| `CallMetricScore` (`domain/entities/call-metric-score.entity.ts`) | existing, меняется | нет (в `Call`) | `metricId`, `metricGroupId`, `scoreValue`, `maxScore`, `isSumScore`, `reason`, `recommendations`, `isException`, `citations: number[]`, `editedBy`, `editedAt`; `metricTitle` удаляется | Оценка метрики — снимок на момент оценки |
| `CallGroupScore` (`domain/entities/call-group-score.entity.ts`) | new | нет (в `Call`) | `groupId`, `scoreSum`, `scoreSumMax` | Балл звонка по группе метрик |
| `CallTag` (`domain/entities/call-tag.entity.ts`) | existing, меняется | нет (в `Call`) | `tagId`, `tagValueId`; `tagTitle/value/valueDescription` удаляются | Ссылка звонка на значение тега |
| `CallSummary` (`domain/entities/call-summary.entity.ts`) | existing, меняется | нет (в `Call`) | `summaryTypeId`, `summaryText`; `summaryTitle` удаляется | Текст саммари блока |
| `CallTranscript` (`domain/entities/call-transcript.entity.ts`) | existing | да | `callId`, `lines` | Транскрипция; валидирует цитаты (`filterCitations`) |
| `CallTranscriptLine` (`domain/entities/call-transcript-line.entity.ts`) | existing, расширяется | нет | + `lineId` | Реплика с id VocalAI |
| `ReferenceProject` (`domain/entities/reference/reference-project.entity.ts`) | new | да | `projectId`, `spaceId`, `title`, `settings: ProjectSettings`, `isActive` | Проект в справочнике |
| `ReferenceSpace` (`domain/entities/reference/reference-space.entity.ts`) | new | да | `spaceId`, `campaignId`, `title`, `description`, `isActive` | Пространство |
| `ReferenceCampaign` (`domain/entities/reference/reference-campaign.entity.ts`) | new | да | `campaignId`, `title` | Кампания |
| `MetricGroup` (`domain/entities/reference/metric-group.entity.ts`) | new | нет (в `ProjectChecklist`) | `groupId`, `name`, `color`, `isActive` | Группа метрик |
| `Metric` (`domain/entities/reference/metric.entity.ts`) | new | нет (в `ProjectChecklist`) | `metricId`, `groupId`, `title`, `description`, `examples`, `recommendationsPrompt`, `exceptions`, `color`, `minScore`, `maxScore`, `isSumScore`, `isRecommendationsActive`, `isActive`, `grades: MetricGrade[]` | Метрика чек-листа с градациями |
| `Tag` (`domain/entities/reference/tag.entity.ts`) | new | нет (в `ProjectTagCatalog`) | `tagId`, `title`, `type`, `prompt`, `isActive`, `isVisibleToManager`, `values: TagValue[]` | Тег с значениями |
| `TagValue` (`domain/entities/reference/tag-value.entity.ts`) | new | нет | `tagValueId`, `value`, `description`, `color`, `position`, `isActive` | Значение тега |
| `SummaryType` (`domain/entities/reference/summary-type.entity.ts`) | new | нет (в `ProjectReferenceSnapshot`) | `summaryTypeId`, `title` | Тип блока саммари |
| `SyncedProject` (`domain/entities/synced-project.entity.ts`) | existing | да | без изменений | Курсор синхронизации |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| `Call` | `Call` | `CallMetricScore`, `CallGroupScore`, `CallTag`, `CallSummary`, `CallFileInfo`, `CallSpeechStats`, `CallCustomFields` | Уникальность `metricId`, `groupId`, `tagValueId`, `summaryTypeId` внутри звонка; несколько значений одного тега допустимы; `detailVersion` соответствует версии оценки при `markDetailSynced` |
| `CallTranscript` | `CallTranscript` | `CallTranscriptLine` | `lineIndex` и `lineId` уникальны; цитаты метрик ссылаются только на `lineId` этого звонка |
| `ProjectReferenceSnapshot` | `ReferenceProject` | `MetricGroup`, `Metric`, `MetricGrade`, `Tag`, `TagValue`, `SummaryType` | Метрика ссылается на группу этого проекта; градации метрики уникальны по `value`; значение тега принадлежит одному тегу; отсутствующие в снимке записи деактивируются, не удаляются |
| `ReferenceHierarchy` | `ReferenceCampaign` | `ReferenceSpace` | Пространство принадлежит одной кампании |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `CallId` (existing) | `value` | без изменений |
| `SyncWindow` (existing) | `fromAt`, `toAt` | без изменений |
| `CallFileInfo` (`domain/value-objects/call-file-info.value-object.ts`) | `fileId`, `name`, `extension`, `sizeKb`, `durationSeconds`, `isDeleted` | Неизменяемые сведения о файле; длительность ≥ 0 |
| `CallSpeechStats` (`domain/value-objects/call-speech-stats.value-object.ts`) | `managerSpeed`, `managerPart`, `clientSpeed`, `clientPart` | Парсит `"54.54%"` / `"1.61"`; доли в 0..100 |
| `CallCustomFields` (`domain/value-objects/call-custom-fields.value-object.ts`) | `field1..field6`, `fieldAi`, `additionalFields`, `callMetadata` | Пачка дополнительных полей подключения |
| `CallDetailVersion` (`domain/value-objects/call-detail-version.value-object.ts`) | `scoredAt`, `rescoredAt`, `isTranscription` → строковый ключ | Определяет «изменился ли звонок» и `jobId` детализации |
| `ProjectSettings` (`domain/value-objects/project-settings.value-object.ts`) | `isChecklistActive`, `connectionId`, `connectionTitle`, `fieldTitles[1..6, ai]`, `minMetricScore`, `maxMetricScore`, `problemCall: { mode, threshold, unit }` | Настройки проекта; `threshold` может быть `null` |
| `MetricGrade` (`domain/value-objects/metric-grade.value-object.ts`) | `value`, `description` | Градация балла |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `VocalAiGatewayPort` (`domain/ports/vocal-ai-gateway.port.ts`) | domain (порт), existing, расширяется | + `listCampaigns`, `listSpaces`, `listProjects`, `getProjectReference`; `listCalls`/`getCallDetail` возвращают полную карточку |
| `VocalAiGateway` (`infrastructure/vocal-ai/vocal-ai-gateway.adapter.ts`) | infrastructure, existing | Новые Zod-схемы полной карточки и справочников, исправленный маппинг (`callCompletedAt`, `fileInfo.duration_seconds`) |
| `CallRepositoryPort` / `CallRepository` (`infrastructure/persistence/slonik-call.repository.ts`) | domain порт + infrastructure, existing | Атомарная запись полной карточки + ensure справочников; `findDetailVersions`, `findPendingDetail` |
| `CallTranscriptRepositoryPort` / `CallTranscriptRepository` | existing | `lineId`; запись в транзакции детализации |
| `ReferenceRepositoryPort` / `ReferenceRepository` (`infrastructure/persistence/slonik-reference.repository.ts`) | new | Upsert иерархии и снимка проекта с деактивацией отсутствующих; `isProjectReferenceSynced` |
| `CallDetailQueuePort` / `BullMqCallDetailQueue` (`infrastructure/queue/bullmq-call-detail-queue.ts`) | new | Постановка job детализации с `jobId` по версии |
| `SyncReferenceDataUseCase` (`application/use-cases/sync-reference-data.use-case.ts`) | application, new | Синхронизация иерархии и справочников проектов |
| `SyncProjectCallsUseCase` | application, existing, меняется | + справочники перед первой синхронизацией, постановка детализации, sweep |
| `BackfillProjectCallsUseCase` | application, existing, меняется | + постановка детализации |
| `FetchCallDetailUseCase` (`application/use-cases/fetch-call-detail.use-case.ts`) | application, new | `GET /call/{id}` → атомарная запись карточки и транскрипции; 404 → пометка синхронизированным |
| `GetCallTranscriptUseCase` | application, existing, меняется | Только БД; `TranscriptNotLoadedError` |
| `GetCallDetailUseCase` | application, existing, меняется | Названия из справочников, баллы групп |
| `VocalAiReferenceScheduler` (`infrastructure/queue/vocal-ai-reference-scheduler.ts`) | infrastructure, new | Cron-задача справочников |
| `VocalAiReferenceProcessor` (`interface/queue/vocal-ai-reference.processor.ts`) | interface, new | Обработчик cron-задачи справочников |
| `VocalAiCallDetailProcessor` (`interface/queue/vocal-ai-call-detail.processor.ts`) | interface, new | Воркер очереди детализации с `limiter` |
| `VocalAiTools` (`interface/agent/vocal-ai-tools.ts`) | interface, existing | Ответ «транскрипция ещё не загружена»; детали с названиями |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `VocalAiGatewayPort.listCampaigns` | — | `Promise<ReferenceCampaign[]>` | `GET /api/user/me` → campaigns |
| `VocalAiGatewayPort.listSpaces` | `campaignId: number` | `Promise<ReferenceSpace[]>` | `GET /api/spaces/{id}` |
| `VocalAiGatewayPort.listProjects` | `spaceId: number` | `Promise<ReferenceProject[]>` | `GET /api/projects/{id}` (без настроек) |
| `VocalAiGatewayPort.getProjectReference` | `projectId: string` | `Promise<ProjectReferenceSnapshot>` | `/project/{id}`, `/checklist/settings`, `/metrics/group/list`, `/metrics/list`, `/tags/list` |
| `VocalAiGatewayPort.listCalls` | `projectId, window: SyncWindow, kind` | `Promise<VocalAiCallCardDto[]>` | Полная карточка из списка |
| `VocalAiGatewayPort.getCallDetail` | `callId: CallId, projectId: string` | `Promise<VocalAiCallDetailDto>` | Карточка + `groups` + транскрипция; 404 → `VocalAiCallNotFoundError` |
| `CallRepositoryPort.saveFromList` | `calls: readonly Call[]` | `Promise<CallId[]>` (не сохранённые) | Транзакция на звонок; не трогает транскрипцию и `group_scores` |
| `CallRepositoryPort.saveDetail` | `call: Call, transcript: CallTranscript` | `Promise<void>` | Одна транзакция: карточка, дочерние, `group_scores`, транскрипция, `detail_synced_at` |
| `CallRepositoryPort.findDetailVersions` | `callIds: readonly CallId[]` | `Promise<Map<number, CallDetailVersion \| null>>` | Для `needsDetail` |
| `CallRepositoryPort.findPendingDetail` | `projectId: string, limit: number` | `Promise<{ callId: CallId; version: CallDetailVersion }[]>` | Sweep |
| `ReferenceRepositoryPort.saveHierarchy` | `campaigns, spaces, projects` | `Promise<void>` | Upsert + деактивация отсутствующих |
| `ReferenceRepositoryPort.saveProjectSnapshot` | `snapshot: ProjectReferenceSnapshot` | `Promise<void>` | Upsert метрик/групп/тегов/значений/типов саммари, замена градаций, деактивация, `reference_synced_at = now` |
| `ReferenceRepositoryPort.isProjectReferenceSynced` | `projectId: string` | `Promise<boolean>` | Для первой синхронизации |
| `CallDetailQueuePort.enqueue` | `items: readonly { callId: CallId; projectId: string; version: CallDetailVersion }[]` | `Promise<void>` | Bulk add, `jobId` = `callId:version` |
| `SyncReferenceDataUseCase.execute` | `projectIds: readonly string[]` | `Promise<{ syncedProjects: string[]; failedProjects: string[] }>` | Иерархия, затем снимок каждого проекта; ошибка проекта не прерывает остальные |
| `SyncProjectCallsUseCase.execute` | `projectId: string, now: Date` | `Promise<SyncResult>` (+ `enqueuedDetails`) | См. design.md → Flow «После» |
| `FetchCallDetailUseCase.execute` | `callId: CallId, projectId: string` | `Promise<void>` | Детализация одного звонка |
| `Call.needsDetail` | `stored: CallDetailVersion \| null` | `boolean` | Новый / версия изменилась / детализации нет |
| `CallTranscript.filterCitations` | `citations: readonly number[]` | `number[]` | Оставляет только `lineId` этого звонка |
| `GetCallTranscriptUseCase.execute` | `callId: CallId` | `Promise<readonly CallTranscriptLine[]>` | `CallNotFoundError` / `TranscriptNotLoadedError` |

---

## Frontend — UI Model

Не затрагивается: изменение только бэкенда.

### Паттерны, которые нужно учесть при проектировании
- N/A — фронтенда нет.

---

## Diagrams

Miro MCP недоступен в этой сессии (claude.ai Miro и плагин `miro` — ECONNRESET). Исходники трёх диаграмм лежат в [`diagrams.md`](diagrams.md) (Mermaid) и переносятся на доску https://miro.com/app/board/uXjVENAqLog=/ (доска change `vocal-ai-sync-agent`) отдельными фреймами при восстановлении подключения; после этого ссылки ниже заменяются ссылками на фреймы.

### 1. Domain Entity Interaction
Агрегат `Call` владеет `CallMetricScore`, `CallGroupScore`, `CallTag`, `CallSummary` и VO `CallFileInfo`/`CallSpeechStats`/`CallCustomFields`/`CallDetailVersion`; `CallTranscript` — отдельный агрегат. Справочный агрегат `ProjectReferenceSnapshot` (`ReferenceProject` → `MetricGroup`, `Metric` → `MetricGrade`, `Tag` → `TagValue`, `SummaryType`), иерархия `ReferenceCampaign` → `ReferenceSpace` → `ReferenceProject`. Дочерние сущности звонка ссылаются на справочник по id.

Miro link: `ожидает переноса` — исходник: [diagrams.md → 1](diagrams.md#1-domain-entity-interaction)

### 2. External Modules Interaction
Модуль `vocal-ai`: три BullMQ-очереди (`vocal-ai-sync`, `vocal-ai-call-detail`, `vocal-ai-reference`) на общем Redis; исходящие HTTP к VocalAI API и SSO Синергии; общий PostgreSQL; модуль `assistant` вызывает тулы агента (только БД).

Miro link: `ожидает переноса` — исходник: [diagrams.md → 2](diagrams.md#2-external-modules-interaction)

### 3. Layer Interaction — от триггера до ответа
Потоки: (A) справочники — `VocalAiReferenceScheduler → VocalAiReferenceProcessor → SyncReferenceDataUseCase → VocalAiGateway → ReferenceRepository`; (B) звонки — `VocalAiSyncProcessor → SyncProjectCallsUseCase → VocalAiGateway.listCalls ×2 → CallRepository.saveFromList → CallDetailQueue.enqueue (+ sweep) → курсор`; (C) детализация — `VocalAiCallDetailProcessor (limiter) → FetchCallDetailUseCase → VocalAiGateway.getCallDetail → CallRepository.saveDetail`, 404 → пометка; (D) тул транскрипции — `VocalAiTools → GetCallTranscriptUseCase → CallTranscriptRepository`, без внешнего API.

Miro link: `ожидает переноса` — исходник: [diagrams.md → 3](diagrams.md#3-layer-interaction)

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — N/A, фронтенда нет
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (на доску Miro перенести после восстановления подключения)
- [x] Пользователь подтвердил переход к tasks.md

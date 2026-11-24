## 1. backend, домен: value objects полной карточки звонка
> track: backend
> depends: —
> specs: vocal-ai-call-sync → «Сохранение полной карточки звонка»; vocal-ai-call-sync → «Немедленная загрузка детализации звонка отдельным запросом»
> arch: Value Objects/CallFileInfo; Value Objects/CallSpeechStats; Value Objects/CallCustomFields; Value Objects/CallDetailVersion
> files: backend/src/modules/vocal-ai/domain/value-objects/call-file-info.value-object.ts; backend/src/modules/vocal-ai/domain/value-objects/call-speech-stats.value-object.ts; backend/src/modules/vocal-ai/domain/value-objects/call-custom-fields.value-object.ts; backend/src/modules/vocal-ai/domain/value-objects/call-detail-version.value-object.ts; backend/src/modules/vocal-ai/domain/value-objects/*.spec.ts
> frames: —

- [x] 1.1 TDD: `CallFileInfo` хранит id, имя, расширение, размер, длительность и признак удаления; отклоняет отрицательные длительность и размер; ссылки на скачивание (`file_url`) в VO нет. Тесты: `domain/value-objects/call-file-info.value-object.spec.ts`. Реализация: `domain/value-objects/call-file-info.value-object.ts`. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `CallSpeechStats.fromApi` разбирает строки VocalAI (`"1.61"`, `"54.54%"`) в числа; пустое или некорректное значение даёт `null`, доля речи вне 0..100 отклоняется. Тесты: `domain/value-objects/call-speech-stats.value-object.spec.ts`. Реализация: `domain/value-objects/call-speech-stats.value-object.ts`. Готово, когда тесты green и typecheck проходит
- [x] 1.3 TDD: `CallCustomFields` (`field1..6`, `fieldAi`, `additionalFields`, `callMetadata`) и `CallDetailVersion`: ключ версии строится из `rescoredAt ?? scoredAt ?? 'none'` и `isTranscription`; две версии равны, только если совпадают все три признака. Тесты: `domain/value-objects/call-custom-fields.value-object.spec.ts`, `domain/value-objects/call-detail-version.value-object.spec.ts`. Реализация: соответствующие файлы. Готово, когда тесты green и typecheck проходит

## 2. backend, домен: агрегаты `Call` и `CallTranscript`, порты звонка и очереди детализации
> track: backend
> depends: 1
> specs: vocal-ai-call-sync → «Сохранение полной карточки звонка»; vocal-ai-call-sync → «Связь данных звонка со справочниками»; vocal-ai-call-sync → «Немедленная загрузка детализации звонка отдельным запросом»; vocal-ai-call-sync → «Дедупликация и консистентная запись синхронизированных звонков»
> arch: Entities/Call; Entities/CallMetricScore; Entities/CallGroupScore; Entities/CallTag; Entities/CallSummary; Entities/CallTranscript; Entities/CallTranscriptLine; Aggregates/Call; Aggregates/CallTranscript; Services/CallRepositoryPort / CallRepository; Services/CallTranscriptRepositoryPort / CallTranscriptRepository; Services/CallDetailQueuePort / BullMqCallDetailQueue
> files: backend/src/modules/vocal-ai/domain/entities/call.entity.ts; backend/src/modules/vocal-ai/domain/entities/call-metric-score.entity.ts; backend/src/modules/vocal-ai/domain/entities/call-group-score.entity.ts; backend/src/modules/vocal-ai/domain/entities/call-tag.entity.ts; backend/src/modules/vocal-ai/domain/entities/call-summary.entity.ts; backend/src/modules/vocal-ai/domain/entities/call-transcript.entity.ts; backend/src/modules/vocal-ai/domain/entities/call-transcript-line.entity.ts; backend/src/modules/vocal-ai/domain/ports/call-repository.port.ts; backend/src/modules/vocal-ai/domain/ports/call-transcript-repository.port.ts; backend/src/modules/vocal-ai/domain/ports/call-detail-queue.port.ts
> frames: —

- [x] 2.1 TDD: агрегат `Call` хранит поля полной карточки (`managerExternalId`, `mark`, `spaceId`, `connectionTitle`, VO из группы 1, `emotions`, `isTranscription`, `isScored`, `transcriptionFailedAttempts`, `detailSyncedAt`, `detailVersion`); `replaceChildren` принимает `CallMetricScore[]` (с `metricGroupId`, `isSumScore`, `citations`, `editedBy/editedAt`, без `metricTitle`), `CallGroupScore[]`, `CallTag[]` по `tagValueId` (несколько значений одного тега допустимы, дубли `tagValueId` отбрасываются), `CallSummary[]` по `summaryTypeId`. Тесты: `domain/entities/call.entity.spec.ts`. Реализация: `call.entity.ts`, `call-metric-score.entity.ts`, `call-group-score.entity.ts`, `call-tag.entity.ts`, `call-summary.entity.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD: `Call.needsDetail(stored)` возвращает `true` для нового звонка (`stored = null`), при изменившейся версии оценки и при отсутствии `detailSyncedAt`, иначе `false`; `markDetailSynced(at, version)` выставляет признаки детализации. Тесты: `domain/entities/call.entity.spec.ts`. Реализация: `domain/entities/call.entity.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.3 TDD: `CallTranscriptLine` получает `lineId`; `CallTranscript` отклоняет повторяющиеся `lineId`; `filterCitations(citations)` оставляет только `lineId` этого звонка. Тесты: `domain/entities/call-transcript.entity.spec.ts`. Реализация: `call-transcript.entity.ts`, `call-transcript-line.entity.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.4 Объявить контракты: `CallRepositoryPort` (`saveFromList`, `saveDetail`, `markDetailSynced`, `findDetailVersions`, `findPendingDetail` плюс существующие методы чтения), `CallTranscriptRepositoryPort` (под `lineId`), `CallDetailQueuePort.enqueue(items)`. Без тестов: чистые контракты портов без логики. Готово, когда typecheck проходит (существующие вызовы временно адаптированы или помечены в отчёте для групп 6, 9)

## 3. backend, домен: справочники VocalAI и их порты
> track: backend
> depends: —
> specs: vocal-ai-reference-data → «Иерархия кампаний, пространств и проектов»; vocal-ai-reference-data → «Настройки проекта»; vocal-ai-reference-data → «Справочник метрик чек-листа»; vocal-ai-reference-data → «Справочник тегов»; vocal-ai-reference-data → «Справочник типов саммари»; vocal-ai-reference-data → «Деактивация вместо удаления»
> arch: Entities/ReferenceCampaign; Entities/ReferenceSpace; Entities/ReferenceProject; Entities/MetricGroup; Entities/Metric; Entities/Tag; Entities/TagValue; Entities/SummaryType; Aggregates/ProjectReferenceSnapshot; Aggregates/ReferenceHierarchy; Value Objects/ProjectSettings; Value Objects/MetricGrade; Services/ReferenceRepositoryPort / ReferenceRepository; Services/VocalAiGatewayPort
> files: backend/src/modules/vocal-ai/domain/entities/reference/**; backend/src/modules/vocal-ai/domain/value-objects/project-settings.value-object.ts; backend/src/modules/vocal-ai/domain/value-objects/metric-grade.value-object.ts; backend/src/modules/vocal-ai/domain/ports/reference-repository.port.ts; backend/src/modules/vocal-ai/domain/ports/vocal-ai-gateway.port.ts
> frames: —

- [x] 3.1 TDD: `ProjectSettings` (подписи `field1..6` и AI-поля, правило проблемного звонка с допустимым `threshold = null`, диапазон баллов) и `MetricGrade`. Тесты: `domain/value-objects/project-settings.value-object.spec.ts`, `domain/value-objects/metric-grade.value-object.spec.ts`. Реализация: соответствующие файлы. Готово, когда тесты green и typecheck проходит
- [x] 3.2 TDD: сущности справочников (`ReferenceCampaign`, `ReferenceSpace`, `ReferenceProject`, `MetricGroup`, `Metric` с `grades`, `Tag` с `values`, `TagValue`, `SummaryType`); `Metric` отклоняет повторяющиеся градации по `value`, `minScore > maxScore` отклоняется. Тесты: `domain/entities/reference/metric.entity.spec.ts`, `domain/entities/reference/tag.entity.spec.ts`. Реализация: `domain/entities/reference/*.entity.ts`. Готово, когда тесты green и typecheck проходит
- [x] 3.3 TDD: агрегат `ProjectReferenceSnapshot` — метрика ссылается на группу этого проекта (иначе ошибка домена), значение тега принадлежит одному тегу; `ReferenceHierarchy` — пространство принадлежит одной кампании. Тесты: `domain/entities/reference/project-reference-snapshot.spec.ts`. Реализация: `domain/entities/reference/project-reference-snapshot.ts`, `domain/entities/reference/reference-hierarchy.ts`. Готово, когда тесты green и typecheck проходит
- [x] 3.4 Объявить `ReferenceRepositoryPort` (`saveHierarchy`, `saveProjectSnapshot`, `isProjectReferenceSynced`) и расширить `VocalAiGatewayPort` (`listCampaigns`, `listSpaces`, `listProjects`, `getProjectReference`; `listCalls`/`getCallDetail` возвращают полные DTO, `getCallDetail` при 404 бросает `VocalAiCallNotFoundError`). Без тестов: чистые контракты портов без логики. Готово, когда typecheck проходит

## 4. backend, persistence: миграция `042_vocal_ai_full_call_sync`
> track: backend
> depends: —
> specs: vocal-ai-reference-data → «Иерархия кампаний, пространств и проектов»; vocal-ai-reference-data → «Деактивация вместо удаления»; vocal-ai-call-sync → «Сохранение полной карточки звонка»; vocal-ai-call-sync → «Связь данных звонка со справочниками»; vocal-ai-call-sync → «Перевыгрузка ранее синхронизированных звонков»
> arch: Services/ReferenceRepositoryPort / ReferenceRepository; Services/CallRepositoryPort / CallRepository
> files: backend/db/migrations/042_vocal_ai_full_call_sync.sql; backend/src/database/postgres/vocal-ai-full-call-sync-migration.spec.ts
> frames: —

- [x] 4.1 TDD: миграция по design.md → «Схема БД»: 9 таблиц справочников, расширение `vocal_ai_projects` (`space_id`, настройки, `is_active`, `reference_synced_at`), новые колонки `vocal_ai_calls` (все `NULL`-абельные), `vocal_ai_call_group_scores`, пересоздание `vocal_ai_call_metric_scores` (PK `(call_id, metric_id)`, `citations BIGINT[]`), `vocal_ai_call_tags` (PK `(call_id, tag_value_id)`), `vocal_ai_call_summaries` (PK `(call_id, summary_type_id)`), `line_id` в транскрипции; FK `vocal_ai_calls.project_id` после вставки недостающих проектов; сброс `last_synced_at`/`reference_synced_at`; частичный индекс `(project_id) WHERE detail_synced_at IS NULL`; скрипт отката в комментарии. Тесты: `src/database/postgres/vocal-ai-full-call-sync-migration.spec.ts` по образцу `vocal-ai-calls-migration.spec.ts` (проверяет таблицы, PK/FK, что звонки двух значений одного тега вставляются, что курсоры сброшены). Пропускается без тестовой БД, иначе обязателен green — прогнан на локальном PostgreSQL, green (исправлен дубль `line_id` в фикстуре)
- [x] 4.2 TDD: миграция применяется поверх данных формата `040` (звонки с дочерними строками и проектами, которых нет в `vocal_ai_projects`) без ошибок, звонки сохраняются, старые дочерние строки удалены. Тесты: тот же спек. Готово, когда тест green

## 5. backend, persistence: `ReferenceRepository`
> track: backend
> depends: 3, 4
> specs: vocal-ai-reference-data → «Иерархия кампаний, пространств и проектов»; vocal-ai-reference-data → «Настройки проекта»; vocal-ai-reference-data → «Справочник метрик чек-листа»; vocal-ai-reference-data → «Справочник тегов»; vocal-ai-reference-data → «Деактивация вместо удаления»; vocal-ai-reference-data → «Расписание синхронизации справочников»
> arch: Services/ReferenceRepositoryPort / ReferenceRepository
> files: backend/src/modules/vocal-ai/infrastructure/persistence/slonik-reference.repository.ts; backend/src/modules/vocal-ai/infrastructure/persistence/slonik-reference.repository.spec.ts
> frames: —

- [x] 5.1 TDD: `saveHierarchy` делает upsert кампаний, пространств и проектов (название, `space_id`); пространства и проекты, отсутствующие в снимке, получают `is_active = false`, вернувшиеся — `true`. Тесты: `infrastructure/persistence/slonik-reference.repository.spec.ts`. Реализация: `slonik-reference.repository.ts`. Готово, когда тесты green и typecheck проходит
- [x] 5.2 TDD: `saveProjectSnapshot` в одной транзакции делает upsert настроек проекта, групп, метрик, тегов, значений и типов саммари с перезаписью атрибутов (в т.ч. записей, созданных ensure из звонка), заменяет градации метрик целиком, деактивирует отсутствующие записи этого проекта (ничего не удаляет) и выставляет `reference_synced_at`. Тесты: тот же файл. Готово, когда тесты green и typecheck проходит
- [x] 5.3 TDD: `isProjectReferenceSynced` — `false` для проекта без `reference_synced_at` и для отсутствующего проекта. Тесты: тот же файл. Готово, когда тесты green и typecheck проходит

## 6. backend, persistence: `CallRepository` и `CallTranscriptRepository` под полную карточку
> track: backend
> depends: 2, 4
> specs: vocal-ai-call-sync → «Сохранение полной карточки звонка»; vocal-ai-call-sync → «Связь данных звонка со справочниками»; vocal-ai-call-sync → «Дедупликация и консистентная запись синхронизированных звонков»; vocal-ai-call-sync → «Повторная загрузка незавершённой детализации»; vocal-ai-reference-data → «Записи справочника из данных звонка»
> arch: Services/CallRepositoryPort / CallRepository; Services/CallTranscriptRepositoryPort / CallTranscriptRepository
> files: backend/src/modules/vocal-ai/infrastructure/persistence/slonik-call.repository.ts; backend/src/modules/vocal-ai/infrastructure/persistence/slonik-call-transcript.repository.ts; backend/src/modules/vocal-ai/infrastructure/persistence/slonik-call.repository.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/slonik-call.repository.partial-failure.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/slonik-call-transcript.repository.spec.ts
> frames: —

- [x] 6.1 TDD: `saveFromList` — транзакция на звонок: ensure справочников из данных звонка (`INSERT … ON CONFLICT DO NOTHING` для метрики, группы, тега, значения тега, типа саммари; существующие записи не перезаписываются), upsert полной карточки, замена `metric_scores`/`tags`/`summaries`; транскрипция, `group_scores` и `detail_synced_at` не меняются; возвращает несохранённые `callId`. Тесты: `slonik-call.repository.spec.ts`, `slonik-call.repository.partial-failure.spec.ts`. Реализация: `slonik-call.repository.ts`. Готово, когда тесты green и typecheck проходит
- [x] 6.2 TDD: `saveDetail(call, transcript)` — одна транзакция: всё из 6.1 плюс замена `group_scores` и строк транскрипции (с `line_id`), `detail_synced_at`/`detail_version`; сбой на любом шаге оставляет звонок в прежнем состоянии. Тесты: тот же файл и `slonik-call-transcript.repository.spec.ts`. Реализация: `slonik-call.repository.ts`, `slonik-call-transcript.repository.ts`. Готово, когда тесты green и typecheck проходит
- [x] 6.3 TDD: `findDetailVersions(ids)` возвращает сохранённую версию детализации или `null`; `findPendingDetail(projectId, limit)` — звонки проекта с `detail_synced_at IS NULL` или версией детализации, отставшей от версии оценки, не больше `limit`; `markDetailSynced` (для 404). Тесты: `slonik-call.repository.spec.ts`. Реализация: `slonik-call.repository.ts`. Готово, когда тесты green и typecheck проходит
- [x] 6.4 TDD: методы чтения (`findById`, `findByFilter`, `aggregateStats`) работают на новой схеме: фильтр по тегу идёт через `vocal_ai_tag_values.tag_id`, детали отдают названия метрик/групп/тегов/значений/типов саммари из справочников и баллы по группам. Тесты: `slonik-call.repository.spec.ts`. Реализация: `slonik-call.repository.ts`. Готово, когда тесты green и typecheck проходит

## 7. backend, инфраструктура: `VocalAiGateway` — полная карточка и справочники
> track: backend
> depends: 2, 3
> specs: vocal-ai-call-sync → «Сохранение полной карточки звонка»; vocal-ai-reference-data → «Иерархия кампаний, пространств и проектов»; vocal-ai-reference-data → «Настройки проекта»; vocal-ai-reference-data → «Справочник метрик чек-листа»; vocal-ai-reference-data → «Справочник тегов»; vocal-ai-reference-data → «Справочник типов саммари»
> arch: Services/VocalAiGateway; Services/VocalAiGatewayPort
> files: backend/src/modules/vocal-ai/infrastructure/vocal-ai/vocal-ai-gateway.adapter.ts; backend/src/modules/vocal-ai/infrastructure/vocal-ai/vocal-ai-gateway.adapter.spec.ts; backend/src/modules/vocal-ai/infrastructure/vocal-ai/fixtures/**; backend/src/modules/vocal-ai/application/mappers/call-summary-dto.mapper.ts
> frames: —

- [x] 7.1 Фикстуры ответов API в `infrastructure/vocal-ai/fixtures/` по структуре реальных ответов из design.md → Context: элемент списка звонков, карточка звонка с транскрипцией, `metrics/list`, `metrics/group/list`, `tags/list`, `project/{id}`, `checklist/settings`, `user/me`, `spaces`, `projects`. **Только синтетические значения** — без ФИО, телефонов, email, ссылок CRM и текстов реальных звонков. Без тестов: тестовые данные. Готово, когда фикстуры используются в 7.2–7.4
- [x] 7.2 TDD: Zod-схема и маппинг полной карточки из списка звонков: `callCompletedAt` → дата завершения, `fileInfo.duration_seconds` → длительность (исправление бага), `managerId`, `mark`, `fileInfo` без `file_url`, речь через `CallSpeechStats`, `emotions`, `isScored`/`isTranscription`, `field1..6`/`fieldAi`/`additionalFields`/`callMetadata`, `metricScore` с `metricGroupId`/`isSumScore`/`citations`/`editedBy`/`editedAt` и `title` (для ensure), `tags[].values[].id`, `summaries[].id`; все поля, кроме id, `nullable().optional()`. Тесты: `vocal-ai-gateway.adapter.spec.ts`. Реализация: `vocal-ai-gateway.adapter.ts`, `application/mappers/call-summary-dto.mapper.ts`. Готово, когда тесты green и typecheck проходит
- [x] 7.3 TDD: `getCallDetail` — карточка плюс `groups` (с названием группы для ensure) и `transcription` с `id` реплик; 404 → `VocalAiCallNotFoundError`; прочие ошибки — существующий `VocalAiRequestError` с повторами. Тесты: тот же файл. Готово, когда тесты green и typecheck проходит
- [x] 7.4 TDD: `listCampaigns`, `listSpaces`, `listProjects`, `getProjectReference` (`/project/{id}/`, `/checklist/settings`, `/metrics/group/list`, `/metrics/list`, `/tags/list`) маппятся в сущности справочников группы 3; поля пользователей-авторов (`userInfo`, email) не сохраняются. Тесты: тот же файл. Готово, когда тесты green и typecheck проходит

## 8. backend, application: синхронизация справочников и детализация звонка
> track: backend
> depends: 2, 3
> specs: vocal-ai-reference-data → «Расписание синхронизации справочников»; vocal-ai-reference-data → «Независимость синхронизации справочников от синхронизации звонков»; vocal-ai-call-sync → «Немедленная загрузка детализации звонка отдельным запросом»; vocal-ai-call-sync → «Сохранение полной карточки звонка»
> arch: Services/SyncReferenceDataUseCase; Services/FetchCallDetailUseCase
> files: backend/src/modules/vocal-ai/application/use-cases/sync-reference-data.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/sync-reference-data.use-case.spec.ts; backend/src/modules/vocal-ai/application/use-cases/fetch-call-detail.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/fetch-call-detail.use-case.spec.ts
> frames: —

- [x] 8.1 TDD: `SyncReferenceDataUseCase.execute(projectIds)` загружает иерархию, затем снимок каждого проекта; ошибка одного проекта логируется и попадает в `failedProjects`, остальные продолжаются, ранее сохранённые справочники упавшего проекта не трогаются. Тесты: `sync-reference-data.use-case.spec.ts` (test doubles портов). Реализация: `sync-reference-data.use-case.ts`. Готово, когда тесты green и typecheck проходит
- [x] 8.2 TDD: `FetchCallDetailUseCase.execute(callId, projectId)` запрашивает детализацию, отбрасывает цитаты на чужие реплики через `CallTranscript.filterCitations` (warn-лог без ПД), вызывает `saveDetail` с версией детализации; 404 → `markDetailSynced` и warn-лог; прочие ошибки пробрасываются (повтор делает очередь). Тесты: `fetch-call-detail.use-case.spec.ts`. Реализация: `fetch-call-detail.use-case.ts`. Готово, когда тесты green и typecheck проходит

## 9. backend, application: изменение синхронизации звонков и use cases чтения
> track: backend
> depends: 2, 3, 8
> specs: vocal-ai-call-sync → «Немедленная загрузка детализации звонка отдельным запросом»; vocal-ai-call-sync → «Повторная загрузка незавершённой детализации»; vocal-ai-call-sync → «Отслеживание состояния синхронизации по проекту»; vocal-ai-call-sync → «Перевыгрузка ранее синхронизированных звонков»; vocal-ai-reference-data → «Расписание синхронизации справочников»; vocal-ai-agent-tools → «Транскрипция звонка из локального хранилища»; vocal-ai-agent-tools → «Детали звонка без транскрипции»
> arch: Services/SyncProjectCallsUseCase; Services/BackfillProjectCallsUseCase; Services/GetCallTranscriptUseCase; Services/GetCallDetailUseCase; Method Signatures/Call.needsDetail
> files: backend/src/modules/vocal-ai/application/use-cases/sync-project-calls.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/backfill-project-calls.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/get-call-transcript.use-case.ts; backend/src/modules/vocal-ai/application/use-cases/get-call-detail.use-case.ts; backend/src/modules/vocal-ai/domain/errors.ts; соответствующие *.spec.ts
> frames: —

- [x] 9.1 TDD: `SyncProjectCallsUseCase` перед первой синхронизацией проекта (`isProjectReferenceSynced = false`) вызывает `SyncReferenceDataUseCase` для проекта; ошибка справочников логируется и не прерывает синхронизацию звонков. Тесты: `sync-project-calls.use-case.spec.ts`. Реализация: `sync-project-calls.use-case.ts`. Готово, когда тесты green и typecheck проходит
- [x] 9.2 TDD: после `saveFromList` ставится детализация звонков, для которых `needsDetail` = `true` (по `findDetailVersions`), плюс sweep `findPendingDetail(projectId, VOCAL_AI_DETAIL_SWEEP_BATCH)`; курсор сдвигается после записи и постановки, не дожидаясь детализации; если запись части звонков упала — курсор не сдвигается (как сейчас). Тесты: тот же файл. Готово, когда тесты green и typecheck проходит
- [x] 9.3 TDD: `BackfillProjectCallsUseCase` ставит детализацию каждого выгруженного звонка тем же путём (с `jobId` по версии — повторный backfill не дублирует job). Тесты: `backfill-project-calls.use-case.spec.ts`. Реализация: `backfill-project-calls.use-case.ts`. Готово, когда тесты green и typecheck проходит
- [x] 9.4 TDD: `GetCallTranscriptUseCase` читает только БД и больше не зависит от `VocalAiGatewayPort`: нет звонка → `CallNotFoundError`, звонок без детализации → новый `TranscriptNotLoadedError`; `GetCallDetailUseCase` возвращает названия из справочников и баллы по группам. Тесты: `get-call-transcript.use-case.spec.ts`, `get-call-detail.use-case.spec.ts`. Реализация: соответствующие файлы, `domain/errors.ts`. Готово, когда тесты green и typecheck проходит

## 10. backend, очереди: детализация и справочники
> track: backend
> depends: 2, 8
> specs: vocal-ai-call-sync → «Немедленная загрузка детализации звонка отдельным запросом»; vocal-ai-call-sync → «Ограничение частоты запросов детализации»; vocal-ai-reference-data → «Расписание синхронизации справочников»
> arch: Services/CallDetailQueuePort / BullMqCallDetailQueue; Services/VocalAiCallDetailProcessor; Services/VocalAiReferenceScheduler; Services/VocalAiReferenceProcessor
> files: backend/src/modules/vocal-ai/infrastructure/queue/queue.constants.ts; backend/src/modules/vocal-ai/infrastructure/queue/bullmq-call-detail-queue.ts; backend/src/modules/vocal-ai/infrastructure/queue/vocal-ai-reference-scheduler.ts; backend/src/modules/vocal-ai/interface/queue/vocal-ai-call-detail.processor.ts; backend/src/modules/vocal-ai/interface/queue/vocal-ai-reference.processor.ts; соответствующие *.spec.ts; backend/src/shared/config/env.schema.ts
> frames: —

- [x] 10.1 TDD: новые переменные в `env.schema.ts` с значениями по умолчанию: `VOCAL_AI_DETAIL_RATE_PER_SECOND` (2), `VOCAL_AI_DETAIL_ATTEMPTS`, `VOCAL_AI_DETAIL_BACKOFF_MS`, `VOCAL_AI_DETAIL_SWEEP_BATCH` (500), `VOCAL_AI_REFERENCE_SYNC_CRON` (`0 3 * * *`); `BullMqCallDetailQueue.enqueue` делает bulk add в очередь `vocal-ai-call-detail` с `jobId = vocal-ai-call-detail:{callId}:{version}`, attempts/backoff из конфига. Тесты: `bullmq-call-detail-queue.spec.ts`, тест env-схемы (по образцу существующих). Реализация: `queue.constants.ts`, `bullmq-call-detail-queue.ts`, `env.schema.ts`. Готово, когда тесты green и typecheck проходит
- [x] 10.2 TDD: `VocalAiCallDetailProcessor` (очередь `vocal-ai-call-detail`, `limiter: { max: VOCAL_AI_DETAIL_RATE_PER_SECOND, duration: 1000 }`) вызывает `FetchCallDetailUseCase`, логирует финальный провал после всех попыток (по образцу `VocalAiSyncProcessor.onFailed`). Тесты: `interface/queue/vocal-ai-call-detail.processor.spec.ts`. Реализация: `vocal-ai-call-detail.processor.ts`. Готово, когда тесты green и typecheck проходит
- [x] 10.3 TDD: `VocalAiReferenceScheduler` регистрирует одну cron-задачу (`upsertJobScheduler` с `pattern` из `VOCAL_AI_REFERENCE_SYNC_CRON`, tz `Europe/Moscow`) в очереди `vocal-ai-reference`; `VocalAiReferenceProcessor` вызывает `SyncReferenceDataUseCase` для `VOCAL_AI_PROJECT_IDS`. Тесты: `vocal-ai-reference-scheduler.spec.ts`, `vocal-ai-reference.processor.spec.ts`. Реализация: соответствующие файлы. Готово, когда тесты green и typecheck проходит

## 11. backend, interface: тулы агента и сборка модуля
> track: backend
> depends: 5, 6, 7, 9, 10
> specs: vocal-ai-agent-tools → «Транскрипция звонка из локального хранилища»; vocal-ai-agent-tools → «Детали звонка без транскрипции»; vocal-ai-agent-tools → «Изоляция инструментов агента от внешнего API»
> arch: Services/VocalAiTools
> files: backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.spec.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.ts; backend/src/modules/vocal-ai/vocal-ai.module.ts
> frames: —

- [x] 11.1 TDD: тул `get_call_transcript` возвращает модели читаемый ответ «транскрипция ещё не загружена» на `TranscriptNotLoadedError` и не вызывает gateway; описание тула больше не упоминает ленивую загрузку; `get_call` отдаёт названия метрик, групп, тегов, значений и блоков саммари и баллы по группам. Тесты: `vocal-ai-tools.spec.ts` (gateway — test double, проверка нулевого числа вызовов). Реализация: `vocal-ai-tools.ts`. Готово, когда тесты green и typecheck проходит
- [x] 11.2 Подключить в `vocal-ai.module.ts`: регистрацию очередей `vocal-ai-call-detail` и `vocal-ai-reference`, `ReferenceRepository`, `BullMqCallDetailQueue`, новые use cases, процессоры и scheduler; убрать зависимость `GetCallTranscriptUseCase` от gateway. Без тестов: сборка DI без собственной логики. Проверка: приложение поднимается локально без ошибок DI, `npm run typecheck` и `npm run lint` проходят

## 12. Интеграционная проверка и документация
> track: integration
> depends: 4, 5, 6, 7, 8, 9, 10, 11
> specs: vocal-ai-call-sync → «Немедленная загрузка детализации звонка отдельным запросом»; vocal-ai-call-sync → «Перевыгрузка ранее синхронизированных звонков»; vocal-ai-reference-data → «Записи справочника из данных звонка»
> arch: —
> files: backend/.env.example; backend/src/modules/vocal-ai/vocal-ai.integration.spec.ts
> frames: —

- [x] 12.1 Описать новые переменные (`VOCAL_AI_DETAIL_RATE_PER_SECOND`, `VOCAL_AI_DETAIL_ATTEMPTS`, `VOCAL_AI_DETAIL_BACKOFF_MS`, `VOCAL_AI_DETAIL_SWEEP_BATCH`, `VOCAL_AI_REFERENCE_SYNC_CRON`) в `backend/.env.example` с комментариями, без тестов: документация конфига. Готово, когда typecheck проходит
- [x] 12.2 Сквозной сценарий на тестовой БД (обновить `vocal-ai.integration.spec.ts`; gateway — test double на синтетических фикстурах группы 7): первая синхронизация проекта загружает справочники → backfill записывает звонки из списка и ставит детализацию → `FetchCallDetailUseCase` по поставленным job сохраняет транскрипцию и баллы групп → `get_call` отдаёт названия из справочников, `get_call_transcript` — реплики; звонок с метрикой, отсутствующей в справочнике, сохраняется и создаёт запись справочника; звонок с двумя значениями одного тега сохраняется. Пропускается без тестовой БД, иначе обязателен green
- [x] 12.3 Прогнать `npx vitest run src/modules/vocal-ai` → `npx vitest run src/database/postgres` → `npm run typecheck` → `npm run lint` → полный `npm test` один раз в конце; всё green

## 13. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12

- [x] 13.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`) — 2 раунда ревью workflow
- [x] 13.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная — после ревью исправлены: пропуск звонков в `listCalls` (доля речи вне 0..100 → `null`), заглушки названий справочников, порядок sweep, хранение упавших job детализации; по реальным ответам API исправлены схемы (`mark` — строка, миграция 043; `fileInfo.id`; `groups`; `checklist/settings`; `recommendations`/`scores` метрик; дубли градаций)

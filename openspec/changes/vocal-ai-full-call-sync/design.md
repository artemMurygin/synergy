## Context

Модуль `backend/src/modules/vocal-ai` (change `vocal-ai-sync-agent`, архив 2026-11-20) — DDD-слои domain / application / infrastructure / interface, PostgreSQL через Slonik, BullMQ-очередь `vocal-ai-sync` с job scheduler на каждый проект из `VOCAL_AI_PROJECT_IDS`. Что сейчас теряется и почему — см. proposal.md → Why.

Факты из сырых ответов API (снято 2026-11-20, файлы в thread storage, в репозиторий не коммитятся — содержат ПД):

| Наблюдение | Следствие для дизайна |
|---|---|
| Элемент списка `POST /api/calls/project/{id}` уже содержит почти всю карточку: `managerId`, `mark`, `callCompletedAt`, `fileInfo`, речь, эмоции, `field1..6`, `callMetadata`, `metricScore` (с `title`, `citations`, `editedBy`), `tags[].values[].id`, `summaries[].id` | Список даёт полную запись звонка без детализации |
| Только в `GET /api/call/{id}`: `transcription` (с `id` реплик), `groups` (баллы по группам), легаси `summary/mistakes/recommendations` (всегда `null`) | Детализация нужна ради транскрипции и баллов по группам |
| Только в списке: `isScored`, `isTranscription` | Признаки статуса берём из списка |
| Адаптер читает `completedAt`, `durationSeconds` — таких полей нет; правильно `callCompletedAt`, `fileInfo.duration_seconds` | Баг маппинга исправляется в этом change |
| `summaries[].id` (1542/1543/1544) одинаковы у разных звонков | Это id типа блока → PK `vocal_ai_summary_types` |
| `managerSpeechPart` = `"54.54%"`, `managerSpeechSpeed` = `"1.61"` (строки) | Парсинг в `numeric` в адаптере |
| В проекте 515 — 189 486 звонков всего, ~550–600 в день | Стартовая выгрузка остаётся ограниченной `VOCAL_AI_BACKFILL_FROM_DATE`; детализация — с лимитом частоты |
| `/api/user/me` → 1 кампания, `/api/spaces/105` → 4 пространства, в них 13 проектов | Иерархия маленькая, грузится целиком |

## Goals / Non-Goals

**Goals:**
- Полная запись звонка и справочников с атомарной заменой дочерних данных.
- Детализация сразу по каждому новому/изменившемуся звонку, с независимыми повторами и лимитом частоты.
- Курсор синхронизации не зависит от скорости детализации.

**Non-Goals:**
- Инструменты поиска и аналитики по звонкам (отдельный change `vocal-ai-speech-analytics-tools`); дашборд VocalAI не опрашивается.
- Хранение аудио и presigned `file_url`; хранение сырого JSON ответа целиком.
- Справочник менеджеров / связь `managerId` с сотрудниками; апелляции, вебхуки.
- Миграция старых дочерних строк в новый формат (данные перевыгружаются).

## Flow выгрузки: до и после

### До (vocal-ai-sync-agent)

```
[scheduler: каждые N мин, на проект]
   └─ SyncProjectCalls
        ├─ курсор NULL → Backfill (окна по датам с BACKFILL_FROM_DATE)
        ├─ POST /calls/project/{id}  (окно по дате звонка)  ┐
        ├─ POST /calls/project/{id}  (окно по дате оценки)  ┘→ dedup → upsert calls
        │      (Zod отрезает всё, кроме ~15 полей; транскрипции нет)
        └─ все звонки сохранены → курсор = now
[агент: get_call_transcript]
   └─ транскрипции нет в БД → GET /call/{id} → сохранить → вернуть   (ленивая загрузка)
```

### После (этот change)

```
[scheduler A: раз в сутки + перед первой синхронизацией проекта]
   └─ SyncReferenceData
        ├─ GET /user/me → GET /spaces/{campaign} → GET /projects/{space}      → campaigns, spaces, projects
        └─ на каждый синхронизируемый проект:
             GET /project/{id}, /checklist/settings                          → настройки проекта
             GET /metrics/group/list, /metrics/list                          → metric_groups, metrics, metric_grades
             GET /tags/list                                                  → tags, tag_values
             (отсутствующие в ответе записи → is_active = false)

[scheduler B: каждые N мин, на проект]
   └─ SyncProjectCalls
        ├─ справочники проекта не загружались → SyncReferenceData(project) синхронно
        ├─ курсор NULL → Backfill (как раньше, но см. ниже про детализацию)
        ├─ POST /calls/project/{id} ×2 окна → dedup
        ├─ upsert полной карточки из списка (+ ensure справочников из данных звонка)
        │      → для каждого звонка: needsDetail? (новый | scoredAt/rescoredAt/isTranscription изменились
        │                                       | detail_synced_at IS NULL)
        ├─ enqueue FetchCallDetail(callId) в очередь vocal-ai-call-detail   (jobId = callId:версия оценки)
        ├─ sweep: звонки проекта с отставшей детализацией → enqueue (тот же jobId, дубли отсекаются)
        └─ все звонки окна сохранены и поставлены → курсор = now

[worker: очередь vocal-ai-call-detail, limiter = VOCAL_AI_DETAIL_RATE_PER_SECOND]
   └─ FetchCallDetail(callId)
        ├─ GET /call/{id}?project_id=
        ├─ в одной транзакции: upsert карточки, замена metric_scores / group_scores / tags / summaries,
        │                      замена transcript_lines, detail_synced_at = now
        └─ ошибка → повтор job с backoff (attempts/backoff из конфига), другие звонки не затронуты

[агент: get_call_transcript]
   └─ только БД; detail_synced_at IS NULL → «транскрипция ещё не загружена»
```

## Decisions

### Детализация — отдельная очередь BullMQ, а не цикл внутри синхронизации
Синхронизация списка ставит по job на звонок в новую очередь `vocal-ai-call-detail`; воркер выполняет `GET /api/call/{id}`.
- Повтор и backoff на уровне одного звонка (требование «Ошибка загрузки детализации одного звонка»), без перезапуска всего цикла.
- Лимит частоты — встроенный `limiter` воркера BullMQ (`max` запросов за `duration`), общий для всех проектов и для перевыгрузки.
- Дедупликация: `jobId = vocal-ai-call-detail:{callId}:{epochMs(rescoredAt ?? scoredAt) | none}-{isTranscription}` (BullMQ допускает в кастомном id ровно два двоеточия) — повторная постановка того же звонка без изменений не создаёт job. Упавший job хранится сутки (`removeOnFail.age`), поэтому sweep не долбит VocalAI звонком с устойчивой ошибкой чаще раза в сутки.
- Альтернатива «детализация внутри цикла синхронизации последовательно»: 600 звонков × лимит 2 req/s = 5 минут на цикл, курсор блокирован, одна ошибка ломает весь цикл. Отклонено.

### Курсор сдвигается после постановки детализации, а не после её выполнения
Данные списка уже содержат полную карточку, кроме транскрипции и баллов по группам, поэтому звонок консистентен сразу после upsert из списка. Если ждать детализацию, медленный воркер тормозит обнаружение новых звонков. Потерянные job'ы закрывает sweep (`detail_synced_at IS NULL OR detail_version <> версия оценки`), ограниченный пачкой (например, 500 звонков на цикл), чтобы не забивать очередь.

### Upsert из списка, затем перезапись из детализации — одна функция записи
`CallRepository` пишет карточку и дочерние данные атомарно — одна транзакция на звонок, как уже сделано в `upsertOne` (сценарий «Сбой посреди записи дочерних данных»); в транзакцию добавляются ensure справочников, `group_scores` и транскрипция. Из списка: карточка, metric_scores, tags, summaries. Из детализации: всё то же + `group_scores` + транскрипция + `detail_synced_at`. Upsert из списка **не** трогает транскрипцию и `group_scores`.

### Справочники наполняются двумя путями
1. Полная синхронизация справочников (`SyncReferenceDataUseCase`) — источник истины для атрибутов (критерии, промпты, градации, цвета, активность). Upsert с перезаписью; отсутствующие в ответе id → `is_active = false`; градации метрики заменяются целиком.
2. «Ensure» из данных звонка при записи звонка — `INSERT … ON CONFLICT DO NOTHING` по id метрики, группы, тега, значения тега, типа саммари с названием из звонка. Не перезаписывает справочник. Это позволяет держать FK со стороны звонка и не терять звонок, если метрика появилась между плановыми синхронизациями.
- Альтернатива «FK без ensure, звонок ждёт синхронизацию справочников»: звонок откладывается до суток. Отклонено.
- Альтернатива «без FK»: ломает гарантию «звонок ссылается на справочник». Отклонено.

### Справочник — текущее состояние, оценка звонка — снимок
`vocal_ai_call_metric_scores.max_score`, `metric_group_id`, `is_sum_score` остаются в оценке звонка как значения на момент оценки. Название/описание — только в справочнике.

### Схема БД (миграция `042_vocal_ai_full_call_sync.sql`)
Справочники:
- `vocal_ai_campaigns (campaign_id BIGINT PK, title, synced_at)`
- `vocal_ai_spaces (space_id BIGINT PK, campaign_id FK, title, description, created_at, is_active, synced_at)`
- `vocal_ai_projects` — существующая таблица расширяется: `space_id FK NULL`, `description`, `total_calls`, `is_checklist_active`, `connection_id`, `connection_title`, `connection_field1_title … connection_field6_title`, `connection_field_ai_title`, `min_metric_score`, `max_metric_score`, `problem_call_mode`, `problem_call_threshold NULL`, `problem_call_unit`, `is_active`, `reference_synced_at NULL` (NULL = справочники проекта не загружались). `project_id` остаётся `TEXT` (совместимость с курсором и конфигом).
- `vocal_ai_metric_groups (group_id BIGINT PK, project_id FK, name, color, is_active)`
- `vocal_ai_metrics (metric_id BIGINT PK, project_id FK, group_id FK NULL, title, description, examples, recommendations_prompt, exceptions, color, min_score, max_score, is_sum_score, is_recommendations_active, is_active, created_at)`
- `vocal_ai_metric_grades (metric_id FK, value DOUBLE, description, PK(metric_id, value))`
- `vocal_ai_tags (tag_id BIGINT PK, project_id FK, title, type, prompt, is_active, is_visible_to_manager, created_at, updated_at)`
- `vocal_ai_tag_values (tag_value_id BIGINT PK, tag_id FK, value, description, color, position, is_active)`
- `vocal_ai_summary_types (summary_type_id BIGINT PK, project_id FK NULL, title, is_active)`

Звонок:
- `vocal_ai_calls` + колонки: `manager_external_id`, `mark` (`TEXT`, GUID — миграция `043`), `space_id`, `connection_title`, `file_id`, `file_name`, `file_extension`, `file_size_kb`, `file_is_deleted`, `manager_speech_speed`, `manager_speech_part`, `client_speech_speed`, `client_speech_part` (`NUMERIC`), `emotions JSONB NULL`, `is_transcription`, `is_scored`, `transcription_failed_attempts`, `field1 … field6`, `field_ai`, `additional_fields JSONB`, `call_metadata JSONB`, `detail_synced_at NULL`, `detail_version NULL`; FK `project_id → vocal_ai_projects`. Индекс `(project_id) WHERE detail_synced_at IS NULL` для sweep, индекс по `manager_external_id`.
- `vocal_ai_call_metric_scores` пересоздаётся: `PK(call_id, metric_id)`, `metric_id FK`, `metric_group_id NULL`, `score_value`, `max_score`, `is_sum_score`, `reason`, `recommendations`, `is_exception`, `citations BIGINT[]`, `edited_by NULL`, `edited_at NULL`.
- `vocal_ai_call_group_scores (call_id FK, group_id FK, score_sum, score_sum_max, PK(call_id, group_id))`.
- `vocal_ai_call_tags` пересоздаётся: `PK(call_id, tag_value_id)`, `tag_value_id FK`.
- `vocal_ai_call_summaries` пересоздаётся: `PK(call_id, summary_type_id)`, `summary_text`.
- `vocal_ai_call_transcript_lines` + `line_id BIGINT NOT NULL UNIQUE` (id реплики VocalAI, на него ссылаются `citations`); PK `(call_id, line_index)` сохраняется.

`citations` — массив без FK (PostgreSQL не умеет FK на элементы массива); корректность проверяется в домене при сборке детализации (цитата должна ссылаться на реплику этого звонка, иначе отбрасывается с warn-логом).

### Конфигурация
- `VOCAL_AI_DETAIL_RATE_PER_SECOND` (по умолчанию 2), `VOCAL_AI_DETAIL_ATTEMPTS` / `VOCAL_AI_DETAIL_BACKOFF_MS`.
- `VOCAL_AI_REFERENCE_SYNC_CRON` (по умолчанию `0 3 * * *`, Europe/Moscow).
- `VOCAL_AI_DETAIL_SWEEP_BATCH` (по умолчанию 500).

## Risks / Trade-offs

- [VocalAI ограничивает частоту или банит учётку за поток `GET /call/{id}`] → лимит по умолчанию 2 req/s (≈ 170 тыс. в сутки — с запасом на 600/день), настраивается; перевыгрузка ~2 800 звонков ≈ 25 минут.
- [Объём транскрипций] → ~200 реплик на звонок, ~1 000 звонков в день ≈ 200 тыс. строк в день; индексы только по `call_id`. Оценка — десятки ГБ в год; партиционирование — при необходимости в отдельном change.
- [Ensure справочника создаёт запись с неполными атрибутами] → дополняется ближайшей синхронизацией справочников; признак `synced_at IS NULL` позволяет найти такие записи.
- [Курсор сдвинут, а детализация не загрузится никогда (звонок удалён в VocalAI → 404)] → 404 по детализации помечает звонок `detail_synced_at = now` с warn-логом и пустой транскрипцией, чтобы sweep не повторял его бесконечно.
- [Изменение структуры ответа API (нет публичного контракта)] → новые неизвестные поля Zod по-прежнему отбрасывает (осознанно: схема фиксирует контракт); все поля, кроме id, — `nullable().optional()`; отсутствие обязательных полей → ошибка job с понятным логом, данные не портятся.
- [ПД в новых полях: `managerId` (email), `callMetadata`, `field6` (ссылка на заказ CRM), транскрипции] → поля хранятся в той же БД с тем же доступом, что и сейчас; в логи не попадают (правило logging.md); обезличивание — задача выгрузки/аналитики.

## Migration Plan

1. Миграция `042`: новые таблицы справочников; новые колонки `vocal_ai_calls` (все `NULL`-абельны); `DROP` + `CREATE` дочерних таблиц звонка (metric_scores, tags, summaries, transcript_lines — последняя пуста); `UPDATE vocal_ai_projects SET last_synced_at = NULL, reference_synced_at = NULL`. FK `vocal_ai_calls.project_id` добавляется после вставки недостающих проектов из `vocal_ai_calls` (`INSERT … SELECT DISTINCT project_id … ON CONFLICT DO NOTHING`).
2. Деплой: при первом цикле каждого проекта — синхронизация справочников, затем backfill с `VOCAL_AI_BACKFILL_FROM_DATE` (upsert существующих звонков, постановка детализации всех).
3. Контроль: `count(*) WHERE detail_synced_at IS NULL` по проекту стремится к 0; длительность и `call_completed_at` заполнены.
4. Откат: откат кода на предыдущую версию требует отката миграции (скрипт в комментарии миграции: `DROP` новых таблиц и колонок, восстановление дочерних таблиц в формате `040`, сброс курсора) — после чего старая синхронизация перевыгрузит данные в старом формате.

## Open Questions

- Глобальны ли типы саммари для всех проектов или свои у проекта — определяется по данным после первой выгрузки; на схему не влияет (`project_id` в `vocal_ai_summary_types` допускает `NULL`).

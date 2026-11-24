## Context

После `vocal-ai-full-call-sync` в PostgreSQL лежат полная карточка звонка (`vocal_ai_calls` с `manager_external_id`, `field1..6`, длительностью), оценки метрик с цитатами, баллы групп, теги по `tag_value_id`, саммари по `summary_type_id`, транскрипции с `line_id` и справочники (проекты с правилом проблемного звонка, метрики с `min_score/max_score`, теги, типы саммари). Агентские тулы модуля `vocal-ai` (`list_calls`, `get_call`, `get_call_transcript`, `get_call_stats`) остались от первой версии — почему их недостаточно, см. proposal.md → Why.

Оргструктура в системе уже есть: модуль `auth` хранит сотрудников (`auth_user_profiles`: ФИО, `email`, `department_id`) и отделы (`auth_departments`) и публикует их через `ListEmployeesUseCase` / `ListDepartmentsUseCase` (сейчас не экспортированы). Сотрудник VocalAI связывается с сотрудником системы по `email` = `managerId` VocalAI.

Объёмы (ориентир для индексов): проект 515 — ~600 звонков в день, ~200 реплик на звонок, 16 метрик, 5–7 тегов, 3 саммари; за год на проект ≈ 220 тыс. звонков, 3,5 млн оценок метрик, 44 млн реплик.

## Goals / Non-Goals

**Goals:**
- Один вызов на типовой вопрос о разрезе; агрегация и поиск — SQL в PostgreSQL.
- Безопасная сборка SQL из фильтра агента: только whitelisted измерения/показатели и параметры.
- Предсказуемый размер ответа и предсказуемое время запроса.

**Non-Goals:**
- Предагрегаты / материализованные представления — только если замер (задача в tasks) покажет p95 > 2 c на целевом объёме.
- Ведение оргструктуры; UI-отчёты; экспорт файлов; сверка с дашбордом VocalAI.
- Семантический (векторный) поиск по звонкам.

## Decisions

### Четыре инструмента вместо четырёх старых
| Инструмент | Назначение |
|---|---|
| `vocal_ai_lookup` | Справочник: `kind` = employee \| department \| project \| metric \| metric_group \| tag \| summary_type \| field; `query`; `projectId?`; ≤ 20 записей |
| `vocal_ai_aggregate` | Фильтр + `groupBy` (≤ 2 измерения) + `measures` + `metricId?`/`tagId?` + `having[]` + `sort` + `limit` + `minCalls` → строки и итог |
| `vocal_ai_search_calls` | Фильтр + `include[]` (tags, metrics, groups, summaries) + `sort` + `limit/offset` → компактные звонки, сниппеты при текстовом запросе |
| `vocal_ai_get_call` | `callId` + `sections[]` + `transcript: { mode: full \| around_metric \| around_query, metricId?, query?, window }` |

Альтернатива «один универсальный инструмент `query` с режимами»: схема параметров разрастается, модель чаще ошибается в комбинациях. Отклонено. Альтернатива «оставить старые тулы рядом»: модель будет выбирать перебор `get_call`. Отклонено — старые тулы удаляются (**BREAKING** для промпта).

### Схема фильтра (`CallFilterInput`, zod в interface, VO `CallFilter` в domain)
```
projectIds?: string[]
employees?: string[]              // managerId или ФИО; ФИО разрешается через lookup-логику
departments?: string[]            // id или название отдела
period?: { from?: ISO, to?: ISO, by?: 'created' | 'completed' | 'scored' }   // по умолчанию created
callTypes?: string[]
durationSeconds?: { min?, max? }
scorePercent?: { min?, max? }     // total_score / max_score * 100
score?: { min?, max? }
problem?: boolean
metrics?: { metricId, scorePercent?: {min?,max?}, score?: {min?,max?}, status?: 'failed' | 'passed' | 'exception' }[]   // И между элементами
metricGroups?: { groupId, scorePercent: {min?,max?} }[]
tags?: { anyOf?: tagValueId[], allOf?: tagValueId[], noneOf?: tagValueId[] }
fields?: { field1?: string[], …, field6?: string[], fieldAi?: string[] }
hasTranscript?: boolean
text?: { query: string, in: ('summaries' | 'metric_reasons' | 'transcript')[], summaryTypeIds?: string[] }
```
Все массивы ограничены (≤ 50 значений), строки — по длине; лишние поля отклоняются (`strict`). Ошибка валидации возвращается модели читаемым текстом с подсказкой.

### Разрешение имён — отдельный шаг перед запросом
`ResolveCallFilterUseCase` превращает `CallFilterInput` в `ResolvedCallFilter` и `FilterEcho`:
- ФИО → `employeeKey` по `vocal_ai_calls` (точное совпадение без учёта регистра и ё/е, иначе по всем токенам `ILIKE`); 0 или > 1 сотрудника на одно ФИО → результат `ambiguous` с кандидатами, запрос не выполняется;
- отдел (id или название) → набор email через `OrgStructurePort`; пустая оргструктура → `org_structure_missing`;
- `metricId`, `tagValueId`, `summaryTypeId` проверяются по справочникам, их названия попадают в `FilterEcho`.

`employeeKey` = `manager_external_id`, а для звонков без него — `'name:' || lower(manager)`. Альтернатива «только ФИО»: ломается на тёзках и смене фамилии; «только managerId»: теряются звонки без email. Выбран гибрид.

### Оргструктура через публичные use cases модуля `auth`
`OrgStructurePort` (`domain/ports/org-structure.port.ts`) с методами `listDepartments()`, `employeesOf(departmentIds)` → email[] и `departmentOf(emails)` → Map. Адаптер `AuthOrgStructureAdapter` вызывает `ListDepartmentsUseCase` и `ListEmployeesUseCase` (модуль `auth` начинает их экспортировать), постранично выбирает активных и уволенных сотрудников с `email`, кэширует снимок на 5 минут. Сравнение email — в нижнем регистре.
- Альтернатива «читать `auth_*` таблицы SQL из `vocal-ai`»: нарушает границы модулей. Отклонено.
- Альтернатива «своя таблица `vocal_ai_manager_departments`»: дублирует оргструктуру, которую пользователь будет вести в системе. Отклонено.
- Для группировки по отделу снимок `email → отдел` передаётся в SQL как `unnest(${emails}::text[], ${departmentIds}::text[])` и джойнится к звонкам; сотрудники без сопоставления → `department = NULL` («без отдела»).

### SQL строится из whitelist, а не из строк агента
`SlonikCallAnalyticsRepository` (infrastructure) собирает запрос из `sql.fragment`:
- `CallFilter` → набор условий `WHERE` (каждое условие — параметризованный фрагмент; теги `allOf` — `EXISTS` на каждое значение, `noneOf` — `NOT EXISTS`, метрики — `EXISTS` с условием по баллу/статусу);
- измерение → пара (выражение ключа, выражение подписи) из словаря `DIMENSIONS`; показатель → агрегатное выражение из словаря `MEASURES`; ключи словарей — enum в zod, поэтому идентификаторы от агента в SQL не попадают;
- запрос выполняется в транзакции `READ ONLY` с `SET LOCAL statement_timeout = VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS` (по умолчанию 5000); таймаут → понятный ответ «запрос слишком тяжёлый, сузьте период или фильтр».

### Формулы показателей
- Балл звонка в % = `total_score / NULLIF(max_score, 0) * 100` (как в VocalAI: 44 из 100 → 44%).
- Проблемный = `CASE WHEN p.problem_call_mode = 'SCORE_BELOW' AND p.problem_call_unit = 'PERCENT' AND p.problem_call_threshold IS NOT NULL THEN score_pct < threshold END` — `NULL` для неподдерживаемых правил; доля проблемных = `avg(problem::int)` по звонкам с известным признаком; проекты с `NULL` перечисляются в ответе.
- Процент выполнения метрики = `(score_value - m.min_score) / NULLIF(m.max_score - m.min_score, 0) * 100` (работает и для штрафных метрик −10…0); исключения (`is_exception`) не входят в средние и считаются отдельно; «не выполнена» = `score_value < max_score` (снимок в оценке) и не исключение.
- Тег: строки по значениям выбранного `tagId` плюс «нет значения»; доля = звонки со значением / звонки группы. У тега множественного выбора сумма долей может превышать 100% — это указывается в ответе.
- Время: `date_trunc('day' | 'week' | 'month', <дата периода> AT TIME ZONE 'Europe/Moscow')`.

### Полнотекстовый поиск
Миграция `045`: генерируемые колонки `tsvector` (`to_tsvector('russian', …) STORED`) и GIN-индексы:
- `vocal_ai_call_summaries.summary_tsv`;
- `vocal_ai_call_metric_scores.reason_tsv` (`reason || ' ' || recommendations`);
- `vocal_ai_call_transcript_lines.text_tsv`.

Запрос — `websearch_to_tsquery('russian', $q)` (кавычки, `-слово`, `OR`). Сниппеты — `ts_headline` только для звонков текущей страницы, до 3 фрагментов на звонок, ≤ 160 символов. Альтернатива `ILIKE '%…%'`: без морфологии и без индекса на 44 млн реплик. Альтернатива — векторный поиск (pgvector установлен): нужны эмбеддинги всех реплик — вне scope.

### Индексы (миграция `045`)
`vocal_ai_calls (manager_external_id, call_created_at)`, `(call_completed_at)`, `(scored_at)`; `vocal_ai_call_tags (tag_value_id, call_id)`; `vocal_ai_call_metric_scores (metric_id, call_id) INCLUDE (score_value, max_score, is_exception)`; `vocal_ai_call_group_scores (group_id, call_id)`. Существующие индексы проекта и даты сохраняются.

### Бюджет ответа — в слое interface
`ToolResponseBudget` сериализует ответ компактным JSON (короткие ключи, числа округлены до 0,1), и если длина превышает `VOCAL_AI_TOOL_RESPONSE_MAX_CHARS` (по умолчанию 12 000 ≈ 3–4 тыс. токенов), отбрасывает хвостовые строки/записи целиком, выставляет `truncated: true`, `total`, `hint`. Лимиты по умолчанию: агрегация — 50 строк (максимум 500 до бюджета), поиск — 20 звонков (максимум 100), транскрипция `around_*` — окно 2, до 60 реплик, `full` — до 400 реплик с усечением.

### Промпт агента
`VOCAL_AI_AGENT_SYSTEM_PROMPT` переписывается: порядок работы «lookup → aggregate → search_calls → get_call», запрет перебора звонков ради статистики, правило «несколько сотрудников = группа, разбивка — через groupBy employee», поведение при `ambiguous` и `org_structure_missing`, напоминание про проценты и проблемные звонки. Описание capability обновляется.

## Risks / Trade-offs

- [Модель строит неверный фильтр или комбинацию измерений] → zod с enum и понятными ошибками; примеры в описании тулов; `FilterEcho` в ответе.
- [Тяжёлые запросы по транскрипциям за длинный период] → GIN-индексы, `statement_timeout`, ответ с подсказкой сузить период; замер на синтетическом объёме в tasks.
- [Сотрудники VocalAI не заведены в оргструктуре или email не совпадает с `managerId`] → «без отдела» в группировке, `lookup kind=department` показывает число сопоставленных сотрудников; в ответе группировки по отделу — счётчик несопоставленных звонков.
- [Неоднозначные ФИО раздражают] → `lookup` возвращает `managerId`, агент повторяет запрос по нему; ответ `ambiguous` содержит готовые `managerId`.
- [ПД в ответах (ФИО, телефоны клиентов, тексты)] → номера клиентов не возвращаются ни одним инструментом аналитики; ФИО сотрудников и тексты — как сейчас, внутри того же доступа агента.
- [`ts_headline` дорог] → только для страницы результатов; лимит фрагментов.

## Migration Plan

1. Миграция `045_vocal_ai_speech_analytics_indexes.sql`: генерируемые `tsvector`-колонки и индексы (`CREATE INDEX` без `CONCURRENTLY` — миграции идут в транзакции; на текущих объёмах секунды; для больших таблиц в комментарии миграции — ручной вариант с `CONCURRENTLY`). Откат: `DROP INDEX`, `DROP COLUMN … _tsv`.
2. `auth.module.ts` экспортирует `ListEmployeesUseCase` и `ListDepartmentsUseCase`.
3. Новые тулы заменяют старые в `VocalAiAgentCapability` одним деплоем; старые use cases `ListCallsUseCase` / `GetCallStatsUseCase` удаляются, `GetCallDetailUseCase` / `GetCallTranscriptUseCase` переиспользуются в `GetCallSectionsUseCase` или удаляются, если полностью поглощены.
4. Откат — предыдущая версия кода; миграция `045` совместима со старым кодом (только колонки и индексы).

## Open Questions

- Добавлять ли в оргструктуру сотрудников VocalAI, которых нет среди пользователей системы (менеджеры без доступа к порталу), — решение пользователя при наполнении оргструктуры; на дизайн не влияет: адаптер читает всех сотрудников с `email`, в том числе неактивных.
- Перед архивом change, если `vocal-ai-full-call-sync` уже заархивирован, добавить в дельту `vocal-ai-agent-tools` удаление требования «Транскрипция звонка из локального хранилища» (его поглощает «Карточка звонка по разделам»).

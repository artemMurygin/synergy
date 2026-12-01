<!--
  architecture.md и ui-design.md не создаются: решение пользователя (новых сущностей, сервисов и UI нет).
  Имена и пути берутся из design.md и текста задач, поэтому `arch: —`.
  Пути в задачах — относительно backend/src/modules/vocal-ai. Данные в тестах только синтетические.
-->

## 1. backend: карточка звонка без расшифровки
> track: backend
> depends: —
> specs: vocal-ai-agent-tools → «Расшифровка и контакт клиента не передаются модели»; vocal-ai-speech-analytics → «Карточка звонка по разделам»
> arch: —
> files: backend/src/modules/vocal-ai/domain/analytics/call-sections-spec.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/search-and-sections-spec.spec.ts; backend/src/modules/vocal-ai/domain/analytics/analytics-results.ts; backend/src/modules/vocal-ai/application/analytics/**; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sections.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-sections.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-transcript.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-transcript.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/slonik-call-analytics.repository.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-performance.bench.ts; backend/src/modules/vocal-ai/interface/agent/analytics-tool-schemas.ts; backend/src/modules/vocal-ai/interface/agent/analytics-tool-schemas.spec.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.spec.ts; backend/src/modules/vocal-ai/vocal-ai.analytics.integration.spec.ts
> frames: —

- [x] 1.1 TDD (design.md → D1): раздел `transcript` и объект `transcript` (`mode`, `metricId`, `query`, `window`) удалены из `CallSectionsSpec` и `GetCallInput`; `vocal_ai_get_call` с `sections: ["transcript"]` или с параметром `transcript` возвращает ошибку входа с перечнем доступных разделов и не вызывает use case. Удалить `TranscriptSpec`, `TranscriptSection`, `CallSections.transcript`, `TRANSCRIPT_*`, файл `analytics-transcript.query.ts` со спекой и все их использования (запрос карточки, тул, замер `around_query` в bench, шаг `around_metric` сквозного сценария). Фильтр `hasTranscript`, поиск `text.in: transcript`, репозиторий расшифровок и синхронизацию не трогать. Тесты: `domain/analytics/search-and-sections-spec.spec.ts`, `interface/agent/analytics-tool-schemas.spec.ts`, `interface/agent/vocal-ai-tools.spec.ts`. Готово, когда тесты green, typecheck проходит и `grep -rn "getTranscriptFragment\|TranscriptSpec\|TranscriptSection" src/modules/vocal-ai` пуст
- [x] 1.2 TDD (design.md → D4): `getSections` всегда возвращает `projectId` и `spaceId: string | null` звонка (`COALESCE(p.space_id, c.space_id)`) вне разделов, при любом наборе разделов; пространство проекта важнее пространства звонка; нет обоих → `null`. Тесты: `infrastructure/persistence/analytics/analytics-sections.query.spec.ts` (тестовая БД). Реализация: `infrastructure/persistence/analytics/analytics-sections.query.ts`, `domain/analytics/analytics-results.ts`. Готово, когда тесты green с `PROGRAMS_ETL_TEST_ADMIN_URL` и typecheck проходит

## 2. backend: поиск звонков без текста реплик
> track: backend
> depends: 1
> specs: vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Полнотекстовый поиск»; vocal-ai-agent-tools → «Расшифровка и контакт клиента не передаются модели»
> arch: —
> files: backend/src/modules/vocal-ai/domain/analytics/analytics-results.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-snippets.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-snippets.query.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-search.query.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-search.query.spec.ts
> frames: —

- [x] 2.1 TDD (design.md → D2): `SnippetSource` = `summary | metric_reason`; `loadSnippets` не выбирает реплики ни при каком `text.in`; если `text.in` содержит `transcript`, у каждого звонка страницы есть `transcriptMatch: boolean`, посчитанный одним запросом `EXISTS` на страницу (без N+1) по `text_tsv`, иначе поля нет; совпадение только в саммари при поиске по обоим источникам → сниппет саммари и `transcriptMatch: false`; поиск только по расшифровке → `snippets` нет. Тесты: `analytics-snippets.query.spec.ts`, `analytics-search.query.spec.ts` (тестовая БД). Реализация: `analytics-snippets.query.ts`, `analytics-search.query.ts`, `domain/analytics/analytics-results.ts`. Готово, когда тесты green с `PROGRAMS_ETL_TEST_ADMIN_URL` и typecheck проходит
- [x] 2.2 TDD (design.md → D4): каждый найденный звонок содержит `spaceId: string | null` по тому же правилу `COALESCE(p.space_id, c.space_id)`; поле необязательным `include` не управляется. Тесты: `analytics-search.query.spec.ts`. Реализация: `analytics-search.query.ts`, `domain/analytics/analytics-results.ts`. Готово, когда тесты green и typecheck проходит

## 3. backend: запрет поиска по номеру телефона
> track: backend
> depends: —
> specs: vocal-ai-speech-analytics → «Полнотекстовый поиск»
> arch: —
> files: backend/src/modules/vocal-ai/domain/analytics/call-filter.value-object.ts; backend/src/modules/vocal-ai/domain/analytics/call-filter.value-object.spec.ts; backend/src/modules/vocal-ai/application/analytics/resolve-call-filter.use-case.spec.ts
> frames: —

- [x] 3.1 TDD (design.md → D3): `CallFilter.create` отклоняет `text.query` с последовательностью от 7 цифр (между цифрами допускаются пробелы, дефисы, точки, скобки, кавычки) ошибкой `ArgumentInvalidError` «поиск по номеру телефона не поддерживается», текст ошибки не содержит введённого значения. Отклоняются `+7 (900) 000-00-00`, `8.900.000.00.00`, `"900" "0000000"`, `9000000`. Проходят `рассрочка`, `150 000`, `2026-11-01`, `01.11.2026`, `с 01.11.2026 по 30.11.2026`; дата вместе с номером отклоняется. Значения `fields` не проверяются. Тесты: `domain/analytics/call-filter.value-object.spec.ts`; в `resolve-call-filter.use-case.spec.ts` — отказ без обращения к порту звонков. Реализация: `domain/analytics/call-filter.value-object.ts`. Готово, когда тесты green и typecheck проходит

## 4. backend: ссылка на звонок, описания и промпт агента
> track: backend
> depends: 1, 2, 3
> specs: vocal-ai-agent-tools → «Ссылка на звонок в VocalAI»; vocal-ai-agent-tools → «Ответ агента на запрос разговора или номера клиента»; vocal-ai-agent-tools → «Изоляция инструментов агента от внешнего API»; vocal-ai-speech-analytics → «Поиск звонков с выбором полей»; vocal-ai-speech-analytics → «Карточка звонка по разделам»
> arch: —
> files: backend/src/modules/vocal-ai/interface/agent/call-url.ts; backend/src/modules/vocal-ai/interface/agent/call-url.spec.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.spec.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-agent.capability.spec.ts; backend/src/modules/vocal-ai/vocal-ai.module.ts
> frames: —

- [x] 4.1 TDD (design.md → D4): `buildCallUrl(baseUrl, spaceId, projectId, callId)` → `<baseUrl>/space/{spaceId}/project/{projectId}/calls/{callId}`; завершающий `/` базового адреса убирается, сегменты кодируются, `spaceId === null` → `null`. Тесты: `interface/agent/call-url.spec.ts`. Реализация: `interface/agent/call-url.ts`. Готово, когда тесты green и typecheck проходит
- [x] 4.2 TDD: в `VocalAiToolsDeps` добавлен `webBaseUrl` (в модуле — `settings.baseUrl`); `vocal_ai_search_calls` отдаёт `callUrl` у каждого звонка (в том числе `null`) и `transcriptMatch`, когда он есть; `vocal_ai_get_call` отдаёт `callUrl` рядом с `callId` при любых разделах, в том числе в усечённом по бюджету ответе; `spaceId` отдельным полем модели не передаётся; `vocal_ai_search_calls` и `vocal_ai_aggregate` с номером телефона в `text.query` возвращают `error` без `total`, `totals` и самого номера. Тесты: `interface/agent/vocal-ai-tools.spec.ts`. Реализация: `interface/agent/vocal-ai-tools.ts`, `vocal-ai.module.ts`. Готово, когда тесты green и typecheck проходит
- [x] 4.3 TDD (design.md → D5): описания четырёх инструментов, описание capability и `VOCAL_AI_AGENT_SYSTEM_PROMPT` не обещают транскрипцию как данные; описание поиска объясняет `callUrl` и `transcriptMatch` (признак без текста); промпт предписывает на просьбу показать расшифровку, запись или номер клиента сказать, что данные недоступны, дать `callUrl` и предупредить о доступе к проекту в VocalAI, при `callUrl: null` назвать id звонка, не выдавать саммари и обоснования за дословную расшифровку. Тесты: `interface/agent/vocal-ai-agent.capability.spec.ts`, `interface/agent/vocal-ai-tools.spec.ts`. Реализация: `interface/agent/vocal-ai-agent.capability.ts`, `interface/agent/vocal-ai-tools.ts`. Готово, когда тесты green и typecheck проходит

## 5. Интеграционная проверка
> track: integration
> depends: 1, 2, 3, 4
> specs: vocal-ai-agent-tools → «Расшифровка и контакт клиента не передаются модели»; vocal-ai-agent-tools → «Ссылка на звонок в VocalAI»; vocal-ai-speech-analytics → «Поиск звонков с выбором полей»
> arch: —
> files: backend/src/modules/vocal-ai/vocal-ai.data-privacy.integration.spec.ts; backend/src/modules/vocal-ai/vocal-ai.analytics.integration.spec.ts; backend/src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-test-db.ts
> frames: —

- [x] 5.1 Сквозной тест утечки на тестовой БД (design.md → D6), `vocal-ai.data-privacy.integration.spec.ts`: синтетический звонок с уникальными метками в `client`, `speaker_name` и тексте реплик; через `createVocalAiTools` вызываются все четыре инструмента — lookup по каждому `kind`, aggregate по каждому измерению, search со всеми `include` и поиском по каждому источнику и всем сразу, get_call со всеми разделами; ни одна метка не встречается ни в одном ответе; поиск по слову из реплики находит звонок с `transcriptMatch: true` и `callUrl`. Запрос поиска не должен содержать саму метку. Пропускается без `PROGRAMS_ETL_TEST_ADMIN_URL`, иначе обязателен green. Проверить, что тест ловит утечку: временно вернуть текст реплики в ответ и приложить red
- [x] 5.2 Обновить сквозной сценарий `vocal-ai.analytics.integration.spec.ts`: поиск по расшифровке даёт `transcriptMatch` и `callUrl` вместо фрагмента реплики, get_call — `callUrl`. Готово, когда тест green с `PROGRAMS_ETL_TEST_ADMIN_URL`
- [x] 5.3 Прогнать `npx vitest run src/modules/vocal-ai` с `PROGRAMS_ETL_TEST_ADMIN_URL` (backend/CLAUDE.md → «Тесты») → `npm run typecheck` → `npm run lint` → полный `npm test` один раз; всё green. Чужие падения перечислить отдельно

## 6. Code review
> track: review
> depends: 1, 2, 3, 4, 5

- [ ] 6.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 6.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

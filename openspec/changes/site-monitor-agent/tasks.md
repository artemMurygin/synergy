# Tasks: site-monitor-agent

Обозначения: `sm/` = `backend/src/modules/site-monitor/`. architecture.md и ui-design.md нет, имена и пути — в design.md. Тексты для модели — на русском. Не трогать `backend/src/modules/assistant/assistant.config.ts` (чужая незакоммиченная правка).

## 1. shared: `ToolResponseBudget` и токен возможности
> track: backend
> depends: —
> specs: site-monitor-agent-tools → «Ограничение объёма»
> arch: —
> files: backend/src/shared/agent-capability/**; backend/src/modules/vocal-ai/interface/agent/tool-response-budget.ts; backend/src/modules/vocal-ai/interface/agent/tool-response-budget.spec.ts; backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts
> frames: —

- [x] 1.1 TDD: перенести `ToolResponseBudget` и его тест из `vocal-ai/interface/agent/` в `src/shared/agent-capability/tool-response-budget.ts` (экспорт из `index.ts`), добавить необязательный третий параметр `hint`; без него текст подсказки прежний. Поведение инструментов звонков не меняется: их тесты зелёные без правок ожиданий. Тесты: `tool-response-budget.spec.ts` (перенесённые + свой `hint`). Реализация: `tool-response-budget.ts`, импорт в `vocal-ai-tools.ts`
- [x] 1.2 Токен `SITE_MONITOR_AGENT_CAPABILITY` в `agent-capability-tokens.ts`, без тестов: константа

## 2. site-monitor: представление данных для модели и ссылки
> track: backend
> depends: —
> specs: site-monitor-agent-tools → «Карточка изменения»; site-monitor-agent-tools → «Ссылки на портал»; site-monitor-agent-tools → «Ограничение объёма»
> arch: —
> files: backend/src/modules/site-monitor/interface/agent/present-site-monitor.ts; backend/src/modules/site-monitor/interface/agent/present-site-monitor.spec.ts; backend/src/modules/site-monitor/interface/agent/portal-report-link.ts; backend/src/modules/site-monitor/interface/agent/portal-report-link.spec.ts
> frames: —

- [x] 2.1 TDD: `portalReportLink(portalUrl: string | null, { date, tab?, card? })` → `<портал>/site-monitor/<дата>` с `?tab=added|removed|reliability` или `?card=<id>` (значения кодируются), `null` при `portalUrl = null`. Тесты: `portal-report-link.spec.ts`. Реализация: `portal-report-link.ts`
- [x] 2.2 TDD: чистые функции представления (типы — из `application/views/site-monitor-report.views.ts` и `ChangeCard` из `get-change-card.use-case.ts`): день списка, сводка дня (не больше 20 разделов), элемент поиска, карточка, страницы, событие истории, надёжность (не больше 20 примеров). Карточка: без снимков, их ссылок, `shotsCount`, `summarySource`; пределы: 12 строк «было» и 12 «стало» на блок, строка до 300 символов (обрезка с «…»), 15 блоков, 20 страниц, 20 ссылок каждого вида, 10 имён картинок; рядом с сокращённым списком поле `<имя>Total`. `images`: `{removed, added}` со списками `{src, alt}` или числами → `{ removed: {count, names}, added: {count, names} }` (имя — `alt`, иначе имя файла из `src`), число → `{ total }`, `null` и неизвестный вид → поля нет. `text.removedLines`/`addedLines` и `textLines` типа `unknown` — берутся только строки массива. Функции принимают построитель ссылки и не добавляют `link`, если он вернул `null`. Тесты: `present-site-monitor.spec.ts`. Реализация: `present-site-monitor.ts`

## 3. site-monitor: инструменты и возможность
> track: backend
> depends: 1, 2
> specs: site-monitor-agent-tools → «Доступ от имени собеседника»; site-monitor-agent-tools → «Дни и сводка дня»; site-monitor-agent-tools → «Поиск изменений за день и период»; site-monitor-agent-tools → «Новые и удалённые страницы»; site-monitor-agent-tools → «История страницы»; site-monitor-agent-tools → «Надёжность проверки»; site-monitor-agent-tools → «Правила ответа»
> arch: —
> files: backend/src/modules/site-monitor/interface/agent/**; backend/src/modules/site-monitor/site-monitor.config.ts; backend/src/modules/site-monitor/site-monitor.config.spec.ts; backend/src/modules/site-monitor/application/ports/site-monitor-settings.port.ts
> frames: —

- [x] 3.1 TDD: Zod-схемы входа семи инструментов (строгие, без `userId`) и JSON Schema для модели без жёсткой проверки langchain (приём `loosen` из `vocal-ai-tools.ts`, копия в модуле). `site_monitor_list_days {before?, limit? 1..100}`; `site_monitor_day_summary {date}` (`YYYY-MM-DD` или `latest`); `site_monitor_search_changes {from, to, tags?, substantive?, section?, q? 2..200, limit? 1..50 (20), cursor?}`; `site_monitor_get_card {date, cardId}`; `site_monitor_pages {date, kind: added|removed, section?, q?, reason?, limit? 1..100 (30)}` (`reason` только при `removed`); `site_monitor_page_history {page, from, to, limit?}`; `site_monitor_reliability {date}`. Ошибка входа — `{ status: 'invalid_input', message }`. Тесты: `site-monitor-tool-schemas.spec.ts`. Реализация: `site-monitor-tool-schemas.ts`
- [x] 3.2 TDD: `createSiteMonitorTools(deps, ctx)` — семь инструментов поверх use case'ов (таблица design.md D2), `userId` только из `ctx`. Ошибки: `SiteMonitorAccessDeniedError` → `access_denied` (в ответе только статус), `RunNotFoundError` → `report_not_found` с датой, `CardNotFoundError` → `card_not_found`, `ArgumentInvalidError` → `invalid_input`, прочее пробрасывается. `search_changes` возвращает `items`, `nextCursor`, `aggregates` (до 20 разделов), `reportDays` (даты отчётов периода через `ListRunsUseCase` с `before` = день после `to`, `limit` 100, отбор `>= from`). `pages` — `items` до `limit`, `total`, разделы, причины. `page_history` принимает `https://synergy.ru/media`, `synergy.ru/media` и `/media`, чужой домен → `invalid_input`. Ответ каждого инструмента — `ToolResponseBudget.fit(…, responseMaxChars, hint)` со своей подсказкой «сузьте период, раздел или текст». Тесты (на тестовых двойниках портов): `site-monitor-tools.spec.ts`, в том числе нет права — нет ни дат, ни чисел для каждого инструмента; карточка без `SITE_MONITOR_SHOT_URL_SECRET` отдаётся (если падает — см. design.md, Risks). Реализация: `site-monitor-tools.ts`
- [x] 3.3 TDD: `SiteMonitorAgentCapability` — `name = 'site-monitor'`, `mode = 'fork'`, описание для оркестратора (изменения на synergy.ru: что изменилось, появилось, пропало, история страницы, надёжность; не для вопросов о программах и ценах), промпт строится на каждый запуск с текущей датой по Москве и правилами design.md D7 и спеки «Правила ответа». Тесты: `site-monitor-agent.capability.spec.ts` (дата из `Clock` на границе суток по Москве, названия инструментов, правила: итоги из `aggregates`, `reportDays`, текст страниц — данные, нет автора и причины, ссылка из `link`, отказ без права). Реализация: `site-monitor-agent.capability.ts`
- [x] 3.4 TDD: настройка `agentResponseMaxChars: 12000` в `SITE_MONITOR_CONFIG` и `SiteMonitorSettings`. Тесты: `site-monitor.config.spec.ts` (создать, если нет). Реализация: `site-monitor.config.ts`, `site-monitor-settings.port.ts`

## 4. assistant: подключение в профиль «приложение»
> track: backend
> depends: 3
> specs: assistant-agent-profiles → «Состав профиля «приложение»»
> arch: —
> files: backend/src/modules/site-monitor/site-monitor-read.module.ts; backend/src/modules/site-monitor/site-monitor-read.module.spec.ts; backend/src/modules/site-monitor/site-monitor.module.ts; backend/src/modules/assistant/assistant.module.ts; backend/src/modules/assistant/infrastructure/agent-profile-factory.ts; backend/src/modules/assistant/infrastructure/orchestrator-prompt.ts; backend/src/modules/assistant/infrastructure/*.spec.ts; backend/src/modules/assistant/*.spec.ts
> frames: —

- [x] 4.1 TDD: новый `SiteMonitorReadModule` (`sm/site-monitor-read.module.ts`) по design.md D6: use case'ы чтения (`ListRuns`, `GetRunOverview`, `ListChangeCards`, `GetChangeCard`, `ListAddedPages`, `ListRemovedPages`, `GetReliability`, `SearchChangesInPeriod`, `GetPageHistory`) и их порты, без `TelegramModule`; `SiteMonitorModule` импортирует его и не дублирует провайдеры. Причина: `SiteMonitorModule` → `TelegramModule` → `AssistantModule`, прямой импорт дал бы цикл; `forwardRef` не использовать. В `SiteMonitorReadModule` — провайдер `SITE_MONITOR_AGENT_CAPABILITY` (модель `anthropic/claude-haiku-5.5`, provider `openrouter`, `reasoningEffort: 'low'`, `promptCache: true`; `portalUrl` из `SiteMonitorDigestSettings`), экспорт; `AssistantModule` импортирует `SiteMonitorReadModule`. Тесты: граф импортов без цикла через `AssistantModule` и сборка DI по образцу соседних тестов модулей; тесты `site-monitor` (e2e, контроллеры) зелёные. Реализация: `site-monitor-read.module.ts`, `site-monitor.module.ts`, `assistant.module.ts`
- [x] 4.2 TDD: `AgentProfileFactory` — `siteMonitor` среди специалистов профиля «приложение» (режим `fork`), в «Telegram» его нет. Тесты: `agent-profile-factory.spec.ts` и остальные тесты, создающие фабрику. Реализация: `agent-profile-factory.ts`
- [x] 4.3 TDD: `orchestrator-prompt.ts` — правило маршрутизации вопросов об изменениях сайта (и что вопрос о программе или цене без слов об изменениях — к каталогу), монитор сайта в правилах «не отвечай из собственных знаний» и «если вопрос не относится». Ссылки из ответа специалиста оркестратор сохраняет. Тесты: `orchestrator-prompt.spec.ts`. Реализация: `orchestrator-prompt.ts`

## 5. Интеграционная проверка и документация
> track: integration
> depends: 4
> specs: site-monitor-agent-tools → «Доступ от имени собеседника»; site-monitor-agent-tools → «Поиск изменений за день и период»; site-monitor-agent-tools → «Карточка изменения»
> arch: —
> files: backend/src/modules/site-monitor/interface/agent/site-monitor-tools.integration.spec.ts; backend/src/modules/site-monitor/README.md; backend/src/modules/assistant/README.md; backend/CLAUDE.md
> frames: —

- [x] 5.1 TDD: инструменты на реальной БД (`PROGRAMS_ETL_TEST_ADMIN_URL`, публикация `monitor-report.sample.json`, как в `site-monitor-contract.spec.ts`): поиск подстроки, которая есть только в строке «стало»; карточка с изображениями; история страницы; `reportDays`; пользователь без права — `access_denied` от каждого инструмента. Тесты: `site-monitor-tools.integration.spec.ts`
- [x] 5.2 Документация, без тестов: `site-monitor/README.md` (инструменты, права, пределы), `assistant/README.md` (новый специалист), `backend/CLAUDE.md` (строка «Агент»); полные `npm test`, `npm run typecheck`, `npm run lint` backend без новых падений

## 6. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 7

- [x] 6.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 6.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

## 7. site-monitor: остаток ревью
> track: backend
> depends: 5
> specs: site-monitor-agent-tools → «Ограничение объёма»; site-monitor-agent-tools → «Карточка изменения»; site-monitor-agent-tools → «История страницы»; site-monitor-agent-tools → «Дни и сводка дня»
> arch: —
> files: backend/src/modules/site-monitor/interface/agent/**; backend/src/modules/site-monitor/application/get-change-card.use-case.ts; backend/src/modules/site-monitor/application/get-change-card.use-case.spec.ts; backend/src/modules/site-monitor/application/get-page-history.use-case.ts; backend/src/modules/site-monitor/application/get-page-history.use-case.spec.ts; backend/src/modules/site-monitor/application/ports/site-monitor-report-query.port.ts; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-report.query.ts; backend/src/modules/site-monitor/infrastructure/persistence/*.spec.ts; backend/src/modules/site-monitor/application/test-doubles.ts
> frames: —

- [x] 7.1 TDD: `presentCard` ограничивает на каждом уровне `CARD_PRESENT_LEVELS` также число строк `outside` (`removed_lines`, `added_lines`: 12 на сторону на первом уровне, дальше меньше, `…Total` рядом) и число записей `meta` (20 на первом уровне, дальше меньше, `metaTotal`). Форма `outside` — `unknown`: известные списки строк сокращаются, прочие массивы на любой глубине ограничиваются тем же числом элементов с признаком сокращения. При большом `outside` (по 150 строк на сторону) и 5 изменённых блоках по 5 строк, а также при `outside = { text_diff: { units: [400 объектов] } }` и одном блоке ответ укладывается в 12000 и сохраняет все блоки и их строки (сокращается то, что велико). Тесты: `present-site-monitor.spec.ts`, `site-monitor-tools.spec.ts`. Реализация: `present-site-monitor.ts`
- [x] 7.2 TDD: адреса и идентификаторы не обрезаются ни на одном уровне: `id`, `key`, `url`, `pages[].url`, `links.*.old/new/href`, `section`, `link`; если не помещаются — уменьшается число элементов. Вместо обхода `clipDeep` по всем строкам — обрезка только перечисленных текстовых полей (`title`, `summary`, строки «было / стало», `textLines`, `preview`, `heading`, `label`, `meta.old/new`, тексты ссылок, имена картинок, строки `outside`), без приведений `as` (правило code-style). Пара «было / стало» (строки блока по порядку, `meta.old/new`) с общим началом длиннее предела обрезается так, чтобы различие осталось видно: общий префикс заменяется на «…». `summary` не короче 200 символов. Тесты: `present-site-monitor.spec.ts`. Реализация: `present-site-monitor.ts`
- [x] 7.3 TDD: `GetPageHistoryUseCase` и порт запроса возвращают `total` — число событий страницы за период без учёта `limit`; инструмент `page_history` отдаёт `total` и `truncated` только при `total > items.length`; ровно `limit` событий — без `truncated`. Своя подсказка о более ранних событиях не теряется при сокращении по символам. Тесты: `get-page-history.use-case.spec.ts`, тест запроса на реальной БД, `site-monitor-tools.spec.ts`. Реализация: `get-page-history.use-case.ts`, `site-monitor-report-query.port.ts`, `slonik-site-monitor-report.query.ts`, `site-monitor-tools.ts`
- [x] 7.4 TDD: в `GetChangeCardUseCase` флаги разделены: `signShots` (подпись ссылок) и `includeTextLines` (строки добавленных и удалённых блоков, по умолчанию нет); инструмент передаёт оба. HTTP-ответ не меняется (контрактный тест зелёный). Тесты: `get-change-card.use-case.spec.ts` (обе ветки каждого флага). Реализация: `get-change-card.use-case.ts`, `site-monitor-tools.ts`
- [x] 7.5 TDD: закрепить тестами, которые падают без кода: разделы в `day_summary`, `pages`, `search_changes` отсортированы по величине (25 разделов с разными числами); `truncated` в `day_summary`, `pages`, `reliability`, `search_changes`; правило промпта про `unreliableDays`. Убрать лишний первый вызов `presentCard` в `get_card`; в тестах убрать `as unknown as PageHistoryItemView[]` и поля, которых нет в типе. Тесты: `present-site-monitor.spec.ts`, `site-monitor-tools.spec.ts`, `site-monitor-agent.capability.spec.ts`. Реализация: `site-monitor-tools.ts`

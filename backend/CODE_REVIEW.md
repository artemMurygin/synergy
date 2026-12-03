# Code review бэкенда

Находки ревью по модулям. Важность: **высокая** — баг или нарушение границ, **средняя** — расхождение с принятым подходом, **низкая** — косметика.

## assistant

### A1. Ошибки модуля не встроены в глобальный фильтр — ручной маппинг в контроллерах

- **Важность:** средняя
- **Где:** `src/modules/assistant/interface/http/threads.controller.ts` (`mapError`, `try/catch` в обработчиках), `src/modules/assistant/interface/http/agent.controller.ts` (цепочка `instanceof` в `run`)
- **Суть:** почти все ошибки домена и application наследуют обычный `Error`, а не `BaseError`: `ChatSessionNotFoundError`, `InvalidChatTitleError`, `MessageNotFoundError`, `MessageNotRewindableError`, `RunConflictError`, `InvalidQuestionError`, `InvalidRunInputError`, `InvalidChatMessageError`, `InvalidMessageAttachmentError`, ошибки `org-structure.errors.ts`, `UnknownClientError`. Глобальный `HttpExceptionFilter` (`src/shared/http/http-exception.filter.ts`) превращает такие ошибки в 500, поэтому контроллеры переводят их в `HttpException` вручную. У модуля нет `assistant-error-status.ts`, хотя в `tasks`, `portal`, `auth`, `files`, `site-monitor` и других модулях коды зарегистрированы через `registerErrorStatuses`.
- **Непоследовательность внутри модуля:** `ChatAttachmentNotFoundError`, `ChatAttachmentExpiredError` и `RunInProgressError` уже наследуют `BaseError`, но ошибки вложений всё равно ловятся вручную в `agent.controller.ts` (свои `message`/`code`: `FILE_NOT_FOUND`, `FILE_GONE`).
- **Что сделать:**
  1. Перевести ошибки на `BaseError` с `code`; где подходит — наследовать `NotFoundError`, `ConflictError`, `ArgumentInvalidError`.
  2. Нестандартные статусы (422 `MESSAGE_NOT_EDITABLE`, 410 `FILE_GONE`) зарегистрировать в `assistant/interface/assistant-error-status.ts`.
  3. Удалить `mapError` и `try/catch` из контроллеров.
- **Риск:** меняется тело ответа (`error` станет кодом, а не именем исключения, тексты сообщений). Сверить с клиентами CC/MH и контрактными тестами.

### A2. Запросы через `sql.unsafe`: результат типа `any`, валидация держится на ручном `parse`

- **Важность:** низкая для `assistant`, средняя для проекта в целом (см. «Общее» → G1)
- **Где:** `src/modules/assistant/infrastructure/chat-session-repository.ts` (все запросы), по проекту ~330 вызовов `sql.unsafe` против ~87 `sql.type(...)`
- **Суть:** `sql.unsafe` = `sql.type(z.any())`: строка результата имеет тип `any`, схема не задана. Документация Slonik прямо говорит: для разработки, в production использовать `sql.type`, `sql.typeAlias` или `sql.fragment`. К SQL-инъекциям «unsafe» отношения не имеет: значения `${...}` по-прежнему уходят как параметры.
- **Почему в `assistant` риск мал:** каждая строка сразу проходит Zod-схему вручную (`toSession` → `sessionRow.parse(raw)`), то есть проверка есть, просто вне запроса. Проблема в том, что это держится на дисциплине: забытый `parse` молча даст `any` дальше по коду.
- **Что сделать:** `sql.type(sessionRow)` вместо `sql.unsafe` + ручного `parse` — но это имеет смысл только вместе с G1.

### A3. Проверка владельца данных: четыре разных способа, нет единого слоя

- **Важность:** средняя
- **Где:** `src/modules/assistant/infrastructure/chat-session-repository.ts` — `requireOwned` (`:447`) и его вызов в `listMessages` (`:207`), `rewindPointOf` (`:419`), `appendUserMessage`, `withAttachments` (`:394`); `application/start-agent-run.use-case.ts` (`files.findOwned`)
- **Суть:** правило «пользователь работает только со своими чатами и файлами» реализовано в разных слоях и разными способами:

  | Где | Как проверяется владелец |
  |---|---|
  | `listMessages` | отдельный запрос `requireOwned`, дальше выборки сообщений и вложений фильтруют только по `session_id` — безопасность держится на том, что `requireOwned` вызван первым |
  | `rewindPointOf` | `JOIN chat_session s ... AND s.owner_id = ${ownerId}` прямо в запросе |
  | `appendUserMessage` | `INSERT ... SELECT FROM chat_session WHERE owner_id = ...`: в чужой чат строка не вставится |
  | вложения (`withAttachments`) | в use case через `AttachmentFilesPort.findOwned` до записи; репозиторий вставляет `fileIds` без проверки |

- **Следствие:** проверка вложений правильная по слоям (application), но держится только на вызывающем коде. Новый вызов `appendUserMessage`/`replaceFrom` с файлами без предварительного `findOwned` позволит прикрепить к сообщению чужой файл — репозиторий это не остановит.
- **Что сделать:** выбрать один подход и применить везде. Предпочтительно: владельца чата и файлов проверяет application (use case загружает `ChatSession` и файлы через порты, правило — в application/домене), репозиторий отдаёт и пишет данные по уже проверенным id. Альтернатива — условие `owner_id` в каждом запросе, читающем или пишущем данные чата (тогда и вставка вложений должна джойнить `stored_file` по владельцу), а `requireOwned` убрать.

### A4. `listMessages`: три чтения без транзакции

- **Важность:** низкая
- **Где:** `chat-session-repository.ts`, `listMessages` (`:207`)
- **Суть:** проверка владельца, выборка сообщений и выборка вложений — три отдельных запроса вне транзакции. Если между ними чат удалят или в него допишут сообщение с файлами, ответ может быть несогласованным (вложение без сообщения, история уже удалённого чата). На практике редко.
- **Что сделать:** выполнить три чтения в одной транзакции (`REPEATABLE READ` или хотя бы один снимок через `transaction`), либо объединить сообщения и вложения в один запрос.

### A5. Проверка формата `messageId` в репозитории вместо входной валидации

- **Важность:** низкая
- **Где:** `chat-session-repository.ts:426` — `if (!/^\d{1,15}$/.test(messageId)) throw new MessageNotFoundError(messageId);`; источник значения — `forwardedProps.replaceFromMessageId` в `agent.controller.ts`
- **Суть:** id сообщения (`chat_message.id BIGSERIAL`) приходит от клиента строкой. Регулярка пропускает только 1–15 цифр: это защищает от 500 на `Number('abc')`/касте в `bigint` и гарантирует, что `Number(messageId)` не потеряет точность (`Number.MAX_SAFE_INTEGER` — 16 цифр). Но это валидация входа, и живёт она в инфраструктуре: репозиторий принимает сырую строку. Кроме того, мусорный формат даёт 404 вместо 400, а регулярка и ограничение в 15 цифр — магические значения.
- **Что сделать:** проверять формат в Zod-схеме контроллера (`replaceFromMessageId: z.string().regex(...)`, см. A6 — валидация только Zod); репозиторий принимает уже проверенный id.

### A6. Валидация входа вне Zod: ручные проверки формата и схемы прямо в контроллерах

- **Важность:** средняя
- **Правило:** вся валидация входных данных — только Zod-схемами в `interface/http/*.schemas.ts`, подключёнными через `ZodValidationPipe` в декораторе параметра; ручной `safeParse` в контроллере запрещён (`.claude/rules/code-style.md`, раздел «Контроллеры»).
- **Где и что:**
  - Модуль не использует общий `ZodValidationPipe` (`src/shared/http/zod-validation.pipe.ts`), которым пользуются `auth`, `tasks`, `portal`, `notifications`, `site-monitor`, `telegram`, `transcription/meeting`. Вместо этого `@Body() body: unknown` + ручной `safeParse` и `BadRequestException`: `agent.controller.ts:128`, `threads.controller.ts:86`, `:159`. То же вне модуля — `essay-check/interface/http/essay-check.controller.ts:52`.
  - В `agent.controller.ts` производные значения считаются в контроллере вручную: `userMessageText`, `lastUserQuestion`, правило «только файлы → пустой вопрос», после чего общий `BadRequestException` с одним текстом на любые ошибки тела.
  - `interface/http/chat-session-id.ts` — `assertChatSessionIdFormat`: регулярка UUID вручную, вызывается в `agent.controller.ts:141` и в четырёх обработчиках `threads.controller.ts` (`:128`, `:161`, `:185`, `:210`). При этом в той же `runInputSchema` `fileIds` уже проверяются `z.array(z.uuid())`, а `threadId` — просто `z.string()`.
  - `assertChatSessionIdFormat` проверяет `id.trim()`, а дальше в use case и SQL уходит исходная строка с пробелами — проверка и значение расходятся.
  - Неверный формат id отдаётся как 404, текст ошибки возвращает клиенту присланную строку (`Chat session not found: ${id}`).
  - `domain/run-input.ts:58` — `RunInput.assertDraft` повторно проверяет непустой `threadId`, что после проверки UUID уже не может сработать.
  - `chat-session-repository.ts:426` — регулярка `messageId` в репозитории (см. A5).
  - Схемы `runInputSchema`, `createSchema` и др. объявлены прямо в файлах контроллеров, а не в `*.schemas.ts`.
- **Что сделать:**
  1. Вынести схемы в `interface/http/agent.schemas.ts` и `threads.schemas.ts`, подключить через `@Body(new ZodValidationPipe(...))` и `@Param('id', new ZodValidationPipe(z.uuid()))`.
  2. В схеме тела `/agent`: `threadId: z.uuid()`, `replaceFromMessageId: z.string().regex(/^\d{1,15}$/)`, `.transform()` возвращает готовые `{ threadId, runId, question, fileIds, replaceFromMessageId }` (последний вопрос пользователя, пустая строка при одних файлах), `.refine()` — «есть вопрос или файлы».
  3. Удалить `assertChatSessionIdFormat`, `userMessageText`, `lastUserQuestion`, ручные `BadRequestException`, проверку пустого `threadId` в `RunInput` и регулярку в репозитории.
  4. Не добавлять обработку `ZodError` в глобальный фильтр: `ZodError` из разбора строк БД должен оставаться 500.
- **Риск:** статус для мусорного id меняется с 404 на 400, текст ошибки тела становится подробным (`z.prettifyError`) — сверить с клиентами CC/MH.

### A9. Мёртвый код: `collectToolCalls`

- **Важность:** низкая
- **Где:** `src/modules/assistant/infrastructure/collect-tool-calls.ts` (+ его spec)
- **Суть:** `collectToolCalls` нигде не вызывается, кроме собственного теста. След вызовов инструментов (`ToolCallTrace`: `name`, `args`, `durationMs`) теперь собирает `StreamEventMapper` в `infrastructure/map-stream-event.ts` по событиям потока; функция — остаток прежней схемы сбора из сообщений финального состояния.
- **Что сделать:** удалить файл и его тест.

## Общее

### G2. Тесты лежат рядом с кодом и смешаны с production-файлами

- **Важность:** средняя (читаемость)
- **Где:** весь `src/`: 745 файлов `*.spec.ts`, в `assistant` — 43. Плюс тестовая инфраструктура внутри production-папок: `assistant/interface/http/testing/` (`authenticate-by-header.ts`, `in-memory-chat-session-repository.ts` и даже тест на него), `assistant/infrastructure/testing/stream-events.fixture.json`, `application/test-doubles.ts` в модулях, e2e-тесты в корне модулей.
- **Суть:** в каждой папке слоя тестов столько же, сколько кода, или больше; структуру модуля трудно читать, тестовые заглушки выглядят как часть `interface`/`infrastructure`.
- **Правило:** добавлено в `.claude/rules/code-style.md` («Размещение тестов»): `src/modules/<module>/spec/` с той же структурой, `spec/e2e/`, `spec/support/`. `backend/CLAUDE.md` обновлён.
- **Что сделать:** переносить по модулю за раз (`git mv` + правка относительных импортов), начиная с `assistant`. Конфига vitest нет, шаблон по умолчанию (`**/*.spec.ts`) найдёт тесты в новой папке без изменений.
- **Риск:** только импорты; контрактные тесты пишут фикстуры в `portal/src/test/contract/` по относительному пути — проверить пути после переноса.

### G1. В пуле Slonik нет интерцептора валидации результата: `sql.type(schema)` не проверяет строки в рантайме

- **Важность:** средняя
- **Где:** `src/database/postgres/postgres.module.ts:30` — `createPool(url)` без `interceptors`
- **Суть:** начиная с новых версий Slonik встроенной Zod-валидации нет; схема из `sql.type(...)` применяется только при подключённом result parser interceptor (пример в README Slonik, `transformRowAsync` + `SchemaValidationError`). В проекте интерцептора нет, значит все 87 `sql.type(...)` дают только TypeScript-тип, а реальная строка из БД не проверяется. Пример: `portal/infrastructure/slonik-bug.query.ts:160` — `sql.type(z.object({ count: z.number() }))` без фактической проверки.
- **Что сделать:** подключить интерцептор валидации в `createPool`, затем постепенно заменить пары `sql.unsafe` + ручной `parse` на `sql.type(schema)`.
- **Риск:** после подключения запросы, у которых схема расходится с реальными данными (например, `bigint` строкой против `z.number()`, `Date` против строки), начнут падать с `SchemaValidationError`. Нужен полный прогон тестов с БД.

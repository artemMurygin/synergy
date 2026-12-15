# assistant

Единый ИИ-ассистент бэкенда. Модуль владеет чатами, запуском агента, стримингом событий AG-UI, отменой и хранением контекста (checkpointer). Предметные умения (цены, задачи, встречи) он сам не содержит: их приносят другие модули как возможности (`AgentCapability`).

## Профили и клиенты

Профиль определяет, какой агент собирается на запуск (`AgentProfileFactory`):

- `app` — оркестратор (Deep Agent на лёгкой быстрой модели, `assistant.config.ts`). Он только маршрутизирует и делегирует подагентам-возможностям: сейчас это `catalog` (программы, курсы, цены и поступление), `tasks` (задачи), `meetings` (записи встреч и их расшифровки), `portal` (возможности ассистента, каталог портала, заявки на навыки и изменения каталога; получает историю чата, `mode: 'fork'`; реализация и роли — `portal/interface/agent`, правила в `backend/CLAUDE.md`) и `site-monitor` (изменения на synergy.ru по отчётам монитора). Промпт строится из имён и описаний возможностей.
- `telegram` — один агент задач без подагентов и без ценовых инструментов, со своей историей диалога.

Клиент (`ClientId`): `app` (нейтральный, когда заголовка нет), `manager-app`, `employee-app`, `telegram`. `ClientProfileRegistry` сопоставляет клиента профилю: все клиенты приложений получают `app`, Telegram получает `telegram`. Неизвестный клиент отклоняется до сборки любой возможности.

HTTP-клиент определяется только заголовком `X-Client-App` (`ClientResolver`, `ClientAppGuard`); тело запроса не читается. Допустимы `manager-app` и `employee-app`, без заголовка берётся нейтральный клиент `app` с профилем «приложение». Значения `app`, `telegram` и любое неизвестное дают 400: клиента `telegram` выставляет только сам Telegram-канал в коде, не заголовок.

## Возможности модулей

Контракт лежит в `shared/agent-capability`: `AgentCapability` (`name`, `description`, `mode`, `buildAgent(ctx, options?)`) и `AgentRunContext` (`userId`, `threadId`, `attachments`). Реализуют контракт доменные модули (`TasksAgentCapability` в `tasks/interface/agent`, `MeetingsAgentCapability` в `transcription/meeting/interface/agent`) и регистрируют под DI-токенами `TASKS_AGENT_CAPABILITY` и `MEETINGS_AGENT_CAPABILITY` из `shared/agent-capability`; `assistant` получает их по токену как `AgentCapability` и конкретных классов не импортирует. Общая фабрика моделей — `shared/llm` (`createChatModel`). Возможность видит только контекст запуска: пользователя берёт из `ctx`, а не из вопроса или от модели.

- `mode: 'isolated'` — подагент получает чистый контекст (цены: вопрос одним текстом, без истории).
- `mode: 'fork'` — подагент видит форк контекста вызывающего (задачи, встречи): историю чата с блоками `[Вложения]` и сообщениями системы.
- `options.checkpointer` передаётся, когда возможность выступает агентом верхнего уровня (профиль `telegram`); вложенная возможность его не использует.

## Оргструктура у роутера

Инструменты `get_my_org_structure` и `list_org_employees` (`interface/agent/org-structure-tools.ts`, `createOrgStructureTools(port, ctx, logger)`) принадлежат роутеру профиля «приложение» (`AgentProfileFactory.buildApp` передаёт их в `createDeepAgent` как `tools`; Telegram их не получает). Порт `OrgStructurePort`, адаптер `OrgStructure` (над use case'ами `auth`) переводит доменные ошибки в `OrgDepartment*`/`OrgEmployeeNotFoundError`. Пользователь берётся только из `AgentRunContext`, email не возвращается, ответы - JSON с `error` текстом для модели.

- Роутер вызывает инструмент на каждый запрос об отделе, начальнике или подчинённых (ответы не переиспользуются между запросами: структура меняется) и передаёт в поручении специалисту готовые `departmentIds` или id сотрудников; id пользователю не показываются. При нескольких вариантах отдела роутер уточняет у пользователя.
- Специалисты `fork` видят результат в истории, но id всё равно дублируются в поручении; `general-purpose` наследует инструменты (только чтение).
- Дальше: `tasks` `search_tasks` с `departmentIds`/`assigneeIds`, `vocal-ai` `vocal_ai_aggregate`/`vocal_ai_search_calls` с `employeeIds`/`excludeMe`; `get_current_time` в `vocal-ai` для относительных периодов.
- Сквозной сценарий без модели (DB): `org-structure-flow.e2e.spec.ts`.

## Чаты

Чат (`ChatSession`) принадлежит владельцу (`ownerId`, id аутентифицированного пользователя) и живёт в канале `app` или `telegram` (`ChatChannel`).

- Чаты приложений: `POST /threads`, `GET /threads`, `GET /threads/:id/messages`, `PATCH /threads/:id`, `DELETE /threads/:id`, `POST /threads/:id/run/cancel`, запуск `POST /agent` (AG-UI, SSE). Статусы: 400 неверное тело или вопрос, 404 неизвестный или чужой чат, 409 в чате уже идёт запуск. Вложения дают свои 404 и 410 (раздел «Вложения в чате»).
- Клиентам приложений виден только канал `app`. Чужой чат, несуществующий и диалог Telegram неотличимы: везде 404 (`findAppSession`).
- Диалог Telegram у владельца один (`findOrCreateTelegram`), создаётся при первом сообщении, в списках приложений не показывается, историю приложений не читает.
- Запуск живёт независимо от соединения: при обрыве SSE агент дорабатывает, ответ попадает в историю, `running` берётся из реестра активных запусков (в памяти процесса, один запуск на чат; см. «Ограничение: один экземпляр бэкенда»). Остановка только явная, через cancel. При graceful shutdown запуски отменяются раньше закрытия checkpointer.
- История для UI (`chat_session`, `chat_message`) лежит в наших миграциях; контекст агента хранит `PostgresSaver` (таблицы создаёт `setup()` библиотеки после `migrate()`, в наши миграции их не добавляйте).

## Вложения в чате

Файлы загружаются заранее через `POST /files` модуля `files`, в запуск передаются только их id.

- Запуск: `POST /agent` принимает `forwardedProps.fileIds` (UUID, по порядку). Сообщение — текст, файлы или и то и другое; без текста и без файлов — 400. Не больше 5 файлов (`MAX_RUN_ATTACHMENTS`), один файл дважды — 400.
- Файлы проверяются до открытия потока и до любой записи (`AttachmentFilesPort` → адаптер `FilesAttachmentLookup` поверх `FindOwnedFilesUseCase` модуля `files`): чужой или неизвестный файл — 404 `FILE_NOT_FOUND` с `fileId`, удалённый по сроку — 410 `FILE_GONE` с `fileId`. Чужой и несуществующий файл неотличимы.
- Агент видит не содержимое файлов, а служебный блок после вопроса (`formatAttachmentsBlock`): `[Вложения]` и строки `N. id=…; имя; вид; размер`. По id из этого блока возможности (например, `meetings`) находят запись.
- Файлы в ответе агента: инструмент добавляет `AttachmentRef` в `ctx.attachments` (`RunAttachments`, один сборщик на запуск). Каждый новый файл сразу уходит в поток событием AG-UI `CUSTOM` с именем `file-attached` и значением `{ id, name, mediaType, size, kind }`, всегда до терминального события; клиенты, не знающие `CUSTOM`, его пропускают. Список файлов сохраняется вместе с ответом.
- История: `chat_message_attachment` (миграция `023_chat_attachments.sql`) связывает сообщение с файлами по порядку (`position`). `GET /threads/:id/messages` отдаёт у каждого сообщения `attachments` (`[{ id, name, mediaType, kind, sizeBytes, status }]`) и `source`. `status` читается при каждом запросе: файл, удалённый по сроку, остаётся в истории с именем и размером и статусом `deleted`.
- `FindFirstChatOfFileUseCase` (контракт для других модулей) находит первый чат владельца, куда файл отправили с вопросом (таблица `chat_file_first_session`). Если этот чат удалён, результат — `null`: следующий чат с тем же файлом первым не становится.

## Сообщения системы

Сообщение агента в чат без вопроса пользователя, по доменному событию другого модуля (сейчас — готовая или неудавшаяся расшифровка встречи, см. `../transcription/README.md`). В истории у него `source: 'system'` (у обычных сообщений `run`), роль — агент.

- Контракт: `PostSystemMessagePort.request(command)` (`contracts/`), команда `SystemMessageCommand`: `sessionId`, `ownerId`, `text`, `attachments` (id файлов владельца), `dedupKey`, `topic` (`meeting-transcript.ready` | `meeting-transcript.failed`), `subject` (`{ fileId, fileName }`). Экспортируются `PostSystemMessagePort` и `FindFirstChatOfFileUseCase`.
- Доставка асинхронная, через BullMQ-очередь `chat-system-message` (`SystemMessageQueue`, `SystemMessageProcessor`). `jobId = dedupKey`, поэтому повторный запрос ничего не добавляет.
- `PostSystemMessageUseCase` — не запуск: слот запуска он не занимает. Чат не найден, чужой или не канала `app` — сообщение пропускается (удалённый чат не восстанавливается). Если в чате идёт запуск, бросается `RunInProgressError`, и job повторяется каждые `systemMessageRetryMs` (5 с) до `systemMessageDeadlineMs` (10 мин) из `assistant.config.ts` от постановки; после срока сообщение отбрасывается с предупреждением в логе. Так сообщение не попадает внутрь текущего ответа.
- Порядок записи: сначала контекст агента (`AgentContextWriterPort.appendAssistantMessage`, текст с блоком `[Вложения]`), затем в одной транзакции история (`appendSystemMessage`, уникальный `chat_message.dedup_key`) и событие `chat.system-message-posted` в outbox. Повтор с уже сохранённым `dedupKey` в контекст не пишет. Если сбой случился между записью в контекст и в историю, повтор допишет контекст ещё раз: дубль там допустим, потеря — нет. Если чат удалили между проверкой и записью, записанный контекст удаляется.
- Событие `chat.system-message-posted` (`ownerId`, `messageId`, `topic`, `subject`, без текста сообщения) слушает модуль `notifications` и строит по теме своё уведомление с объектом `chat`.

## Ограничение: один экземпляр бэкенда

`ActiveRunRegistry` (реестр активных запусков) живёт в памяти процесса. Через него работают запрет второго запуска в чате (409), `running` в истории, отмена и ожидание сообщений системы, пока в чате идёт ответ. Сообщение системы на время записи берёт удержание чата (`holdForSystemMessage`): новый запуск в этом чате ждёт его снятия (`startAfterSystemMessages`) и не получает 409. При нескольких экземплярах бэкенда каждый видит только свои запуски: второй запуск в том же чате пройдёт на другом экземпляре, cancel может не найти запуск, а сообщение системы может попасть внутрь чужого ответа. Сейчас бэкенд работает одним экземпляром. До горизонтального масштабирования реестр нужно вынести в общее хранилище (Redis) за тем же портом `ActiveRunRegistryPort`.

## Диалог Telegram

`AskInTelegramUseCase.execute(ownerId, text)` принимает сообщение владельца и всегда возвращает текст для пользователя, не бросая исключений: ответ агента или сообщение «подождите», «слишком длинное», «не удалось обработать». Запуск идёт с клиентом `telegram`, то есть профилем `telegram`.

Со стороны Telegram модуль `telegram` подключает его адаптером `AssistantFreeTextHandler` (реализация порта `FreeTextHandlerPort`): свободный текст привязанного пользователя уходит в use case, ответ экранируется и усекается до лимита одного сообщения бота. `AssistantModule` экспортирует только `AskInTelegramUseCase`.

## Направление зависимостей

`telegram → assistant → shared ← tasks, transcription`

- `assistant` импортирует `TasksModule` и `TranscriptionModule` и собирает их возможности в профили; эти модули про `assistant` не знают и зависят только от `shared/agent-capability`.
- `assistant → files`: проверка вложений (`FindOwnedFilesUseCase`).
- `assistant → site-monitor`: специалист `site-monitor` (`SITE_MONITOR_AGENT_CAPABILITY`, режим `fork`) приходит из `SiteMonitorReadModule` (импортируется только он, не `SiteMonitorModule`, иначе цикл через `TelegramModule`); подключён в профиль «приложение», в Telegram не входит. Оркестратор направляет к нему вопросы об изменениях synergy.ru; вопрос о программе или цене без слов об изменениях идёт в `catalog`. Доступ зависит от права `site_monitor.read` собеседника. Инструменты — `site-monitor/README.md`.
- `assistant → agent-files (презентации)`: специалист по презентациям (`PRESENTATIONS_AGENT_CAPABILITY`, режим `fork`) подключается в профиль «приложение» через `AgentProfileFactory` рядом со специалистом по файлам; в Telegram-профиль не входит. Оркестратор направляет к нему сборку презентаций (по описанию, по данным чата) и правку приложенного pptx; правка docx и xlsx остаётся у специалиста по файлам. История чата со сведениями о вложениях передаётся ему так же, как специалисту по файлам.
- `assistant → agent-files`: подагент «специалист по файлам» (`FILES_AGENT_CAPABILITY`, режим `fork`) подключается в профиль «приложение» через `AgentProfileFactory`; в Telegram-профиль не входит. Оркестратор направляет к нему сообщения с изображениями и xlsx/docx, сборку таблиц и документов. Без `visionModel` в `agent-files.config.ts` специалист работает без `view_image`. `AgentRunner` вызывает `ctx.finish()` в `finally` (очистка рабочей папки). Подробности и параметры `visionModel`, `visionMaxSidePx`, `workspaceMax*` и `AGENT_WORKSPACE_ROOT` — `agent-files/README.md`.
- Сообщение в чат о расшифровке идёт через отдельный `MeetingChatModule` (`transcription/meeting`), который импортирует и `TranscriptionModule`, и `AssistantModule`: так нет цикла `assistant ↔ transcription`.
- `telegram` зависит от `assistant` через адаптер; обратной зависимости нет.

## Как добавить новую возможность

1. В доменном модуле реализуйте `AgentCapability` (имя, описание для оркестратора, режим, `buildAgent`). Описание влияет на маршрутизацию: пишите, когда её выбирать.
2. Зарегистрируйте её провайдером в модуле-владельце и экспортируйте из него.
3. Импортируйте модуль в `AssistantModule`, передайте возможность в `AgentProfileFactory` и включите в нужные профили (в `app` она станет подагентом и попадёт в промпт оркестратора).
4. Добавьте тесты на сборку профиля. Модуль-владелец не должен импортировать `assistant`.

## Как развести профили приложений

Сегодня `manager-app` и `employee-app` делят профиль `app`. Чтобы дать одному из них свой набор возможностей:

1. Добавьте id нового профиля в `AGENT_PROFILE_IDS` (`domain/agent-profile-id.ts`).
2. Переопределите сопоставление клиента профилю в `ClientProfileRegistry` (`overrides` или `DEFAULT_PROFILES`).
3. Добавьте ветку в `AgentProfileFactory.build` со своим набором возможностей и промптом.

Клиентов и заголовок менять не нужно: `X-Client-App` уже различает приложения.

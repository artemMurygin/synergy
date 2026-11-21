## Context

Мотивация — см. proposal.md («Why»). Требования — в `specs/featurer-requests`, `specs/featurer-portal-ui`, `specs/file-storage`.

Текущее состояние:
- Заявка (`portal_requests`, миграция 029, затем 035/036) хранит одно поле `description` (1..10000 символов). Домен — `IdeaRequest` в `backend/src/modules/portal/domain/idea-request.ts`, подача — `SubmitRequestUseCase`, чтение — `RequestQuery.findView` → `RequestView` → `RequestResponse`. Доступ к заявке — `RequestAccessPolicy.canView` (автор или `developer`, админ отдельно не выделен).
- Модуль `files` хранит содержимое в S3, метаданные в `stored_file`. Срок хранения — `Retention`, инвариант «ровно одно из `held_until` / `expires_at`» (CHECK `stored_file_retention_one_of`). Документ живёт 30 дней. Наружу экспортируются `FindOwnedFilesUseCase` (проверка вложений, его использует `chat-attachments`), `OpenFileForProcessingUseCase`, `HoldFile` / `ReleaseFileHold`, `StoreGeneratedFile`. Ссылку на скачивание выдаёт `POST /files/:id/download-link`: это JWT `aud: file-download`, `sub: fileId`. Сам маршрут `GET /files/:id/content?token=` проверяет только токен.
- `TransactionRunnerPort` даёт общую (ambient) транзакцию. Репозиторий `stored_file` и репозитории портала работают через `executor()`, поэтому операции двух модулей можно выполнить в одной транзакции.
- Портал файлы пока не загружает. API заявок вызывает только портал: в control-center есть лишь построение URL `<portal>/requests/<id>`, manager-helper заявки не использует (проверено grep'ом).

## Goals / Non-Goals

**Goals:**
- Новые структурированные поля анкеты с серверной и клиентской проверкой.
- Вложения заявки по паттерну `chat-attachments`: файл загружается заранее, в заявку передаётся `fileId`. Плюс гарантия, что вложения не исчезнут по сроку хранения.
- Скачивание вложений автором и разработчиками без ослабления общего правила «файл видит только владелец» в маршрутах `/files`.
- Безопасная миграция существующих заявок.

**Non-Goals:**
- Редактирование заявки и вложений после подачи, добавление файлов к поданной заявке.
- Изображения и записи (аудио/видео) во вложениях: белый список `file-storage` не меняется, записи отклоняются (см. Open Questions).
- Открепление файлов и удаление заявок.
- Изменение расчёта сэкономленных часов.
- Доступ админа к вложениям в обход `RequestAccessPolicy`: если правило доступа к заявке расширят, вложения последуют за ним автоматически.

## Decisions

### D1. Вложения — ссылки на файлы модуля `files`, а не собственное хранилище
Файл загружается через `POST /files`, в `POST /portal/requests` передаётся `attachmentFileIds: uuid[]`. Связь хранится в новой таблице `portal_request_attachments (request_id → portal_requests ON DELETE CASCADE, file_id → stored_file, position, PK (request_id, file_id), UNIQUE (request_id, position))`, по образцу `chat_message_attachment`. Статус файла не копируется: при чтении он берётся JOIN'ом из `stored_file`.

- Альтернатива A — как в `task-attachments`: загрузка `POST /portal/requests/:id/attachments` на диск сервера. Отклонена. Заявки ещё нет на момент заполнения анкеты, так что пришлось бы либо создавать черновик, либо делать вторую фазу. Кроме того, это второе хранилище со своими лимитами, а проверку типов по содержимому, S3 и подписанные ссылки `files` уже даёт.
- Альтернатива B — multipart-подача анкеты вместе с файлами. Отклонена: долгий запрос на 10×50 МБ, нет прогресса по файлам, повтор при ошибке заново гонит все байты.

Проверка: порт портала `AttachmentFilesPort` с адаптером поверх нового use case `files` (см. D2), ошибки `files` переводятся в ошибки домена портала, как в `FilesAttachmentLookup` модуля `assistant`. Лимит 10 и запрет повторов проверяются в Zod-схеме (400). Вид `recording` → 400 `PORTAL_ATTACHMENT_KIND_NOT_ALLOWED`. Чужой или несуществующий файл → 404 `PORTAL_ATTACHMENT_NOT_FOUND`. Удалённый → 410 `PORTAL_ATTACHMENT_GONE`.

### D2. Бессрочное хранение — «закрепление» (`pinned`) в модуле `files`
В `stored_file` добавляется `pinned_at TIMESTAMPTZ NULL`. CHECK срока хранения меняется на «закреплён и оба срока пусты, либо не закреплён и задан ровно один срок». `Retention` получает третье состояние `pinned()`. `RetentionPolicy.effectiveExpiry` для него возвращает «никогда», `StoredFile.isExpired` → `false`, выборка очистки уже фильтрует по `expires_at` / `held_until` и закреплённые файлы не видит. Инвариант «активный документ имеет срок» в `StoredFile.validate` ослабляется до «или закреплён». Новый экспортируемый use case `PinFilesUseCase({ ownerId, fileIds })` под `SELECT … FOR UPDATE` проверяет каждый файл (свой, `active`, `document`) и закрепляет. Он идемпотентен и работает в ambient-транзакции вызывающего.

`SubmitRequestUseCase` выполняет `transactions.run(() => { pin(files); save(request + attachments) })`. Ошибка любой части откатывает всё (сценарий «Откат вместе с сущностью»).

- Альтернатива A — новый вид файла `attachment` с собственным сроком. Отклонена: вид определяется типом содержимого при загрузке, а не назначением; на момент загрузки назначение неизвестно; ломает `kind` в событиях `file.uploaded`.
- Альтернатива B — продлевать `expires_at` на далёкую дату. Отклонена: неявная семантика («2126 год»), видна в API как реальный срок.
- Альтернатива C — копировать содержимое в объект портала. Отклонена: двойное хранение и отдельная очистка.
- Альтернатива D — подсчёт ссылок (pin count) с откреплением. Отложена: заявки не удаляются, поэтому открепление сейчас не нужно. При появлении удаления заявок — отдельный change: таблица ссылок вместо флага.

Удаление закреплённого файла владельцем → 409 `FILE_PINNED` (`DeleteFileUseCase`). Иначе разработчик мог бы потерять материалы уже взятой в работу заявки. Альтернатива «разрешить удаление и показывать `deleted`, как в чате» отклонена: противоречит цели «не удаляется, пока заявка существует».

### D3. Скачивание — ссылку выдаёт API заявки
Новый маршрут `POST /portal/requests/:id/attachments/:fileId/download-link` → `{ url, expiresAt }`. Новый use case портала `CreateRequestAttachmentLinkUseCase`:
1. загружает заявку;
2. проверяет `RequestAccessPolicy.canView`, иначе `RequestNotFoundError` → 404;
3. проверяет, что `fileId` есть среди вложений заявки (иначе 404);
4. вызывает новый экспортируемый use case `files` `CreateDownloadLinkForProcessingUseCase(fileId)` без проверки владельца: 410 для удалённого, 503 без секрета.

URL — прежний `/files/:id/content?token=…`, маршрут скачивания не меняется.

- Альтернатива — разрешить в `/files/:id/download-link` доступ «владелец или имеющий доступ к сущности». Отклонена: модулю `files` пришлось бы знать о заявках, а правило 404 для чужих файлов перестало бы быть локальным.
- Альтернатива — проксировать байты через портал (`GET /portal/requests/:id/attachments/:fileId`). Отклонена: дублирует потоковую отдачу из S3 и заголовки, а в браузере всё равно нужна ссылка без `Authorization`.

### D4. Контракт API: переименование `description` → `currentProcess` (**BREAKING**)
Тело `POST /portal/requests` (strict-объект):
```
title, currentProcess, desiredOutcome, dataSources, companyBenefit,
priorUsage: { used: boolean, details?: string },   // details обязателен при used=true, запрещён при used=false
frequency, minutesPerRun, peopleCount,
attachmentFileIds?: uuid[]                          // ≤10, уникальны
```
В ответе заявки `description` заменён на `currentProcess: string`. Добавлены `desiredOutcome`, `dataSources`, `companyBenefit: string | null`, `priorUsage: { used: boolean; details: string | null } | null` и `attachments: { fileId, name, mediaType, sizeBytes, status }[]`.

Лимиты: `currentProcess` и `desiredOutcome` — 1..10000 (как прежнее `description`), `dataSources`, `companyBenefit`, `priorUsage.details` — 1..2000, всё после trim. Константы живут в домене (value objects по образцу `RequestTitle`), Zod-схема и портал берут те же числа.

- Альтернатива — оставить `description` со значением «Как сейчас» и только добавить поля. Тогда ответ остался бы совместим, но тело запроса всё равно ломается (новые обязательные поля), а двусмысленное имя закрепилось бы навсегда. Единственный клиент — портал, он выкатывается вместе с бэкендом. Поэтому выбрано явное имя.

Строгий `priorUsage.details` при `used=false` (400, а не молча отбросить) нужен, чтобы клиент не отправлял скрытое поле; портал очищает его сам.

### D5. Хранение и миграция
Миграция `NNN_portal_request_form_v2.sql` (номер — последний + 1 на момент реализации):
- `ALTER TABLE portal_requests RENAME COLUMN description TO current_process`;
- `ADD COLUMN desired_outcome TEXT, data_sources TEXT, company_benefit TEXT, prior_usage_used BOOLEAN, prior_usage_details TEXT`, все NULL для старых строк;
- CHECK `prior_usage_details IS NULL OR prior_usage_used`, CHECK непустоты (`btrim`) для заданных значений;
- CHECK «анкета v2 целиком или пусто»: `desired_outcome`, `data_sources`, `company_benefit`, `prior_usage_used` либо все NULL, либо все заданы, и при `prior_usage_used` задан `prior_usage_details`;
- `CREATE TABLE portal_request_attachments` (D1), индекс по `file_id`;
- `ALTER TABLE stored_file ADD COLUMN pinned_at TIMESTAMPTZ`, пересоздание `stored_file_retention_one_of`.

В домене `IdeaRequest` новые поля сгруппированы в value object `IdeaDetails | null`: `null` означает заявку, поданную до расширения анкеты. `create` требует `IdeaDetails`, `restore` допускает `null`. Вложения в ответах собираются одним запросом (`json_agg … ORDER BY position` в `slonik-request.query.ts`) без N+1 для списков.

### D6. Портал
- `requests.schema.ts`: новые поля формы, `priorUsage` — `'' | 'yes' | 'no'`, лимиты как на сервере; `requestSchema` в `lib/schemas` — новые поля (nullable) и `attachments`.
- Загрузка файлов: новая функция API `uploadFile` (`POST /files`, multipart, прогресс не обязателен) и хук состояния вложений в `features/requests/model`. Каждый файл — `{ localId, name, size, state: uploading | uploaded | error, fileId?, error? }`. Клиентская предпроверка — по расширению и `FILES_MAX_DOCUMENT_MB` (50 МБ, константа в портале), сервер остаётся источником истины. «Убрать» убирает файл из списка и вызывает `DELETE /files/:id` best effort: незакреплённый файл и так удалится через 30 дней.
- Скачивание: `requestAttachmentLink(requestId, fileId)` → открыть `url` (через `api-client` base URL) в скрытой ссылке или `window.location`.
- `RequestDetails` показывает блоки по D5: пустые (`null`) скрыты. Используется и на `RequestPage`, и в `QueuePage`, так что изменение одно.
- Макеты новой анкеты и блоков экрана заявки — в ui-design.md этого change (следующий артефакт).

## Risks / Trade-offs

- [Бессрочные документы растят S3] → лимит 10 × 50 МБ на заявку, только документы. Заявок немного (идеи сотрудников). Метрика объёма закреплённых файлов — через существующий `stored_file`, при необходимости отдельный change с откреплением после решения.
- [Рассинхрон выкладки бэкенда и портала из-за BREAKING] → выкладывать вместе. Контрактные фикстуры `portal/src/test/contract/request-*.json` обновляются в той же ветке. Старый портал после выкладки бэкенда получит 400 на подаче, чтение сломается на `currentProcess`: окно — время выкладки.
- [Гонка «очистка удаляет файл в момент подачи»] → `PinFiles` берёт строку под `FOR UPDATE`. Очистка тоже перечитывает строку под блокировкой и пропускает файл, у которого больше нет срока. Если очистка успела первой, подача получает 410.
- [Файл загружен, анкета не отправлена] → незакреплённый документ удаляется по обычному сроку (30 дней), мусора не остаётся.
- [Владелец не может удалить свой закреплённый файл] → осознанно (D2). Удаление по запросу — через администратора БД, пока нет удаления заявок.
- [Разработчик получает ссылку на чужой файл] → только через проверку доступа к заявке и принадлежности файла заявке. Токен ссылки по-прежнему привязан к одному `fileId` и живёт 5 минут.

## Migration Plan

1. Миграция NNN применяется при старте бэкенда. Переименование колонки и добавление NULL-колонок — мгновенные операции без перезаписи таблицы. Существующие строки получают `current_process` = прежнее описание, остальное NULL.
2. Выкладка бэкенда и портала одним релизом.
3. Откат (вручную, комментарий `-- Down` в миграции): `DROP TABLE portal_request_attachments; ALTER TABLE portal_requests DROP COLUMN …, RENAME COLUMN current_process TO description; UPDATE stored_file SET expires_at = now() + interval '30 days' WHERE pinned_at IS NOT NULL; ALTER TABLE stored_file DROP COLUMN pinned_at` с возвратом прежнего CHECK. Заявки, поданные после выкладки, при откате теряют новые поля, их «Как сейчас» остаётся описанием.

## Open Questions

- Нужны ли во вложениях скриншоты (png/jpg) и записи экрана? Сейчас белый список `file-storage` их не допускает, а записи отклоняются (D1). Расширение — отдельный change в `file-storage`, на этот дизайн не влияет.
- Открепление вложений после окончательного решения (например, через год после отклонения) — решить, когда появится политика хранения заявок.

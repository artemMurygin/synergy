# Модуль tasks

Задачи и вложения к ним. Слои: `domain` (сущности, порты), `application` (use cases), `infrastructure` (Slonik, S3, JWT), `interface` (HTTP, агент).

## Вложения задач

| Метод и путь | Доступ | Описание |
|---|---|---|
| `POST /tasks/:id/attachments` | Bearer | загрузка файла (multipart, поле `file`) |
| `GET /tasks/:id/attachments/:attachmentId` | Bearer | скачивание с заголовком Authorization |
| `POST /tasks/:id/attachments/:attachmentId/download-link` | Bearer | подписанная ссылка `{ url, expiresAt }` |
| `GET /tasks/:id/attachments/:attachmentId/content?token=` | публичный | скачивание по ссылке |
| `DELETE /tasks/:id/attachments/:attachmentId` | Bearer | удаление вложения и файла |

### Хранение файлов

Содержимое вложений лежит в S3 (локально MinIO из `docker-compose.yml`) — в том же бакете `S3_BUCKET`, что и файлы модуля `files`, под ключом `task-attachments/<storage_key>`; в `task_attachment.storage_key` хранится только UUID. Адаптер `ObjectStorageFileStorage` (порт `FileStorage`) работает через `ObjectStoragePort`, который экспортирует `FilesModule`: клиент S3, создание бакета при старте и потоковая загрузка с лимитом общие. Превышение `maxFileSizeMb` из `tasks.config.ts` даёт `AttachmentTooLargeError`, объекта не остаётся.

Перенос файлов, сохранённых раньше на локальный диск (`./storage/tasks/<xx>/<uuid>`):

```bash
npm run tasks:attachments-to-s3 -- --dry-run            # что будет перенесено
npm run tasks:attachments-to-s3 -- [--dir=./storage/tasks]
```

Скрипт берёт `POSTGRES_URL` и `S3_*` из `.env`, тип содержимого — из `task_attachment`, файлы без строки в базе пропускает, уже лежащие в бакете объекты не перезаписывает (перезапуск безопасен). Локальные файлы не удаляет: каталог удаляют вручную после проверки. Запускать до или сразу после деплоя: пока файл не перенесён, его скачивание отвечает 404.

### Подписанная ссылка

Для клиентов, которые не умеют слать Authorization при скачивании (например `chrome.downloads`).

1. Клиент вызывает `POST .../download-link`. Нужно право чтения задачи (`TaskAccessPolicy.canRead`), иначе та же ошибка, что у обычного скачивания (404: невидимая задача не раскрывается).
2. Ответ: `url` вида `/tasks/{id}/attachments/{attachmentId}/content?token=…` (относительный, клиент добавляет адрес backend) и `expiresAt`.
3. `GET .../content?token=` открыт без Authorization. Ответ: `Content-Disposition: attachment` с исходным именем, сохранённый `Content-Type`, `X-Content-Type-Options: nosniff`.

Токен: JWT HS256, `aud: 'task-attachment'`, `sub` равен id вложения. Адаптер `JwtAttachmentDownloadToken` (порт `AttachmentDownloadTokenPort`) не зависит от модуля `files`. Токен файла чата (`aud: 'file-download'`) не подходит, даже при общем секрете.

Настройки:
- env `FILES_DOWNLOAD_TOKEN_SECRET` (необязательная, не короче 32 символов). Без неё выдача ссылок выключена.
- `downloadLinkTtlSec` в `files.config.ts` (по умолчанию 300).

Ошибки:

| Статус | Код | Когда |
|---|---|---|
| 403 | `TASK_ATTACHMENT_TOKEN_INVALID` | токен просрочен, подделан, чужого вложения или с другим `aud` |
| 404 | `TASK_NOT_FOUND`, `TASK_ATTACHMENT_NOT_FOUND` | задачи нет, вложение не из этой задачи, вложение или файл удалены |
| 503 | `TASK_ATTACHMENT_LINKS_UNAVAILABLE` | не задан `FILES_DOWNLOAD_TOKEN_SECRET` |

## Задачи людей и отделов (агент)

`search_tasks` принимает `departmentIds` (до 100), `assigneeIds` (до 50) и `excludeMe`; HTTP-список не меняется. `SearchPeopleTasksUseCase` раскрывает отделы через `DepartmentMembersPort` (адаптер `DepartmentMembers` над `ListDepartmentMembersUseCase` из `auth`), пересекает с `assigneeIds`, вычитает пользователя и зовёт `ListTasksUseCase` с `TaskFilter.assigneeIds`.

- Задача отдела - задача, где ответственный (assignee) - активный сотрудник этого отдела; постановщик, инициатор, наблюдатель и задачи без ответственного не входят.
- Неизвестный отдел - `TaskDepartmentNotFoundError`, поиск не выполняется. Пустые отделы дают пустой результат, условие по людям не отбрасывается.
- Видимость только по `tasks.read` (`readScope`). Если область не покрывает всех найденных ответственных, ответ содержит `partial: true` (без чисел, чтобы не раскрывать скрытое); в ответе участники по `fullName`, иначе по логину.
- Идентификаторы агент берёт из инструментов оргструктуры роутера (`get_my_org_structure`, `list_org_employees`), см. `../assistant/README.md`. Сквозная проверка: `../assistant/org-structure-flow.e2e.spec.ts`.

## Доступ

Политика `TaskAccessPolicy` (порт, async) реализована как `RoleBasedTaskAccessPolicy`. Область доступа берётся из фасада `AccessScopeResolver` модуля `auth` через свой порт `TaskAccessScopes` и адаптер `AuthTaskAccessScopes`; домен `auth` модуль не импортирует. Права считаются на каждый запрос, в токене их нет.

Право действует на задачу, если один из её владельцев попадает в область пользователя (`own`, `department`, `subordinates`, `all`):

| Действие | Право | Владельцы задачи |
|---|---|---|
| чтение, скачивание вложений | `tasks.read` | постановщик, инициатор, ответственный, наблюдатель |
| изменение, статус, загрузка и удаление вложений | `tasks.update` | постановщик, инициатор, ответственный (без наблюдателя) |
| удаление | `tasks.delete` | постановщик, инициатор, ответственный (без наблюдателя) |
| создание | `tasks.create` | без области |

Ответы:

| Статус | Когда |
|---|---|
| 404 `TASK_NOT_FOUND` | задачи нет или она не видна по `tasks.read` (существование не раскрывается) |
| 403 `TASK_ACCESS_DENIED` | задача видна, но нет права `tasks.update` / `tasks.delete`; для создания нет `tasks.create` |

Use-case'ы (HTTP и агент) проверяют право в `loadAccessibleTask`: сначала видимость, потом право на действие. `AllowAllTaskAccessPolicy` удалён.

`GET /tasks` показывает только видимые задачи: `ListTasks` резолвит `readScope` один раз на вызов, условие по владельцам идёт в SQL (`creator_id/initiator_id/assignee_id = ANY(ids)` или наблюдатель; для `all` без условия), `total` и пагинация считаются по видимым; пустая область даёт пустую страницу без запроса к БД; фильтры комбинируются «И» с видимостью.

Агент (`search_tasks`, `update_task`) идёт через те же use-case'ы с актором из контекста запуска: HTTP и агент неотличимы, отказ у агента — нейтральное «не найдено/недоступно». Изменение роли действует со следующего вызова, перевыпуск токена не нужен. Сквозной сценарий (роль «Руководитель отдела» → задачи отдела → снятие роли): `../auth/access-flow.e2e.spec.ts`. Замер на 10k сотрудников: `../auth/README.md`.

# Модуль tasks

Задачи и вложения к ним. Слои: `domain` (сущности, порты), `application` (use cases), `infrastructure` (Slonik, диск, JWT), `interface` (HTTP, агент).

## Вложения задач

| Метод и путь | Доступ | Описание |
|---|---|---|
| `POST /tasks/:id/attachments` | Bearer | загрузка файла (multipart, поле `file`) |
| `GET /tasks/:id/attachments/:attachmentId` | Bearer | скачивание с заголовком Authorization |
| `POST /tasks/:id/attachments/:attachmentId/download-link` | Bearer | подписанная ссылка `{ url, expiresAt }` |
| `GET /tasks/:id/attachments/:attachmentId/content?token=` | публичный | скачивание по ссылке |
| `DELETE /tasks/:id/attachments/:attachmentId` | Bearer | удаление вложения и файла |

### Подписанная ссылка

Для клиентов, которые не умеют слать Authorization при скачивании (например `chrome.downloads`).

1. Клиент вызывает `POST .../download-link`. Нужно право чтения задачи (`TaskAccessPolicy.canRead`), иначе та же ошибка, что у обычного скачивания (404: невидимая задача не раскрывается).
2. Ответ: `url` вида `/tasks/{id}/attachments/{attachmentId}/content?token=…` (относительный, клиент добавляет адрес backend) и `expiresAt`.
3. `GET .../content?token=` открыт без Authorization. Ответ: `Content-Disposition: attachment` с исходным именем, сохранённый `Content-Type`, `X-Content-Type-Options: nosniff`.

Токен: JWT HS256, `aud: 'task-attachment'`, `sub` равен id вложения. Адаптер `JwtAttachmentDownloadToken` (порт `AttachmentDownloadTokenPort`) не зависит от модуля `files`. Токен файла чата (`aud: 'file-download'`) не подходит, даже при общем секрете.

Настройки (`env.schema.ts`):
- `FILES_DOWNLOAD_TOKEN_SECRET` (необязательная, не короче 32 символов). Без неё выдача ссылок выключена.
- `FILES_DOWNLOAD_LINK_TTL_SEC` (по умолчанию 300).

Ошибки:

| Статус | Код | Когда |
|---|---|---|
| 403 | `TASK_ATTACHMENT_TOKEN_INVALID` | токен просрочен, подделан, чужого вложения или с другим `aud` |
| 404 | `TASK_NOT_FOUND`, `TASK_ATTACHMENT_NOT_FOUND` | задачи нет, вложение не из этой задачи, вложение или файл удалены |
| 503 | `TASK_ATTACHMENT_LINKS_UNAVAILABLE` | не задан `FILES_DOWNLOAD_TOKEN_SECRET` |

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

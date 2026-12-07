# Tasks: task-chat-attachments

Обозначения: `t/` = `backend/src/modules/tasks/`. Новые тесты кладём только в `t/spec/<слой>/...` по правилу «Размещение тестов» из `.claude/rules/code-style.md`. Старые тесты рядом с кодом не переносим. Модули `files` и `assistant` не меняются. Тексты для модели и причины пишем на русском.

## 1. tasks, домен: файлы в черновике и порт файлов чата
> track: backend
> depends: —
> specs: task-agent-tools → «Файлы из чата во вложениях задачи»
> arch: Value Objects/DraftFile; Value Objects/DraftTaskItem; Value Objects/ChatFileRef; Value Objects/AttachOutcome; Aggregates/Черновик задач; Services/ChatFilesPort
> files: backend/src/modules/tasks/domain/draft-task-item.ts; backend/src/modules/tasks/domain/draft-file.ts; backend/src/modules/tasks/domain/attach-outcome.ts; backend/src/modules/tasks/domain/ports/chat-files.port.ts; backend/src/modules/tasks/domain/task-batch-result.ts; backend/src/modules/tasks/spec/domain/**
> frames: —

- [ ] 1.1 TDD: `DraftTaskItem.of` принимает `files?: { fileId, name }[]`. Повторы по `fileId` убираются. Больше `maxFilesPerTask` (параметр фабрики, по умолчанию 10) даёт `InvalidTaskBatchError`. Пустые `fileId` и `name` отклоняются. Без `files` получается пустой список. `DraftFile` — неизменяемый VO. Тесты: `t/spec/domain/draft-task-item-files.spec.ts`. Реализация: `t/domain/draft-file.ts`, `t/domain/draft-task-item.ts`.
- [ ] 1.2 TDD: `AttachOutcome` и итог создания. `AttachOutcome.attached({ fileId, name })` и `AttachOutcome.failed({ fileId, name, reason })`, причина не пустая. Элемент итога `TaskBatchResult` получает необязательное `attachments: AttachOutcome[]`. Старые итоги без поля читаются как пустой список. Тесты: `t/spec/domain/attach-outcome.spec.ts`, `t/spec/domain/task-batch-result-attachments.spec.ts`. Реализация: `t/domain/attach-outcome.ts`, `t/domain/task-batch-result.ts`.
- [ ] 1.3 Порт `ChatFilesPort`: `findOwned(ownerId, fileIds) → ChatFileRef[]` (`fileId`, `name`, `mediaType`, `sizeBytes`, `status: 'active' | 'expired'`) и `open(fileId) → { stream, contentType, sizeBytes } | null`. Без тестов: абстрактный класс. Файл: `t/domain/ports/chat-files.port.ts`. Готово, когда typecheck проходит.

## 2. tasks, инфраструктура: адаптер файлов чата и хранение черновика
> track: backend
> depends: 1
> specs: task-agent-tools → «Файлы из чата во вложениях задачи»
> arch: Services/ChatFiles; Entities/TaskBatchDraft
> files: backend/src/modules/tasks/infrastructure/chat-files.ts; backend/src/modules/tasks/infrastructure/task-batch-draft.repository.ts; backend/src/modules/tasks/tasks.module.ts; backend/src/modules/tasks/spec/infrastructure/**
> frames: —

- [ ] 2.1 TDD: `ChatFiles` (адаптер `ChatFilesPort`).
  - `findOwned` вызывает `FindOwnedFilesUseCase` с `ownerId` и `fileIds`. Чужие и несуществующие файлы в ответ не попадают. Удалённый по сроку файл возвращается со `status: 'expired'`; для этого сверить, как `FindOwnedFilesUseCase` отдаёт статус файла.
  - `open` вызывает `OpenFileForProcessingUseCase`, `null` пробрасывается как есть.

  Регистрация в `tasks.module.ts` (`FilesModule` уже импортирован). Тесты: `t/spec/infrastructure/chat-files.spec.ts` на двойниках use case'ов `files`. Реализация: `t/infrastructure/chat-files.ts`, `t/tasks.module.ts`.
- [ ] 2.2 TDD: `task-batch-draft.repository.ts` сохраняет и читает `files` у элемента и `attachments` у итога (zod-схемы хранения). Записи без этих полей читаются как пустые списки. Тесты: дополнить `t/infrastructure/task-batch-draft.repository.spec.ts` или новый `t/spec/infrastructure/task-batch-draft-files.spec.ts` (DB-тесты пропускаются без `PROGRAMS_ETL_TEST_ADMIN_URL`; чистые функции маппинга покрыть без БД). Реализация: `t/infrastructure/task-batch-draft.repository.ts`.

## 3. tasks, application: копирование файлов чата во вложения
> track: backend
> depends: 1
> specs: task-agent-tools → «Файлы из чата во вложениях задачи»
> arch: Services/storeAttachment; Services/AttachChatFilesUseCase
> files: backend/src/modules/tasks/application/store-attachment.ts; backend/src/modules/tasks/application/upload-attachment.use-case.ts; backend/src/modules/tasks/application/attach-chat-files.use-case.ts; backend/src/modules/tasks/tasks.module.ts; backend/src/modules/tasks/spec/application/**
> frames: —

- [ ] 3.1 TDD: `storeAttachment(deps, { taskId, name, contentType, stream, uploadedBy })` переносит из `UploadAttachmentUseCase` проверку лимита числа вложений, `FileStorage.save` с `maxBytes`, `TaskAttachment.create` и вставку. `UploadAttachmentUseCase` использует эту функцию, его поведение и существующие тесты не меняются. Тесты: `t/spec/application/store-attachment.spec.ts`; существующий `attachment.use-cases.spec.ts` зелёный. Реализация: `t/application/store-attachment.ts`, `t/application/upload-attachment.use-case.ts`.
- [ ] 3.2 TDD: `AttachChatFilesUseCase.execute(actor, taskId, fileIds, { accessChecked })`.
  - При `accessChecked: false` сначала `loadAccessibleTask(..., 'update')`. Недоступная задача даёт ту же ошибку, что `update_task`, и ни один файл не копируется.
  - Файлы обрабатываются по очереди: `findOwned(actor.userId)` → `open` → `storeAttachment`.
  - Причины ошибок: нет в `findOwned` — «файл не найден»; `expired` или `open` вернул `null` — «срок хранения истёк»; `AttachmentTooLargeError` — «превышен размер вложения (N МБ)»; `AttachmentLimitReachedError` — «достигнут лимит вложений задачи (N)».
  - Сбой одного файла не останавливает остальные. Результат — `AttachOutcome[]` в порядке `fileIds`. Логируются `taskId`, число прикреплённых и неудачных, без имён и содержимого.

  Тесты: `t/spec/application/attach-chat-files.use-case.spec.ts`. Сценарии: успех двух файлов, чужой файл, истёкший, слишком большой, лимит на третьем файле, нет прав при `accessChecked: false`. Двойники `ChatFilesPort` и `FileStorage` в `t/spec/support/`. Реализация: `t/application/attach-chat-files.use-case.ts`, регистрация в `t/tasks.module.ts`.

## 4. tasks, application: черновик и создание задач с файлами
> track: backend
> depends: 1, 3
> specs: task-agent-tools → «Файлы из чата во вложениях задачи»; task-agent-tools → «Создание задач списком»
> arch: Services/ProposeTasksUseCase; Services/CreateTasksFromDraftUseCase
> files: backend/src/modules/tasks/application/propose-tasks.use-case.ts; backend/src/modules/tasks/application/create-tasks-from-draft.use-case.ts; backend/src/modules/tasks/application/tasks-report-document.ts; backend/src/modules/tasks/spec/application/**
> frames: —

- [ ] 4.1 TDD: `ProposeTasksUseCase` принимает у элемента `fileIds?: string[]` и проверяет их через `ChatFilesPort.findOwned(actor.userId)`.
  - Неизвестный или чужой id даёт ошибку «файл не найден: <id>», черновик не сохраняется.
  - `expired` даёт ошибку «срок хранения истёк: <имя>».
  - В черновик кладутся `DraftFile` с именами, карточка получает `files: string[]` (имена).

  Тесты: `t/spec/application/propose-tasks-files.spec.ts`. Реализация: `t/application/propose-tasks.use-case.ts`.
- [ ] 4.2 TDD: `CreateTasksFromDraftUseCase` после создания каждой задачи с файлами вызывает `AttachChatFilesUseCase(..., { accessChecked: true })` и пишет `attachments` в элемент итога. Сбой файла не меняет статус задачи. Повторный вызов по уже созданному черновику файлы не копирует. Документ «Поставленные задачи» показывает прикреплённые файлы задачи. Тесты: `t/spec/application/create-tasks-from-draft-files.spec.ts`; существующие `create-tasks-from-draft.use-case.spec.ts` и `tasks-report-document.spec.ts` зелёные. Реализация: `t/application/create-tasks-from-draft.use-case.ts`, `t/application/tasks-report-document.ts`.

## 5. tasks, interface: инструменты, промпт, скилл
> track: backend
> depends: 2, 4
> specs: task-agent-tools → «Файлы из чата во вложениях задачи»; task-agent-tools → «Границы возможностей»
> arch: Services/task-tools.ts; Services/tasks-agent-prompt.ts, скилл task-creation
> files: backend/src/modules/tasks/interface/agent/task-tools.ts; backend/src/modules/tasks/interface/agent/tasks-agent-prompt.ts; backend/src/modules/tasks/interface/agent/skills/task-creation/SKILL.md; backend/src/modules/tasks/interface/agent/tasks-agent.capability.ts; backend/src/modules/tasks/spec/interface/**
> frames: —

- [ ] 5.1 TDD: инструменты.
  - `propose_tasks`: у элемента `fileIds` (описание: id из блоков `[Вложения]` сообщений пользователя или из строк «id=…» в ответах агентов), в карточке `files`.
  - `create_tasks`: у созданной задачи `attachments: { name, status, reason? }[]`.
  - Новый `attach_files_to_task({ taskId, fileIds })`: строгая zod-схема, не больше `maxFilesPerTask` id. Ответ `{ attached: [...] }` или `{ error }` с тем же `explain`, что у `update_task`.

  Тесты: `t/spec/interface/task-tools-files.spec.ts` (схемы, разбор ответов на двойниках use case'ов). Реализация: `t/interface/agent/task-tools.ts`, зависимости в `tasks-agent.capability.ts`.
- [ ] 5.2 TDD: промпт агента задач и скилл `task-creation`. Правила:
  - где брать fileId;
  - файлы перечисляются в карточке, правка набора файлов ведёт к новой карточке;
  - `attach_files_to_task` вызывается только после показа задачи и файлов и явного подтверждения;
  - о неприкреплённых файлах сообщается в итоге с причиной;
  - удалять и заменять вложения нельзя, это делается в приложении.

  Тесты: `t/spec/interface/tasks-agent-prompt-files.spec.ts` (ключевые фразы и имя инструмента); существующие тесты промпта и скилла зелёные (снимки обновить осознанно). Реализация: `t/interface/agent/tasks-agent-prompt.ts`, `t/interface/agent/skills/task-creation/SKILL.md`.

## 6. Интеграционная проверка и документация
> track: integration
> depends: 5
> specs: task-agent-tools → «Файлы из чата во вложениях задачи»
> arch: Services/AttachChatFilesUseCase; Services/CreateTasksFromDraftUseCase
> files: backend/src/modules/tasks/spec/e2e/**; backend/src/modules/tasks/README.md; backend/CLAUDE.md
> frames: —

- [ ] 6.1 TDD: сквозной сценарий на двойниках `files` и in-memory репозиториях (без модели).
  1. Файл чата пользователя → `propose_tasks` с `fileIds` → карточка с именем файла.
  2. `create_tasks` → задача создана, во вложениях копия с тем же именем и содержимым, итог `attached`.
  3. Второй сценарий: истёкший файл → задача создана, итог `failed` с причиной.
  4. Третий сценарий: `attach_files_to_task` к существующей задаче без права `update` → ошибка, вложений нет.

  Тесты: `t/spec/e2e/task-chat-attachments.e2e.spec.ts`.
- [ ] 6.2 Документация, без тестов. В `t/README.md` добавить раздел «Файлы из чата во вложениях задачи»: инструменты, причины отказа, копирование вместо ссылки, лимиты. В `backend/CLAUDE.md` добавить строку в раздел про агента задач или короткий раздел со ссылкой на README. Проверка: имена инструментов и причины совпадают с кодом.
- [ ] 6.3 Регрессия: `cd backend && npx vitest run src/modules/tasks` → `npm run typecheck` → `npm run lint` → полный `npm test` один раз. Вывод обрезать (`2>&1 | tail -40`).

## 7. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6

- [ ] 7.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 7.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

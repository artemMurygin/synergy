# Architecture: task-chat-attachments

## Scope
Только backend, модуль `backend/src/modules/tasks`: черновик, инструменты агента, use case копирования файла чата во вложение задачи, адаптер к модулю `files`. Модули `files`, `assistant` и клиенты не меняются.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `TaskBatchDraft` | existing | да | `items: DraftTaskItem[]` | Черновик списка задач; элементы получают файлы |
| `TaskAttachment` | existing | нет (в задаче) | `taskId`, `originalName`, `storageKey`, `sizeBytes`, `contentType`, `uploadedBy` | Вложение задачи; создаётся и из файла чата |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Черновик задач | `TaskBatchDraft` | `DraftTaskItem`, `DraftFile` | Не больше `maxFilesPerTask` файлов на карточку, без повторов `fileId` |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `DraftFile` | `fileId`, `name` | Файл карточки: имя для показа, id для копирования; непустые значения |
| `DraftTaskItem` | existing + `files: DraftFile[]` | Лимит и уникальность файлов в фабрике `DraftTaskItem.of` |
| `ChatFileRef` | `fileId`, `name`, `mediaType`, `sizeBytes`, `status: 'active' \| 'expired'` | Ответ порта о файле чата |
| `AttachOutcome` | `fileId`, `name`, `status: 'attached' \| 'failed'`, `reason: string \| null` | Итог по одному файлу для агента и отчёта |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `ChatFilesPort` | domain (порт) | Найти файлы чата владельца и открыть поток содержимого |
| `ChatFiles` | infrastructure | Адаптер `ChatFilesPort` поверх `FindOwnedFilesUseCase` и `OpenFileForProcessingUseCase` |
| `storeAttachment` | application (функция) | Общий путь загрузки: лимит числа, `FileStorage.save` с `maxBytes`, `TaskAttachment.create`, вставка; использует `UploadAttachmentUseCase` и `AttachChatFilesUseCase` |
| `AttachChatFilesUseCase` | application | Копирует файлы чата во вложения задачи по одному, собирает `AttachOutcome[]` |
| `ProposeTasksUseCase` | application, existing | Принимает `fileIds` у элементов, проверяет через `ChatFilesPort.findOwned`, кладёт `DraftFile` в черновик |
| `CreateTasksFromDraftUseCase` | application, existing | После создания каждой задачи вызывает `AttachChatFilesUseCase` (`accessChecked: true`), добавляет итог по файлам |
| `task-tools.ts` | interface, existing | `fileIds` в `propose_tasks`, файлы в карточке и итоге `create_tasks`, новый инструмент `attach_files_to_task` |
| `tasks-agent-prompt.ts`, скилл `task-creation` | interface, existing | Правила: где брать fileId, файлы в карточке, подтверждение, итог по неприкреплённым, запрет удаления |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `ChatFilesPort.findOwned` | `ownerId: string, fileIds: string[]` | `Promise<ChatFileRef[]>` | Только файлы владельца; отсутствующие не возвращаются |
| `ChatFilesPort.open` | `fileId: string` | `Promise<{ stream: Readable; contentType: string; sizeBytes: number } \| null>` | `null` — файл удалён |
| `storeAttachment` | `deps, { taskId, name, contentType, stream, uploadedBy }` | `Promise<TaskAttachment>` | Бросает `AttachmentLimitReachedError`, `AttachmentTooLargeError` |
| `AttachChatFilesUseCase.execute` | `actor: Actor, taskId: string, fileIds: string[], options: { accessChecked: boolean }` | `Promise<AttachOutcome[]>` | Без `accessChecked` проверяет право `update` (бросает как `update_task`) |
| `ProposeTasksUseCase.execute` | existing; элемент + `fileIds?: string[]` | existing; карточка + `files: string[]` | Неизвестный fileId → ошибка «файл не найден: <id>», черновик не сохраняется |
| `CreateTasksFromDraftUseCase.execute` | existing | existing; у созданной задачи `attachments: AttachOutcome[]` | Сбой файла не меняет статус задачи |
| `attach_files_to_task` | `{ taskId: string, fileIds: string[] }` | JSON `{ attached: AttachOutcome[] }` или `{ error }` | Только после подтверждения пользователем |

---

## Frontend — UI Model

Изменений нет: карточка и итог — текст ответа агента, вложения задачи показываются в приложении существующим списком.

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| — | — | — | — | — |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| — | — | — | — |

### Паттерны, которые нужно учесть при проектировании
Не применимо: фронтенд не меняется.

---

## Diagrams

### 1. Domain Entity Interaction
`TaskBatchDraft` → `DraftTaskItem` → `DraftFile[]`. При создании задача (`Task`) получает `TaskAttachment` на каждый успешно скопированный `DraftFile`; итог — `AttachOutcome[]`.
Miro link: `не создана`

### 2. External Modules Interaction
`tasks` (инструменты агента) → `AttachChatFilesUseCase` → `ChatFilesPort` → адаптер `ChatFiles` → `files` (`FindOwnedFilesUseCase`, `OpenFileForProcessingUseCase`) → S3 файлов чата; затем `FileStorage` → S3 `task-attachments/`. Всё синхронно внутри вызова инструмента.
Miro link: `не создана`

### 3. Layer Interaction — от Controller до Response
`create_tasks`:
1. `CreateTasksFromDraftUseCase` создаёт задачу.
2. Вызывает `AttachChatFilesUseCase(accessChecked: true)`. Для каждого `DraftFile`: `findOwned` → `open` → `storeAttachment`. Ошибки превращаются в `AttachOutcome` со статусом `failed`.
3. Итог задачи дополняется `attachments`.
4. Инструмент отдаёт JSON агенту.

`attach_files_to_task`: инструмент → `AttachChatFilesUseCase(accessChecked: false)`. Сначала `loadAccessibleTask(update)` (иначе ошибка как у `update_task`), затем шаг 2.
Miro link: `не создана`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — фронтенд не меняется
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (описаны текстом)
- [x] Пользователь подтвердил переход к tasks.md

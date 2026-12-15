# Architecture: office-documents-scripted-design

## Scope

Backend: модуль `agent-files` (удаление строгого создания документов, скиллы оформления, `run_script`, сверка рабочей папки, оценка оформления, проверка структуры OOXML, обработка ошибок проверки, промпты специалистов), `shared/agent-skills` (общий механизм скиллов), переход `tasks` и `portal` на него, `backend/werf.yaml`. Фронтенд не меняется.

Пути ниже — относительно `backend/src/modules/agent-files/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `VerificationLedger` | existing | да | без изменений полей | Шлюз публикации; `assertEditable` используется сверкой после скрипта |
| `WorkspaceSnapshot` | new (перенос из `feat/docs`) | да | `entries: Map<name, SnapshotEntry>` | Снимок рабочей папки до и после скрипта, `diff(after)`. `domain/workspace-snapshot.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Снимок рабочей папки | `WorkspaceSnapshot` | `SnapshotEntry`, `WorkspaceChanges` | После скрипта в папке только обычные файлы с допустимыми именами в пределах `WorkspaceLimits`; иначе откат изменений запуска |
| Журнал проверок запуска | `VerificationLedger` | `VerificationEntry`, `VerificationReport` | Без изменений; отчёт содержит оценку оформления |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `ScriptRequest` (new, перенос с изменениями) | `code?`, `fileName?` (ровно одно), `timeoutSec` (≤ максимума) | Проверка запроса модели; только JavaScript. `domain/script-request.ts` |
| `ScriptResult` (new, перенос) | `exitCode`, `output`, `truncated`, `timedOut`, `durationMs`, `changes: WorkspaceChanges`, `rolledBack?` | Результат для агента, `toText()`. `domain/script-result.ts` |
| `SnapshotEntry`, `WorkspaceChanges` (new, перенос) | `name`, `kind`, `sizeBytes`, `hash`; `created`, `modified`, `deleted`, `rejected` | Части снимка и разницы. `domain/workspace-snapshot.ts` |
| `ScriptExecutionLimits` (new) | `timeoutSec`, `timeoutMaxSec`, `memoryMb`, `outputMaxChars`, `maxConcurrent`, `queueWaitSec` | Проверка настроек. `domain/script-execution-limits.ts` |
| `DesignCriterion` (new) | `'hierarchy' \| 'readability' \| 'spacing' \| 'consistency' \| 'expressiveness' \| 'fitness'` | Закрытый список критериев. `domain/verification/design-assessment.ts` |
| `DesignAssessment` (new) | `scores: Record<DesignCriterion, 1..5>`, `recommendations: DocumentIssue[]`, `overall` (минимум) | Оценка оформления, `isBelow(threshold)`. `domain/verification/design-assessment.ts` |
| `VerificationReport` | existing, меняется | + `design?: DesignAssessment`, статус `design_issues`; `toText()` с оценкой и рекомендациями |
| `OoxmlStructureIssue` (new) | `reason` | Дефект «файл повреждён: …» как `DocumentIssue`. `domain/verification/document-issue.ts` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `createReadOnlySkillsMiddleware`, `assertSkillsPresent`, `ReadOnlyFilesystemBackend` | shared (new, перенос из `tasks`) | Скиллы только для чтения, несколько источников, проверка при старте. `backend/src/shared/agent-skills/read-only-skills.ts` |
| Скиллы документов | interface/assets (new) | `interface/agent/skills/{files/spreadsheet-design, files/document-design, presentations/presentation-design, scripts/office-scripts}/SKILL.md` + `references/*.md`; `skills/design-rubric.md` |
| `DocumentSkills` | interface (new) | Корень скиллов, источники по специалисту и флагу запуска, список обязательных. `interface/agent/document-skills.ts` |
| `ScriptRunnerPort` | domain port (new, перенос) | `run({ workspaceDir, scriptPath, timeoutSec }) → ScriptRunOutput`. `domain/ports/script-runner.port.ts` |
| `WorkspaceInspectorPort` | domain port (new, перенос) | `snapshot(dir)`, `backup(dir, names)`, `restore`, `remove`. `domain/ports/workspace-inspector.port.ts` |
| `RunScriptUseCase` | application (new, перенос с изменениями) | Слот → снимок и резервные копии → запуск → снимок → сверка (отклонённые, лимиты, `assertEditable`) → `ScriptResult`. `application/run-script.use-case.ts` |
| `NodeScriptRunner` (адаптер) | infrastructure (new) | `process.execPath --permission --allow-fs-read=<папка>,<библиотеки> --allow-fs-write=<папка> --max-old-space-size`, `env: { NODE_PATH }`, группа процессов, таймаут, голова и хвост вывода. `infrastructure/scripts/node-script-runner.ts`, `infrastructure/scripts/run-process.ts` |
| `DiskWorkspaceInspector` (адаптер) | infrastructure (new, перенос) | Снимок через `lstat` без следования ссылкам, хэши, копии и восстановление. `infrastructure/scripts/disk-workspace-inspector.ts` |
| `OoxmlValidatorPort`, `OoxmlPackageValidator` | domain port / infrastructure (new, перенос) | Структура пакета: архив, обязательные части, связи, разбор XML. `domain/ports/ooxml-validator.port.ts`, `infrastructure/ooxml-package-validator.ts` |
| `DocumentReviewPort`, `OpenAiDocumentReview` | domain port / infrastructure (existing, меняются) | Дефекты + `DesignAssessment` в одном вызове, критерии из `design-rubric.md`, Zod-схема ответа |
| `VerifyOfficeFileUseCase` | application (existing, меняется) | Структура OOXML до рендера; раздельные `try` для анализа PDF и ячеек; оценка оформления и порог; непредвиденные ошибки → `VerificationInternalError` |
| `createFileTools`, `createPresentationTools` | interface (existing, меняются) | + `run_script` (при включённом запуске); ошибки проверки текстом |
| `buildFilesAgentPrompt`, `buildPresentationsAgentPrompt` | interface (existing, меняются) | Сокращение до роли, инструментов, порядка проверки и ссылок на скиллы |
| `FilesAgentCapability`, `PresentationsAgentCapability` | interface (existing, меняются) | Подключают `createReadOnlySkillsMiddleware` со своими источниками |
| `AgentFilesModule`, `resolveAgentFilesSettings` | module/config (existing, меняются) | `scriptExecution.*` (профили), `reviewDesignMinScore`, провайдеры новых портов, `assertSkillsPresent` при старте |
| `tasks`, `portal` skills | existing, меняются | `tasks-agent-skills.ts`, `portal-agent-skills.ts` используют `shared/agent-skills` |
| `werf.yaml` | deploy (existing, меняется) | LibreOffice и шрифты в образе `app` |
| Строгое создание (удаляется) | domain/application/infrastructure/interface (existing, удаляется) | `pptx_create`, `xlsx_create`, `xlsx_write`, `xlsx_sheet_add`, `xlsx_sheet_remove`, `docx_create`; `domain/presentation/{grid-area,slide-element,slide-template,presentation-theme,text-fitter,presentation-planner,presentation-plan}.ts`; `TextMeasurePort`, `infrastructure/presentation/text-measure.ts`, `assets/fonts`; `PresentationPort.create`, `WordDocumentPort.create`, запись в `SpreadsheetPort`; `PresentationUseCases.create`, `DocxUseCases.create`, запись в `XlsxUseCases`; `presentationTheme` в конфиге |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `createReadOnlySkillsMiddleware` | `{ rootDir, sources: string[] }` | `AgentMiddleware[]` | `read_file` + skills middleware, запись запрещена |
| `assertSkillsPresent` | `rootDir, required: string[]` (пути `<source>/<name>`) | `void` | `InternalError` со списком отсутствующих |
| `DocumentSkills.sourcesFor` | `specialist: 'files' \| 'presentations', isScriptEnabled` | `string[]` | Источники скиллов специалиста |
| `RunScriptUseCase.execute` | `ctx, request: ScriptRequest` | `Promise<ScriptResult>` | Запуск и сверка |
| `ScriptRunnerPort.run` | `{ workspaceDir, scriptPath, timeoutSec }` | `Promise<{ exitCode, output, truncated, timedOut, durationMs }>` | Процесс скрипта |
| `WorkspaceInspectorPort.snapshot` | `dir` | `Promise<WorkspaceSnapshot>` | Снимок папки |
| `WorkspaceSnapshot.diff` | `after` | `WorkspaceChanges` | Разница снимков |
| `OoxmlValidatorPort.validate` | `{ file, kind: OfficeFileKind }` | `Promise<DocumentIssue[]>` | Дефекты структуры |
| `DocumentReviewPort.review` | `{ kind, images, rubric }` | `Promise<{ defects: DocumentIssue[], design: DesignAssessment }>` | Дефекты и оформление |
| `DesignAssessment.isBelow` | `threshold: number` | `boolean` | Итог ниже порога |
| `VerifyOfficeFileUseCase.execute` | `ctx, fileName` | `Promise<string>` | Отчёт; `VerificationInternalError` при непредвиденной ошибке |

---

## Frontend — UI Model

Изменений нет.

### Паттерны, которые нужно учесть при проектировании
Не применимо: фронтенд не меняется.

---

## Diagrams

Miro в этой сессии не авторизован, диаграммы не созданы; описания текстом.

### 1. Domain Entity Interaction
`WorkspaceSnapshot` 1→* `SnapshotEntry`; `diff` → `WorkspaceChanges` → `ScriptResult`. `VerificationReport` → `DocumentIssue`* (дефекты, включая структуру OOXML) + `DesignAssessment` (оценки по `DesignCriterion`, рекомендации `DocumentIssue`*).
Miro link: `не создана`

### 2. External Modules Interaction
`assistant` → `FilesAgentCapability` / `PresentationsAgentCapability` (`fork`, общий `ctx`) → `shared/agent-skills` (скиллы, только чтение) и инструменты `agent-files`; `RunScriptUseCase` → `NodeScriptRunner` → дочерний процесс `node --permission` (синхронно, таймаут); `VerifyOfficeFileUseCase` → `OoxmlPackageValidator` → `DocumentRenderer` (`soffice`) → `pdfjs` → `OpenAiDocumentReview` (OpenRouter); `tasks`, `portal` → `shared/agent-skills`.
Miro link: `не создана`

### 3. Layer Interaction — от Controller до Response
`run_script` (interface) → `ScriptRequest` (domain) → `RunScriptUseCase` (application): `RenderSemaphore.acquire` (отдельный экземпляр для скриптов) → `WorkspaceInspectorPort.snapshot` + `backup` → `ScriptRunnerPort.run` → `snapshot` → `WorkspaceSnapshot.diff` → удаление отклонённых → лимиты и `VerificationLedger.assertEditable` → откат при нарушении → `ScriptResult.toText()` агенту. `file_verify` → `VerifyOfficeFileUseCase` → `OoxmlValidatorPort` (дефекты структуры — без рендера) → `DocumentRendererPort` → `PageRasterizerPort` → `DeterministicChecks` → `DocumentReviewPort` (дефекты + оформление) → статус по дефектам и порогу → `VerificationLedger.recordCheck` → текст отчёта; непредвиденная ошибка → лог + `VerificationInternalError` с общим текстом.
Miro link: `не создана`

---

## Confirmation Checklist
- [ ] Названия entity/aggregate/VO согласованы
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы
- [ ] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию
- [ ] Пользователь подтвердил переход к tasks.md

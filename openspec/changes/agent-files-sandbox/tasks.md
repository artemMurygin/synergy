# Tasks: agent-files-sandbox

Обозначения: `af/` = `backend/src/modules/agent-files/`. Новые тесты кладём только в `af/spec/<слой>/...`: правило «Размещение тестов» из `.claude/rules/code-style.md`. Старые тесты рядом с кодом не переносим, если файл не правится. Тексты для модели и ошибки для агента пишем на русском. Модуль `assistant` не трогаем. Текст скриптов, их вывод и содержимое файлов в логи не попадают.

Интеграционные тесты с реальными `soffice`, `pdftoppm`, `python3` и `bwrap` пропускаются, если нужного бинарника нет в окружении (`describe.skipIf`), по образцу DB-тестов. Unit-тесты use case'ов работают на двойниках портов из `af/spec/support/`.

## 1. agent-files, домен: value objects, учёт папки, слоты, порты
> track: backend
> depends: —
> specs: agent-script-sandbox → «Запуск скрипта в рабочей папке»; agent-script-sandbox → «Лимиты скрипта»; agent-script-sandbox → «Лимиты рабочей папки при работе скриптов»; agent-document-verification → «Пересчёт формул xlsx»
> arch: Entities/RunWorkspace; Entities/RecalcRegistry; Value Objects/ScriptRequest; Value Objects/ScriptResult; Value Objects/SandboxLimits; Value Objects/IsolationMode; Value Objects/WorkspaceSnapshot; Value Objects/RecalcReport; Value Objects/PagePreview; Value Objects/PreviewReport; Value Objects/ConversionTarget; Value Objects/OoxmlProblem; Services/ExecutionSlots; Services/ScriptRunnerPort; Services/OfficeEnginePort; Services/OoxmlValidatorPort; Services/WorkspaceInspectorPort
> files: backend/src/modules/agent-files/domain/**; backend/src/modules/agent-files/spec/domain/**
> frames: —

- [ ] 1.1 TDD: value objects скрипта.
  - `ScriptRequest.of`: язык только `python` или `node`; ровно один из `code` или `file` (имя через `WorkspaceFileName.of`); код не пустой и не длиннее 100 000 символов; `timeoutSec` в пределах `1..max`.
  - `SandboxLimits.of`: значения положительные, `maxFileBytes` не больше лимита папки.
  - `IsolationMode`: только `strict` или `soft`.
  - `ScriptResult.of` обрезает вывод до `outputMaxChars` и оставляет начало и конец (по половине) с числом пропущенных символов.

  Тесты: `af/spec/domain/script-request.spec.ts`, `af/spec/domain/script-result.spec.ts`. Реализация: `af/domain/script-request.ts`, `af/domain/script-result.ts`, `af/domain/sandbox-limits.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 1.2 TDD: `WorkspaceSnapshot.diff(after)` возвращает созданные, изменённые (размер или mtime), удалённые и отклонённые записи. Отклоняются `symlink`, `dir` и имена, не проходящие `WorkspaceFileName.of`. `RunWorkspace.reconcile(before, after)` обновляет учёт (новые, изменённые, удалённые) и при превышении числа файлов или размера возвращает `overLimit` с лимитом, не меняя учёт до отката. После `close` метод бросает существующую ошибку закрытой папки. Тесты: `af/spec/domain/workspace-snapshot.spec.ts`, `af/spec/domain/run-workspace-reconcile.spec.ts`. Реализация: `af/domain/workspace-snapshot.ts`, `af/domain/run-workspace.ts`.
- [ ] 1.3 TDD: `ExecutionSlots(maxConcurrent)`.
  - `acquire(waitMs)` выдаёт не больше N одновременных слотов.
  - Очередь обслуживается FIFO.
  - Если время ожидания истекло, бросается `ExecutionBusyError` с текстом «сервис файлов занят, повторите позже».
  - `release` идемпотентен.

  Тесты: `af/spec/domain/execution-slots.spec.ts` (фейковые таймеры vitest). Реализация: `af/domain/execution-slots.ts`, ошибка в `af/domain/errors.ts`.
- [ ] 1.4 TDD: value objects проверок.
  - `RecalcReport`: `status` выводится из `totalErrors`; не больше `maxLocations` адресов на тип ошибки, остальные считаются в `omitted`; `notComputed` содержит `{ cell, reason }`.
  - `RecalcRegistry`: `record(name, contentHash, report)` и `lookup(name, contentHash)`. Если хэш другой, `lookup` возвращает `null`.
  - `ConversionTarget.for(sourceExt, target)` допускает только пары `xlsx | docx | doc | xls → pdf`, `doc → docx` и `xls → xlsx`, иначе ошибка с перечнем допустимых пар.
  - `PreviewReport` и `OoxmlProblem` — без логики.

  Тесты: `af/spec/domain/recalc-report.spec.ts`, `af/spec/domain/conversion-target.spec.ts`. Реализация: `af/domain/recalc-report.ts`, `af/domain/recalc-registry.ts`, `af/domain/conversion-target.ts`, `af/domain/preview-report.ts`, `af/domain/ooxml-problem.ts`.
- [ ] 1.5 Порты `ScriptRunnerPort`, `OfficeEnginePort`, `OoxmlValidatorPort`, `WorkspaceInspectorPort` (сигнатуры из architecture.md «Method Signatures») и новые ошибки домена `ScriptTimeoutError`, `ConversionFailedError` и `OfficeTimeoutError` (тексты из спеков). Без тестов: абстрактные классы и типы. Файлы: `af/domain/ports/script-runner.port.ts`, `office-engine.port.ts`, `ooxml-validator.port.ts`, `workspace-inspector.port.ts`, `af/domain/errors.ts`. Готово, когда typecheck проходит.

## 2. agent-files, конфиг и проверка окружения при старте
> track: backend
> depends: 1
> specs: agent-script-sandbox → «Изоляция процесса скрипта»; agent-script-sandbox → «Включение песочницы»
> arch: Services/SandboxProbe
> files: backend/src/modules/agent-files/agent-files.config.ts; backend/src/modules/agent-files/infrastructure/sandbox-probe.ts; backend/src/modules/agent-files/spec/config/**; backend/src/modules/agent-files/spec/infrastructure/sandbox-probe.spec.ts
> frames: —

- [ ] 2.1 TDD: блоки `sandbox` и `office` в `AGENT_FILES_CONFIG` (design.md D9):
  - profile production: `isolation: 'strict'`, `pythonBin: '/opt/agent-python/bin/python3'`, `nodeModulesDir: '/opt/agent-node/node_modules'`;
  - profile development: `isolation: 'soft'`, `pythonBin: 'python3'`, `nodeModulesDir` — каталог `node_modules` backend;
  - `resolveAgentFilesSettings` отдаёт `SandboxSettings` и `OfficeSettings` (`SandboxLimits` из домена);
  - `isolation: 'soft'` в production без `allowSoftInProduction` приводит к `sandboxAllowed: false`;
  - новых env нет.

  Тесты: `af/spec/config/agent-files.config.spec.ts`. Реализация: `af/agent-files.config.ts`.
- [ ] 2.2 TDD: `SandboxProbe.detect()` через внедряемую функцию запуска команд возвращает `SandboxCapabilities { strictAvailable, officeAvailable, pythonAvailable, nodeAvailable }`. Проверки:
  - `strictAvailable`: пробный `bwrap --unshare-all --die-with-parent true` с кодом 0;
  - `officeAvailable`: `soffice --version` и `pdftoppm -v`;
  - `pythonAvailable`: `<pythonBin> -c "import openpyxl, pandas, docx"`;
  - `nodeAvailable`: `node -e "require('docx'); require('exceljs')"` с `NODE_PATH`.

  Ошибки запуска дают `false`, а не исключение. Тесты: `af/spec/infrastructure/sandbox-probe.spec.ts` (фейковый runner). Реализация: `af/infrastructure/sandbox-probe.ts`.

## 3. agent-files, инфраструктура: запуск процессов и инспектор папки
> track: backend
> depends: 1
> specs: agent-script-sandbox → «Запуск скрипта в рабочей папке»; agent-script-sandbox → «Изоляция процесса скрипта»; agent-script-sandbox → «Лимиты скрипта»; agent-script-sandbox → «Лимиты рабочей папки при работе скриптов»
> arch: Services/ProcessScriptRunner; Services/DiskWorkspaceInspector
> files: backend/src/modules/agent-files/infrastructure/process-script-runner.ts; backend/src/modules/agent-files/infrastructure/sandbox-command.ts; backend/src/modules/agent-files/infrastructure/disk-workspace-inspector.ts; backend/src/modules/agent-files/infrastructure/disk-workspace-storage.ts; backend/src/modules/agent-files/spec/infrastructure/**
> frames: —

- [ ] 3.1 TDD: `buildSandboxCommand(mode, { workDir, execDir, interpreter, scriptPath, limits, nodeModulesDir })` — чистая функция, возвращает `{ command, args, env }`.
  - strict: `bwrap --unshare-all --die-with-parent --new-session --clearenv`, `--ro-bind` к `/usr`, `/lib`, `/etc/fonts`, каталогу Python и `nodeModulesDir`, `--bind workDir /work`, `--tmpfs /tmp`, `--proc /proc`, `--dev /dev`, `--chdir /work`, затем `prlimit` и `nice -n 10`.
  - soft: `prlimit --as --cpu --nofile --fsize` + `nice -n 10`.
  - env в обоих режимах только из белого списка (`PATH`, `HOME`, `TMPDIR`, `LANG`, `NODE_PATH`, `PYTHONDONTWRITEBYTECODE`), без единой переменной из `process.env`.

  Тесты: `af/spec/infrastructure/sandbox-command.spec.ts`, включая проверку, что секретная переменная из `process.env` не попадает в env. Реализация: `af/infrastructure/sandbox-command.ts`.
- [ ] 3.2 TDD: `ProcessScriptRunner.run`:
  - пишет код во временный файл в `execDir` и запускает команду из 3.1 с `detached: true`;
  - объединяет stdout и stderr с ограничением буфера (лишнее отбрасывается, но считается);
  - по таймауту убивает группу процессов (`process.kill(-pid, 'SIGKILL')`) и возвращает `timedOut: true`;
  - ненулевой код возвращается как результат.

  Тесты: `af/spec/infrastructure/process-script-runner.integration.spec.ts` в режиме soft на реальном `python3` и `node`. Сценарии:
  - скрипт создаёт файл;
  - исключение даёт traceback и ненулевой код;
  - бесконечный цикл с дочерним процессом убит вместе с потомком;
  - в выводе `env` нет секрета.

  Тест пропускается без `python3` и `prlimit`. Strict-сценарии (сеть недоступна, `/app` не виден) — отдельный `describe.skipIf(!bwrap)`.
- [ ] 3.3 TDD: `DiskWorkspaceInspector`:
  - `snapshot` через `lstat` без перехода по ссылкам, с видами `file | symlink | dir | invalid-name`;
  - `removeEntries` удаляет ссылки и каталоги рекурсивно, но только внутри папки запуска (`realpath`-проверка как в `DiskWorkspaceStorage`);
  - `execDir` и `clearExecDir` для `<root>/<uuid>.exec`.

  Подметание при старте в `DiskWorkspaceStorage` удаляет и устаревшие `.exec`-каталоги. Тесты: `af/spec/infrastructure/disk-workspace-inspector.spec.ts` (временный каталог: ссылка на `/etc/passwd`, вложенный каталог, имя с `..`). Реализация: `af/infrastructure/disk-workspace-inspector.ts`, `af/infrastructure/disk-workspace-storage.ts`.

## 4. agent-files, инфраструктура: LibreOffice и poppler
> track: backend
> depends: 1
> specs: agent-document-verification → «Пересчёт формул xlsx»; agent-document-verification → «Просмотр отрисованного документа»; agent-office-documents → «Конвертация документов»
> arch: Services/LibreOfficeEngine
> files: backend/src/modules/agent-files/infrastructure/libreoffice-engine.ts; backend/src/modules/agent-files/infrastructure/libreoffice-profile.ts; backend/src/modules/agent-files/infrastructure/xlsx-cached-values.ts; backend/src/modules/agent-files/infrastructure/poppler-renderer.ts; backend/src/modules/agent-files/spec/infrastructure/**
> frames: —

- [ ] 4.1 TDD: `createLibreOfficeProfile(dir)` пишет `registrymodifications.xcu`:
  - пересчёт OOXML и ODS при загрузке «всегда»;
  - `MacroSecurityLevel` = 3 («очень высокий»), макросы отключены;
  - внешние ссылки не обновляются.

  `runSoffice(args, { timeoutMs, execDir })` всегда запускается с `--headless --norestore --nolockcheck -env:UserInstallation=file://<execDir>/lo-<uuid>`, профиль удаляется в `finally`. По таймауту группа процессов убивается, бросается `OfficeTimeoutError`. В strict-режиме, когда bwrap доступен, вызов оборачивается через `buildSandboxCommand` без сети. Тесты: `af/spec/infrastructure/libreoffice-profile.spec.ts` (содержимое xcu разбирается XML-парсером и содержит нужные ключи). Реализация: `af/infrastructure/libreoffice-profile.ts`, `af/infrastructure/libreoffice-engine.ts`.
- [ ] 4.2 TDD: `transferCachedValues(original: Buffer, recalculated: Buffer, maxLocations)` → `{ data: Buffer, report: RecalcReport }`.
  - Для каждой ячейки с `<f>` в листах исходника берётся значение и тип из пересчитанной копии; в XML исходника обновляются `<v>` и `t` (`n`, `str`, `b`, `e`).
  - Остальные части ZIP копируются без изменений, без перепаковки содержимого: сравнение по байтам всех частей, кроме `xl/worksheets/*.xml`.
  - Ошибки `#REF!`, `#DIV/0!` и другие собираются с адресами `Лист!A1`.
  - `notComputed` содержит `#NAME?` у формул с функциями `_xlfn.XLOOKUP|XMATCH|SORT|FILTER|UNIQUE|SEQUENCE|LET|LAMBDA` и формулы со ссылкой `[n]` на внешнюю книгу.

  Тесты: `af/spec/infrastructure/xlsx-cached-values.spec.ts` на фикстурах, собранных exceljs в тесте (исходник без `<v>` и «пересчитанная» копия с `<v>`). Реализация: `af/infrastructure/xlsx-cached-values.ts`.
- [ ] 4.3 TDD: `LibreOfficeEngine`.
  - `recalc`: копия в `execDir` → `--convert-to xlsx` → `transferCachedValues` → атомарная запись исходника через `WorkspaceStoragePort.write`.
  - `convert`: `--convert-to pdf | docx | xlsx` → результат под `outName`.
  - `render`: `--convert-to pdf` → `pdfinfo` (число страниц) → `pdftoppm -png -r <dpi> -f -l` и `pdftotext -f -l` по запрошенным страницам. PNG только в памяти.
  - Повреждённый файл даёт `ConversionFailedError` («не удалось сконвертировать: файл повреждён»).

  Тесты: `af/spec/infrastructure/libreoffice-engine.integration.spec.ts` (пропуск без `soffice` и `pdftoppm`). Сценарии:
  - книга с `=SUM` и `=B2/C2` при пустой `C2` → `success` для суммы и `#DIV/0!` с адресом;
  - docx из двух страниц → `pageCount: 2` и PNG-сигнатура;
  - doc → docx;
  - xls с макросом конвертируется без выполнения;
  - мусорный файл → ошибка.

  Реализация: `af/infrastructure/libreoffice-engine.ts`, `af/infrastructure/poppler-renderer.ts`.

## 5. agent-files: проверка OOXML и публикация
> track: backend
> depends: 1
> specs: agent-document-verification → «Проверка структуры файла при публикации»; agent-workspace → «Публикация файла в ответ»
> arch: Services/OoxmlPackageValidator; Services/PublishFileUseCase; Entities/RecalcRegistry
> files: backend/src/modules/agent-files/infrastructure/ooxml-package-validator.ts; backend/src/modules/agent-files/application/publish-file.use-case.ts; backend/src/modules/agent-files/spec/infrastructure/ooxml-package-validator.spec.ts; backend/src/modules/agent-files/spec/application/publish-file-verification.spec.ts
> frames: —

- [ ] 5.1 TDD: `OoxmlPackageValidator.validate(data, kind, ignoreCells?)`:
  - не ZIP или zip-бомба (`assertZipWithinLimits`) → `not-zip`;
  - нет `[Content_Types].xml`, `_rels/.rels` или главной части (`xl/workbook.xml` либо `word/document.xml`) или нет частей, на которые ссылаются связи → `missing-part`;
  - XML части не разбирается (`parseXml`) → `bad-xml` с именем части;
  - для xlsx ячейки с `<f>` без `<v>`, кроме `ignoreCells`, → `uncalculated-formulas` с числом и первыми адресами.

  Тесты: `af/spec/infrastructure/ooxml-package-validator.spec.ts` (фикстуры собираются в тесте: корректные xlsx и docx от exceljs и docx, испорченный `document.xml`, удалённая часть, формула без значения). Реализация: `af/infrastructure/ooxml-package-validator.ts`.
- [ ] 5.2 TDD: `PublishFileUseCase` для xlsx и docx вызывает валидатор. Порядок:
  1. `ignoreCells` берутся из `notComputed` отчёта `RecalcRegistry` по текущему хэшу.
  2. При проблемах публикация отклоняется с текстом («файл повреждён: …», «пересчитайте формулы перед публикацией (xlsx_recalc): N ячеек без значений, например Лист!B5»), в хранилище ничего не уходит.
  3. При `totalErrors > 0` в отчёте по текущему хэшу результат получает `warnings: ["в книге осталось N ошибок формул: …"]`.

  Без настроенного `OoxmlValidatorPort` (`office.enabled: false`) проверка формул не выполняется, структурная проверка остаётся. Существующие тесты публикации зелёные. Тесты: `af/spec/application/publish-file-verification.spec.ts`. Реализация: `af/application/publish-file.use-case.ts`.

## 6. agent-files, application: use case'ы песочницы и проверок
> track: backend
> depends: 1
> specs: agent-script-sandbox → «Запуск скрипта в рабочей папке»; agent-script-sandbox → «Лимиты скрипта»; agent-script-sandbox → «Лимиты рабочей папки при работе скриптов»; agent-document-verification → «Пересчёт формул xlsx»; agent-document-verification → «Просмотр отрисованного документа»; agent-office-documents → «Конвертация документов»
> arch: Services/RunScriptUseCase; Services/RecalcXlsxUseCase; Services/PreviewFileUseCase; Services/ConvertFileUseCase
> files: backend/src/modules/agent-files/application/run-script.use-case.ts; backend/src/modules/agent-files/application/recalc-xlsx.use-case.ts; backend/src/modules/agent-files/application/preview-file.use-case.ts; backend/src/modules/agent-files/application/convert-file.use-case.ts; backend/src/modules/agent-files/spec/application/**; backend/src/modules/agent-files/spec/support/**
> frames: —

- [ ] 6.1 TDD: `RunScriptUseCase.execute(ctx, request)`. Порядок:
  1. `slots.acquire`.
  2. Снимок до запуска.
  3. `runner.run`.
  4. Снимок после запуска.
  5. `reconcile`: при `overLimit` → `removeEntries` созданных и изменённых и ошибка с лимитом; отклонённые удаляются с пометкой в `changes.rejected`.
  6. `clearExecDir` и `release` в `finally`, в том числе при исключении runner.

  Лог содержит язык, длительность, код и размер вывода, но не код скрипта и не вывод. Двойники `FakeScriptRunner` и `FakeWorkspaceInspector` кладём в `af/spec/support/`. Тесты: `af/spec/application/run-script.use-case.spec.ts`. Сценарии:
  - успех с созданным файлом;
  - ненулевой код;
  - таймаут;
  - превышение размера папки с откатом;
  - симлинк;
  - занятые слоты.

  Реализация: `af/application/run-script.use-case.ts`.
- [ ] 6.2 TDD: `RecalcXlsxUseCase`: файл должен быть xlsx, иначе «ожидался xlsx». Шаги: слот → `engine.recalc` → `RunWorkspace.resize` по новому размеру → `RecalcRegistry.record` с хэшем нового содержимого. Сбой движка возвращается ошибкой, отличимой от `errors_found`. Тесты: `af/spec/application/recalc-xlsx.use-case.spec.ts`. Реализация: `af/application/recalc-xlsx.use-case.ts`.
- [ ] 6.3 TDD: `PreviewFileUseCase`:
  - страницы по умолчанию `1..previewMaxPages`, явный список обрезается до лимита, номера за пределами `pageCount` отбрасываются с пометкой;
  - при наличии `VisionPort` каждая PNG уходит в `describe` с фиксированным вопросом о вёрстке и вопросом агента, если он задан;
  - без vision возвращаются текст страниц и `visionAvailable: false`;
  - сбой vision на одной странице не валит остальные, у такой страницы `description: null` с пометкой;
  - картинки в результат не попадают.

  Тесты: `af/spec/application/preview-file.use-case.spec.ts`. Реализация: `af/application/preview-file.use-case.ts`.
- [ ] 6.4 TDD: `ConvertFileUseCase`: `ConversionTarget.for` → имя результата `<база>.<ext>` через `RunWorkspace.freeName` → слот → `engine.convert` → регистрация размера в `RunWorkspace` с проверкой лимитов (при превышении результат удаляется и возвращается ошибка с лимитом). Исходник не меняется. Тесты: `af/spec/application/convert-file.use-case.spec.ts`. Реализация: `af/application/convert-file.use-case.ts`.

## 7. agent-files, interface: инструменты, промпт, сборка модуля
> track: backend
> depends: 2, 3, 4, 5, 6
> specs: agent-script-sandbox → «Включение песочницы»; agent-script-sandbox → «Изоляция процесса скрипта»; agent-document-verification → «Порядок проверки в работе агента»; agent-office-documents → «Создание и правка документов скриптом»
> arch: Services/file-tools.ts; Services/files-agent-guide.ts; Services/SandboxProbe
> files: backend/src/modules/agent-files/interface/agent/file-tools.ts; backend/src/modules/agent-files/interface/agent/files-agent-prompt.ts; backend/src/modules/agent-files/interface/agent/files-agent-guide.ts; backend/src/modules/agent-files/interface/agent/files-agent.capability.ts; backend/src/modules/agent-files/agent-files.module.ts; backend/src/modules/agent-files/spec/interface/**
> frames: —

- [ ] 7.1 TDD: инструменты в `file-tools.ts`, строгие zod-схемы, описания на русском:
  - `run_script({ language, code?, file?, timeoutSec? })` — ответ: код, вывод, пометка обрезки, списки `created`, `modified`, `rejected`;
  - `xlsx_recalc({ file })` — JSON-сводка `RecalcReport`;
  - `file_preview({ file, pages?, question? })`;
  - `file_convert({ file, target })`.

  Ошибки домена возвращаются агенту текстом. Регистрация зависит от условий:
  - `run_script` — только при `sandbox.enabled && sandboxAllowed` и доступном выбранном режиме (`strictAvailable` для strict) и интерпретаторе;
  - остальные три — только при `office.enabled && officeAvailable`.

  `publish_file` показывает `warnings`. Тесты: `af/spec/interface/file-tools-sandbox.spec.ts` (набор инструментов при разных `SandboxCapabilities` и конфиге, разбор ответов на двойниках use case'ов). Реализация: `af/interface/agent/file-tools.ts`.
- [ ] 7.2 TDD: `files-agent-guide.ts` по design.md D7. Блоки промпта:
  - «задача → подход»;
  - требования к результату;
  - подводные камни openpyxl;
  - подводные камни docx-js и python-docx;
  - обязательный цикл «скрипт → xlsx_recalc → file_preview → исправить → publish_file»;
  - безопасность.

  `buildFilesAgentPrompt({ visionEnabled, sandboxEnabled, officeEnabled })` включает только блоки доступных инструментов: без песочницы о `run_script` не упоминается, без office — о пересчёте и просмотре. Тесты: `af/spec/interface/files-agent-prompt.spec.ts` (наличие и отсутствие ключевых фраз и имён инструментов на 4 сочетания флагов). Реализация: `af/interface/agent/files-agent-guide.ts`, `af/interface/agent/files-agent-prompt.ts`.
- [ ] 7.3 TDD: сборка в `agent-files.module.ts`:
  - провайдеры портов: `ProcessScriptRunner`, `LibreOfficeEngine`, `OoxmlPackageValidator`, `DiskWorkspaceInspector`;
  - один экземпляр `ExecutionSlots` на процесс, `RecalcRegistry` на запуск (через `AgentRunContext`, по образцу `published-file-registry`);
  - `SandboxProbe.detect()` один раз при инициализации модуля, итог пишется в лог (`info` — доступно, `warn` — strict недоступен в production);
  - `FilesAgentCapability` получает флаги для промпта.

  Тесты: `af/spec/interface/agent-files-module-sandbox.spec.ts` (модуль поднимается с фейковым probe; без strict в production `run_script` нет, остальные инструменты есть). Реализация: `af/agent-files.module.ts`, `af/interface/agent/files-agent.capability.ts`.

## 8. Образ и helm
> track: backend
> depends: —
> specs: agent-script-sandbox → «Изоляция процесса скрипта»; agent-script-sandbox → «Запуск скрипта в рабочей папке»
> arch: —
> files: backend/Dockerfile; backend/docker/agent-python-requirements.txt; backend/docker/agent-node/package.json; backend/docker/agent-node/package-lock.json; backend/.helm/templates/38-app.yaml
> frames: —

- [ ] 8.1 Образ, без тестов: сборка образа, проверка — команда ниже.
  - Стадия `agent-python`: `python3 -m venv /opt/agent-python` и `pip install --no-cache-dir -r docker/agent-python-requirements.txt` (закреплённые `openpyxl`, `pandas`, `python-docx`, `lxml`).
  - Стадия `agent-node`: `npm ci` в `docker/agent-node` с `docx` и `exceljs` тех же версий, что в `backend/package.json`, результат в `/opt/agent-node/node_modules`.
  - В runtime: `apk add libreoffice-calc libreoffice-writer poppler-utils python3 bubblewrap util-linux-misc font-liberation font-dejavu` и копирование `/opt/agent-python` и `/opt/agent-node`. В комментарии указать, зачем каждый пакет.

  Проверка: `docker build -t backend-sandbox-check backend/` и `docker run --rm backend-sandbox-check sh -c 'soffice --version && pdftoppm -v && /opt/agent-python/bin/python3 -c "import openpyxl,pandas,docx" && NODE_PATH=/opt/agent-node/node_modules node -e "require(\"docx\");require(\"exceljs\")" && bwrap --version'`. Размер образа до и после записать в отчёт.
- [ ] 8.2 Helm, без тестов: шаблон. В `backend/.helm/templates/38-app.yaml` добавить:
  - `volumes: emptyDir { sizeLimit }` с `volumeMounts` на `/app/data/agent-workspaces`;
  - `resources.requests/limits.ephemeral-storage` из `$globals.resources` с `default`, чтобы шаблон не ломался без новых значений в GitLab `values.yaml`.

  `values.yaml` не трогать и не коммитить: он с секретами. `securityContext` и seccomp для bwrap не добавлять, это решат позже (design.md, Migration Plan). Проверка: `helm template` с пустыми новыми значениями рендерится без ошибок, если helm установлен; иначе пометить в отчёте как непроверенное.

## 9. Интеграционная проверка и документация
> track: integration
> depends: 7, 8
> specs: agent-script-sandbox → «Запуск скрипта в рабочей папке»; agent-document-verification → «Проверка структуры файла при публикации»; agent-office-documents → «Создание и правка документов скриптом»
> arch: Services/RunScriptUseCase; Services/RecalcXlsxUseCase; Services/PreviewFileUseCase; Services/PublishFileUseCase
> files: backend/src/modules/agent-files/spec/e2e/**; backend/src/modules/agent-files/README.md; backend/CLAUDE.md
> frames: —

- [ ] 9.1 TDD: сквозной сценарий на реальных адаптерах в soft-режиме (пропуск без `python3`, `soffice`, `pdftoppm`):
  1. `run_script` (Python, openpyxl) создаёт `sales.xlsx` с формулами итогов.
  2. `publish_file` отклонён: «пересчитайте формулы».
  3. `xlsx_recalc` → `success`.
  4. `file_preview` с фейковым vision → описание страницы.
  5. `publish_file` → файл в `ctx.attachments`, событие `file-attached`.
  6. После `ctx.finish()` папка и `.exec` удалены.

  Второй сценарий: `run_script` (Node, docx) → docx → `file_convert` в PDF → публикация. Тесты: `af/spec/e2e/sandbox-flow.e2e.spec.ts`. Двойники `files` и vision — как в существующем `agent-files.e2e.spec.ts`.
- [ ] 9.2 Документация, без тестов. В `af/README.md` обновить:
  - разделы «Инструменты» (новые инструменты), «Ограничения» (вместо «кода и shell не выполняет»), «Безопасность» (режимы strict и soft, почему soft запрещён в production, требования к seccomp и user namespaces);
  - новые разделы «Песочница» и «Проверки»;
  - таблицу настроек `sandbox.*` и `office.*`, локальный запуск на macOS (`brew install --cask libreoffice`, `brew install poppler`, `pip install openpyxl pandas python-docx`), откат флагами.

  В `backend/CLAUDE.md` добавить короткий раздел «Песочница специалиста по файлам (`src/modules/agent-files`)»: что включено, флаги отката, ссылка на README, команда сквозного теста. Проверка: ссылки и имена настроек совпадают с кодом (`grep` по `agent-files.config.ts`).
- [ ] 9.3 Регрессия: `cd backend && npx vitest run src/modules/agent-files` → `npm run typecheck` → `npm run lint` → полный `npm test` один раз. Вывод обрезать (`2>&1 | tail -40`), пропущенные интеграционные тесты перечислить с причиной.

## 10. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9

- [ ] 10.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 10.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

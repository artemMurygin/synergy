## Context

После `office-documents-libreoffice` (архив `2026-12-15-office-documents-libreoffice`) в `backend/src/modules/agent-files` есть: специалисты `files` и `presentations` (`createAgent`, режим `fork`, общий `AgentRunContext`), рабочая папка запуска, строгие инструменты, проверка `file_verify` (рендер LibreOffice → `pdfjs` → модель оценки) и шлюз `publish_file` по хэшу содержимого (`VerificationLedger`). Причины изменения — proposal.md, «Why».

Механизм скиллов уже есть у агентов `tasks` (`tasks/interface/agent/tasks-agent-skills.ts`) и `portal` (`portal-agent-skills.ts`): `createSkillsMiddleware` из `deepagents` поверх `FilesystemBackend` только для чтения и `createFilesystemMiddleware` с одним `read_file`; `SKILL.md` копируются в сборку как ассеты `nest-cli.json`; при старте проверяется наличие обязательных скиллов.

Ветка `feat/docs` (change `agent-files-sandbox`, не влит) содержит запуск скриптов Python и Node: `ScriptRunnerPort`, `run-process.ts` (процесс в своей группе, убийство группы по таймауту, ограничение вывода), `process-script-runner.ts`, `WorkspaceSnapshot` и `disk-workspace-inspector.ts` (снимок папки до и после, сверка), `RunScriptUseCase`, `OoxmlPackageValidator`.

Ограничения: образ собирает werf (`backend/werf.yaml`, `Dockerfile` исключён); Node 26; правила кода — `.claude/rules/code-style.md`.

## Goals / Non-Goals

**Goals:**
- Профессиональное оформление pptx, docx, xlsx за счёт кода на библиотеках и правил в скиллах.
- Модель оценки различает «сломано» и «некрасиво» и требует доработки оформления.
- Скрипт модели не получает сеть, секреты backend и файлы вне рабочей папки — в пределах возможностей модели разрешений Node; создание документов выключается одним флагом.
- Один подход к созданию документов: строгие инструменты создания удаляются.
- LibreOffice работает на стендах.

**Non-Goals:**
- Python, pandas, poppler, `bubblewrap`, отдельный под изоляции (следующий change), облачные песочницы.
- Запасной путь создания документов без скриптов.
- Нативные диаграммы Excel; инструменты `xlsx_recalc`, `file_preview`, `file_convert` из `feat/docs`.
- Изменение клиента и HTTP API.

## Decisions

### D1. Скиллы — общий механизм в `shared`, папки по специалистам
Функции `createReadOnlySkillsMiddleware({ rootDir, sources })` и `assertSkillsPresent(rootDir, required)` переносятся из `tasks` в `backend/src/shared/agent-skills/`; `tasks` и `portal` переходят на них без изменения поведения. Скиллы документов лежат в `agent-files/interface/agent/skills/`:
- `files/spreadsheet-design/`, `files/document-design/` — специалист по файлам;
- `presentations/presentation-design/` — специалист по презентациям;
- `scripts/office-scripts/` — общий скилл написания скриптов, подключается обоим только при включённом `run_script`;
- `design-rubric.md` в корне — критерии оценки оформления (не скилл).

Специалист получает бэкенд с корнем `skills/` и источники (по коду `deepagents` 1.16 каждый источник сканируется отдельно, папки без `SKILL.md` и отдельные файлы пропускаются, поэтому `design-rubric.md` не становится скиллом, но читается `read_file`) `['/files', '/scripts']` или `['/presentations', '/scripts']` (без `/scripts`, если запуск выключен). Каждый скилл — `SKILL.md` (когда применять, принципы, порядок работы, ссылки) и `references/*.md` (палитры и типографика, рецепты и подводные камни `pptxgenjs`, `docx`, `exceljs`, обработка данных на JS), которые агент читает `read_file` по ссылкам из `SKILL.md`. Альтернатива — правила в промптах: раздувают промпт каждого вызова и не делятся по темам.

### D2. `run_script` — отдельный процесс `node --permission`
Скрипт (текст пишется во временный `.cjs` в служебной подпапке рабочей папки или берётся файл папки) запускается `process.execPath --permission --allow-fs-read=<рабочая папка>,<каталог библиотек> --allow-fs-write=<рабочая папка> --max-old-space-size=<лимит> <скрипт>` с `cwd` = рабочая папка, `env` = `{ NODE_PATH: <каталог библиотек> }` и ничего больше, `detached: true`. Флаги `--allow-net`, `--allow-child-process`, `--allow-worker`, `--allow-addons` не передаются, поэтому по документации Node 26 сеть, дочерние процессы, потоки и нативные модули запрещены. Каталог библиотек — `node_modules` backend (в образе `/app/node_modules`), путь определяется через `require.resolve` пакета `exceljs` при старте; в нём нет секретов. Чтение `/proc`, `/app/.env` и `dist` запрещено моделью разрешений. Таймаут по умолчанию 60 с (максимум 180 с), убийство группы `SIGKILL`; вывод — голова и хвост в пределах `outputMaxChars`. Обвязка процесса и ограничение вывода переносятся из `feat/docs` (`run-process.ts`, `process-script-runner.ts`) с удалением Python и `bubblewrap`. Альтернативы: `isolated-vm` (сильнее, но библиотеки нужно бандлить, файлы — через мосты; отложено), `bubblewrap` (требует seccomp от админов; следующий change вместе с отдельным подом).

Граница доверия: документация Node прямо называет модель разрешений «ремнём безопасности», а не защитой от вредоносного кода. Поэтому — D3.

### D3. Включение и аварийный выключатель
`AGENT_FILES_CONFIG`: `scriptExecution.enabled` — `true` в `development` и `production` (решение пользователя: на проде включено сразу, риск принят). Выключение — смена значения в профиле и деплой. При выключенном запуске `run_script` не регистрируется, источник `/scripts` скиллов не подключается, промпты переключаются на вариант «создание документов сейчас недоступно, можно прочитать и поправить приложенный файл». Чтение, `docx_edit`, `pptx_edit`, `file_verify`, `publish_file` работают в обоих состояниях. Альтернатива — переключатель между скриптами и старыми инструментами: два пути создания нужно поддерживать и тестировать, пользователь выбрал один.

### D10. Удаление строгого создания
Удаляются инструменты `pptx_create`, `xlsx_create`, `xlsx_write`, `xlsx_sheet_add`, `xlsx_sheet_remove`, `docx_create`; домен сетки и подгонки (`GridArea`, `SlideElement`, `SlideTemplate`, `PresentationTheme`, `TextFitter`, `PresentationPlanner`, `PresentationPlan`), `TextMeasurePort` и `TextMeasure`, шрифты `assets/fonts` и их ассет в `nest-cli.json`, настройка `presentationTheme`, методы создания в портах `PresentationPort` (`create`), `WordDocumentPort` (`create`) и записи в `SpreadsheetPort`, соответствующие use case'ы и тесты. `pptxgenjs` остаётся зависимостью — им пользуются скрипты. Чтение и точечная правка (`*_read`, `xlsx_inspect`, `docx_edit`, `pptx_edit`) и `ExcelJsSpreadsheet.cellValues` для проверки остаются.

### D4. Сверка рабочей папки после скрипта
Из `feat/docs`: `WorkspaceSnapshot` до и после запуска (имена, размеры, хэши, вид записи), `diff` → созданные, изменённые, удалённые, отклонённые (каталоги, ссылки, недопустимые имена). Отклонённые удаляются; при превышении `WorkspaceLimits` созданные этим запуском удаляются, изменённые восстанавливаются из копий, снятых перед запуском (копируются только файлы, которые скрипт может изменить, — все файлы папки, она ограничена 100 МБ и 20 файлами). Изменённые файлы с исчерпанным лимитом кругов (`VerificationLedger.assertEditable`) восстанавливаются, агент получает ошибку. Переименования журнала не отслеживаются: скрипт, переименовавший файл, даёт «удалён + создан», новый файл требует проверки. Шлюз публикации работает по хэшу, поэтому любой изменённый скриптом файл требует проверки без доработки шлюза.

### D5. Оценка оформления в том же вызове модели
`DocumentReviewPort.review` возвращает `{ defects: DocumentIssue[], design: { scores: Record<DesignCriterion, 1..5>, recommendations: DocumentIssue[] } }`. Критерии — `hierarchy`, `readability`, `spacing`, `consistency`, `expressiveness`, `fitness`; их описания берутся из `skills/design-rubric.md` (один источник для модели оценки и скиллов, скиллы ссылаются на него). Итог — минимум оценок; порог `reviewDesignMinScore` (по умолчанию 4) в конфиге. Статус: дефекты → «есть замечания»; без дефектов и итог ниже порога → «есть замечания по оформлению»; иначе «принято». Ответ модели валидируется Zod-схемой; невалидный ответ — `DocumentReviewUnavailableError` (как недоступность). Альтернатива — второй вызов модели только для дизайна: дороже и дольше без выигрыша.

### D6. Проверка структуры OOXML
`OoxmlPackageValidator` из `feat/docs` (архив, обязательные части по виду файла, связи `.rels` на существующие части, разбор XML) вызывается в `VerifyOfficeFileUseCase` до рендера; нарушение — детерминированный дефект «файл повреждён: <причина>», рендер не выполняется. Проверку «формулы без значений» из `feat/docs` не берём: пересчёт делает LibreOffice.

### D7. Непредвиденные ошибки проверки
В `VerifyOfficeFileUseCase` в «визуальная оценка не выполнена» превращаются только `RenderUnavailableError`, `RenderTimeoutError`, `DocumentReviewUnavailableError`; ошибки чтения пересчитанной книги и анализа PDF выполняются в отдельных `try`, чтобы доступные детерминированные проверки не терялись (замечание ревью прошлого change). Прочие ошибки логируются (`err`, `fileName` без содержимого) и пробрасываются как `VerificationInternalError` с общим текстом; журнал проверку не записывает.

### D8. LibreOffice в `werf.yaml`
В образ `app`, `shell.beforeInstall`: `apk add --no-cache ffmpeg tini libreoffice-writer libreoffice-calc libreoffice-impress font-dejavu font-noto font-carlito font-liberation` (имена сверены `apk search` в прошлом change). `Dockerfile` остаётся для локального `docker compose`.

### D9. Промпты специалистов
Промпты сокращаются до роли, инструментов, порядка «собрать → `file_verify` → доработать → `file_verify` → `publish_file`» и правила «перед работой с видом документа прочитай соответствующий скилл»; правила оформления и подводные камни библиотек — только в скиллах. Снапшот-тесты промптов обновляются.

## Risks / Trade-offs

- [Модель разрешений Node обходится вредоносным кодом (prompt injection из файла пользователя), в том числе на проде с настоящими секретами и данными] → **риск принят пользователем**; пустое окружение процесса, нет сети, дочерних процессов и нативных модулей по флагам, чтение только рабочей папки и библиотек; аварийный выключатель `scriptExecution.enabled`; следующий change — отдельный под без секретов и без сети.
- [Выключение запуска скриптов убирает создание документов целиком] → осознанное решение: один путь создания; чтение, правка на месте и публикация продолжают работать.
- [Скрипт съедает память или CPU пода] → `--max-old-space-size`, таймаут с убийством группы, `maxConcurrent: 2`, ожидание слота ограничено.
- [Модель пишет неработающие скрипты] → рецепты и подводные камни в `references`, ошибка возвращается агенту с выводом; лимит кругов проверки ограничивает время.
- [Оценка оформления субъективна и может гонять агента по кругу] → критерии и порог в конфиге, лимит кругов, после лимита публикация с рекомендациями.
- [Рост образа ~1,4 ГБ из-за LibreOffice] → только Writer, Calc, Impress; принято.
- [Скиллы потерялись при сборке] → `assertSkillsPresent` при старте, ассеты в `nest-cli.json`.

## Migration Plan

1. Ветка `feat/documentsEdition`, поверх архивного change.
2. Деплой `werf` с LibreOffice; `run_script` включён в обоих профилях.
3. Аварийное выключение: `scriptExecution.enabled: false` в нужном профиле и деплой — создание документов выключается, остальное работает.
4. Откат: предыдущий образ; оценка оформления ослабляется `reviewDesignMinScore: 1`.

## Open Questions

- Конкретные цвета палитр в скиллах — начальные значения задаются в `references`; корпоративную палитру Синергии можно подставить позже без изменения кода.

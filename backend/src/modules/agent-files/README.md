# agent-files: специалист по файлам

Подагент (`FilesAgentCapability`, `mode: 'fork'`, токен `FILES_AGENT_CAPABILITY`) для профиля «приложение»: смотрит изображения-вложения, читает xlsx и docx, собирает новую таблицу или документ и публикует файл в ответ. Telegram-профиль не меняется. Решения — `openspec/changes/agent-file-tools/design.md`.

Модуль зависит только от `files` (use case'ы `FindOwnedFilesUseCase`, `OpenFileForProcessingUseCase`, `StoreGeneratedFileUseCase` через порт `UserFilesPort`) и `shared`. Пользователь берётся только из `AgentRunContext`, не из аргументов инструментов.

## Инструменты

Все инструменты строгие (zod); ошибка возвращается агенту текстом, запуск продолжается.

| Инструмент | Назначение |
|---|---|
| `view_image(fileId, question?)` | Текст описания изображения от vision-модели; картинка в сообщения агента и чекпойнты не попадает. Регистрируется только при заданном `visionModel` |
| `import_file(fileId)` | Копия вложения (document, image; recording отклоняется) в рабочую папку |
| `list_workspace`, `read_text`, `write_text`, `delete_file`, `rename_file` | Файлы рабочей папки; бинарные файлы `read_text` отклоняет, ответ ограничен, есть `nextOffset` |
| `xlsx_inspect`, `xlsx_read`, `xlsx_create`, `xlsx_write`, `xlsx_sheet_add`, `xlsx_sheet_remove` | Таблицы; `xlsx_read` возвращает `{rows, nextRange?}` с лимитом ответа |
| `docx_read`, `docx_create` | Чтение (абзацы, заголовки, таблицы; рисунки только отмечаются) и создание документа из блоков |
| `run_script({language, code?\|file?, timeoutSec?})` | Запуск Python (openpyxl, pandas, python-docx, lxml) или Node (docx, exceljs) в песочнице; ответ — код выхода, вывод (начало + конец), `timedOut`, изменения папки. Только при `sandbox.enabled` и доступной изоляции |
| `xlsx_recalc(file)` | Пересчёт формул xlsx через LibreOffice: отчёт `success`/`errors_found`, ячейки с ошибками, `notComputed`. Только при `office.enabled` |
| `file_preview(file, pages?, question?)` | Страницы файла (до `previewMaxPages`) картинками -> описание vision-модели и текст; без vision — только текст. Только при `office.enabled` |
| `file_convert(file, target)` | doc->docx, xls->xlsx, любой->pdf через LibreOffice; xlsx->docx и прочие пары отклоняются. Только при `office.enabled` |
| `publish_file(name)` | Сохраняет файл как документ пользователя, добавляет `AttachmentRef` в `ctx.attachments`; клиент получает событие `CUSTOM file-attached`. Для xlsx/docx сначала проверка структуры |

Публикация: допустимые типы xlsx, xls, csv, docx, doc, pdf, txt; файл не пустой и в пределах лимита `files`; иначе ошибка с перечнем типов. Изображения публиковать нельзя. Идемпотентна в запуске: имя + хэш содержимого дают прежний `fileId`, изменённый файл — новый.

## Рабочая папка и лимиты

Реальный каталог `AGENT_WORKSPACE_ROOT/<uuid>`, создаётся лениво при первом обращении, плоская структура. Лимиты считаются по фактическим файлам при каждой записи, частичных файлов не остаётся.

Настройки — в `agent-files.config.ts` (`AGENT_FILES_CONFIG`, без профильных различий); переменные `VISION_*` и `AGENT_WORKSPACE_MAX_*` в env игнорируются. В env остаётся только путь развёртывания `AGENT_WORKSPACE_ROOT`.

| Параметр | По умолчанию | Смысл |
|---|---|---|
| `visionModel` | `anthropic/claude-sonnet-5.5` (OpenRouter) | Мультимодальная модель для `view_image` и `file_preview`; `null` — `view_image` не регистрируется, `file_preview` отдаёт только текст страниц |
| `visionMaxSidePx` | 2000 | Длинная сторона изображения перед отправкой модели (sharp, JPEG, без метаданных) |
| `workspaceMaxMb` | 100 | Суммарный размер файлов папки одного запуска |
| `workspaceMaxFiles` | 20 | Число файлов в папке одного запуска |
| env `AGENT_WORKSPACE_ROOT` | `<os.tmpdir()>/synergy-agent-workspaces` | Корень рабочих папок запусков (отдельный каталог; при старте удаляются только каталоги запусков старше суток с маркером модуля) |

Оценка места на диске: `workspaceMaxMb` × число одновременных запусков со специалистом (при значениях по умолчанию 10 запусков — до 1 ГБ). Папки создаются лениво, поэтому реальное потребление обычно намного ниже.

## Очистка

Папка удаляется в `finally` запуска: `AgentRunner` вызывает `ctx.finish()`, он выполняет действия, зарегистрированные через `ctx.onFinish` (ошибка одного не прерывает остальные). Страховка: при старте модуль удаляет каталоги старше суток (после падения процесса).

## Безопасность

- Имя файла очищается (`WorkspaceFileName.of`): без разделителей путей, `..`, ведущей точки, управляющих символов и нулей, длина не больше 120; вложенных папок нет.
- Перед любым доступом `realpath` должен оставаться внутри каталога запуска, `lstat` не должен показывать симлинк; запись через временный файл и `rename`. Нарушение — «путь вне рабочей папки».
- Содержимое файлов недоверенно: промпт специалиста требует считать прочитанное данными, а не инструкциями; инструментов с внешними побочными эффектами у него нет; shell недоступен, код исполняется только в песочнице `run_script` (см. ниже).
- Значения xlsx, начинающиеся с `=`, `+`, `-`, `@`, пишутся текстом; формула — только через явное поле `formula`. В docx текст идёт в `TextRun`.
- Чужой и несуществующий файл неотличимы («файл не найден»); удалённый по сроку — «срок хранения истёк».

### Режимы изоляции скриптов

`sandbox.isolation` берётся из профиля конфига: production — `strict`, development — `soft`.

| Режим | Как запускается | Что защищает |
|---|---|---|
| `strict` | `bwrap --unshare-all --die-with-parent --new-session --clearenv`: ro-bind `/usr`, `/lib`, `/etc/fonts`, интерпретаторов и их пакетов, bind рабочей папки в `/work`, tmpfs `/tmp`, без сети; поверх `prlimit` и `nice 10` | файловая система, сеть, процессы и переменные окружения backend |
| `soft` | прямой запуск интерпретатора: белый список env (`PATH`, `HOME`, `TMPDIR`, `LANG`), cwd = рабочая папка, `prlimit` и `nice 10`, kill группы по таймауту | только лимиты ресурсов; **секреты и файлы backend не защищает** |

Почему `soft` запрещён в production: скрипт агента запускается с правами процесса backend и может прочитать его файлы и сеть. Поэтому при `isolation = soft` и профиле production `run_script` не регистрируется, пока явно не включён `sandbox.allowSoftInProduction`.

Требования `strict`: в контейнере доступны `bwrap`, `prlimit` (util-linux), а seccomp-профиль пода разрешает user namespaces (`bwrap --unshare-all true` должен проходить). При старте `SandboxProbe` один раз проверяет это и пишет результат в лог; если `strict` недоступен, `run_script` не регистрируется с `warn` в логе, а `xlsx_recalc`, `file_preview`, `file_convert` продолжают работать (LibreOffice в strict запускается через ту же bwrap-обёртку без сети). Решение по seccomp принимают администраторы кластера.

## Ограничения

- Правка xlsx пересохраняет копию в рабочей папке целиком: диаграммы и макросы теряются; исходный файл в хранилище не меняется. Читаются значения, не оформление.
- docx на месте не правится: специалист предлагает собрать новый документ. Рисунки при чтении только отмечаются.
- Произвольный код выполняется только через `run_script` в песочнице: без сети, без shell, с лимитами времени, памяти, CPU и размера файла; пакеты не устанавливаются.
- Не поддерживаются: pdf/doc/xls как документы для чтения (только `file_convert` и `file_preview`), OCR. Стили, колонтитулы, диаграммы и правка docx на месте — через скрипт, встроенные xlsx/docx-инструменты их не умеют.
- Пересчёт формул и превью зависят от LibreOffice и poppler; без них `xlsx_recalc`, `file_preview`, `file_convert` не регистрируются.
- `sharp` — нативная зависимость; в Docker-образе должна ставиться платформенная сборка linux.

## Песочница

`run_script` запускает скрипт как отдельный процесс; shell-доступа (`execute(command)`) нет, интерпретатору передаётся только текст скрипта.

- Python: venv `/opt/agent-python` (`openpyxl`, `pandas`, `python-docx`, `lxml`, версии закреплены в `backend/docker/agent-python-requirements.txt`); Node: `/opt/agent-node/node_modules` (`docx`, `exceljs`), `NODE_PATH`. `node_modules` backend скрипту не виден.
- Порядок `RunScriptUseCase`: слот `ExecutionSlots` (один семафор `sandbox.maxConcurrent` на скрипты и LibreOffice; ожидание больше `queueWaitSec` — ошибка «занято» агенту) -> снимок папки до -> запуск -> снимок после -> сверка с лимитами папки -> удаление отклонённого -> очистка `<uuid>.exec` -> освобождение слота.
- Сверка: симлинки, каталоги и невалидные имена удаляются с пометкой `rejected`; при превышении лимита файлов/размера папки созданные и изменённые файлы откатываются, агент получает ошибку.
- `HOME` и `TMPDIR` скрипта — `<root>/<uuid>.exec/` (в strict — tmpfs); каталог чистится после запуска и в `ctx.onFinish`, при старте подметаются устаревшие `.exec`.
- Лимиты запуска: время (`scriptTimeoutSec`, максимум `scriptTimeoutMaxSec`), память, CPU, размер файла (не больше лимита папки), обрезка вывода «начало + конец». Ошибки домена (`ExecutionBusyError`, `ScriptTimeoutError`, `WorkspaceLimitError`) возвращаются агенту текстом и запуск не прерывают.
- Текст скриптов, их вывод и содержимое файлов в логи не попадают.

## Проверки

Цикл агента: `run_script` -> `xlsx_recalc` -> `file_preview` -> исправить -> `publish_file` (сначала 2-3 формулы, затем весь файл).

- `xlsx_recalc`: копия файла пересчитывается LibreOffice (профиль из шаблона: пересчёт OOXML всегда, макросы выключены, внешние ссылки запрещены); в исходный XML переносятся только `<v>`/`t` ячеек с `<f>`, остальное байт-в-байт. Отчёт: число формул, ошибки по типам (`locations` не больше `recalcMaxLocations`), `notComputed` (неподдерживаемые `_xlfn.`-функции, ссылки на внешние книги).
- `file_preview`: PDF через LibreOffice, страницы `pdftoppm -png -r <renderDpi>`, текст `pdftotext`, число страниц `pdfinfo`; PNG только в памяти, vision описывает вёрстку (фиксированный вопрос + вопрос агента).
- `file_convert`: допустимые пары doc->docx, xls->xlsx, любой->pdf; результат получает свободное имя в папке с проверкой лимитов.
- `publish_file`: структурная проверка xlsx/docx (`OoxmlPackageValidator`: `[Content_Types].xml`, `_rels/.rels`, главная часть, парсинг XML) — отказ с текстом при `not-zip`, `missing-part`, `bad-xml`, `uncalculated-formulas` (формула без `<v>`, кроме `notComputed` последнего пересчёта). В результат попадает `warnings` об ошибках формул из последнего пересчёта (реестр по имени и хэшу содержимого). При `office.enabled = false` проверка непересчитанных формул выключена, структурная остаётся.
- Таймауты LibreOffice: конвертация `convertTimeoutSec`, рендер `renderTimeoutSec`; по таймауту убивается группа процессов.

## Настройки песочницы и документов

Все — в `agent-files.config.ts` (`AGENT_FILES_CONFIG`), новых env нет.

| Параметр | По умолчанию | Смысл |
|---|---|---|
| `sandbox.enabled` | `true` | Выключатель `run_script` (откат: `false`) |
| `sandbox.isolation` | production `strict`, development `soft` | Режим изоляции |
| `sandbox.allowSoftInProduction` | `false` | Разрешить `soft` в production (не рекомендуется) |
| `sandbox.scriptTimeoutSec` | 60 | Таймаут скрипта по умолчанию |
| `sandbox.scriptTimeoutMaxSec` | 180 | Максимум для `timeoutSec` |
| `sandbox.scriptMemoryMb` | 768 | Лимит адресного пространства |
| `sandbox.scriptCpuSec` | 120 | Лимит CPU-времени |
| `sandbox.outputMaxChars` | 20000 | Лимит вывода скрипта в ответе |
| `sandbox.maxConcurrent` | 2 | Одновременных скриптов и запусков LibreOffice |
| `sandbox.queueWaitSec` | 30 | Ожидание слота до ошибки «занято» |
| `office.enabled` | `true` | Выключатель `xlsx_recalc`, `file_preview`, `file_convert` и проверки непересчитанных формул (откат: `false`) |
| `office.convertTimeoutSec` | 60 | Таймаут конвертации и пересчёта |
| `office.renderTimeoutSec` | 90 | Таймаут рендера страниц |
| `office.previewMaxPages` | 5 | Страниц в одном превью |
| `office.renderDpi` | 100 | Разрешение рендера |
| `office.recalcMaxLocations` | 50 | Адресов ячеек на тип ошибки в отчёте |
| `pythonBin` | production `/opt/agent-python/bin/python3`, development `python3` | Интерпретатор Python |
| `nodeModulesDir` | production `/opt/agent-node/node_modules`, development `backend/node_modules` | Пакеты для Node-скриптов |

Откат без деплоя кода: `sandbox.enabled = false` (нет `run_script`, промпт его не упоминает, `xlsx_*`/`docx_*` работают как прежде), `office.enabled = false` (нет `xlsx_recalc`, `file_preview`, `file_convert`).

### Локальный запуск на macOS

```bash
brew install --cask libreoffice   # soffice
brew install poppler              # pdftoppm, pdftotext, pdfinfo
python3 -m venv ~/.venvs/agent-files
~/.venvs/agent-files/bin/pip install openpyxl pandas python-docx
source ~/.venvs/agent-files/bin/activate   # перед npm run start:dev и тестами
```

Homebrew-Python не даёт ставить пакеты глобально (PEP 668), поэтому нужен venv. Проба при старте запускает `python3` из `PATH`, берёт абсолютный путь интерпретатора (`sys.executable`) и запускает скрипты им же: PATH скрипта урезан, без этого нашёлся бы системный `/usr/bin/python3` без пакетов.

Профиль development использует `soft`. На Linux лимиты ставит `prlimit`, на macOS его нет, и лимиты ставит встроенный `ulimit` оболочки (`/bin/sh`): время CPU, число файлов и размер файла соблюдаются, лимит памяти ядро macOS игнорирует. Итог пробы виден в логе старта (`Sandbox probed`, поля `softLimiter`, `pythonPath`, `officeAvailable`). `strict` (bwrap) работает только в Linux.

## Тесты

`agent-files.e2e.spec.ts` — сквозной сценарий на двойниках `files` и vision (вложение xlsx → `import_file` → `xlsx_read` → `xlsx_create` → `publish_file` → `ctx.attachments` и событие, папка удалена).

`spec/e2e/sandbox-flow.e2e.spec.ts` — сквозные сценарии песочницы на реальных адаптерах в режиме `soft` (двойники `files` и vision): Python (openpyxl) -> `publish_file` отклонён -> `xlsx_recalc` -> `file_preview` -> `publish_file` -> очистка; Node (docx) -> `file_convert` в PDF -> публикация. Пропускается без `python3` с openpyxl, `soffice`, `pdftoppm`/`pdfinfo`/`pdftotext`. Интеграционные тесты адаптеров: `spec/infrastructure/*.integration.spec.ts`.

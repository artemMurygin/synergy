## Context

Мотивация — см. proposal.md. Требования — `specs/chat-attachments`, `specs/chat-attachments-ui`. Этот change выделен из `portal-idea-form-v2` (там был «срез B») и зависит от него: вид файла `image` в модуле `files` (png, jpeg, webp, лимит `FILES_MAX_IMAGE_MB` = 20, срок хранения по `FILES_DOCUMENT_RETENTION_DAYS`, CHECK `stored_file.kind`) появляется там.

Текущее состояние:
- Вложения сообщения — файлы `files`, в запуск передаются `fileId`; `FilesAttachmentLookup` (`assistant/infrastructure/files-attachment-lookup.ts`) превращает `StoredFileView` в `AttachmentRef` и копирует `kind`. `AttachmentRef.of` и `MessageAttachment` проверяют вид по `ATTACHMENT_KINDS = ['recording', 'document']` (`shared/agent-capability/attachment-ref.ts`), поэтому файл вида `image` сейчас ломает приём сообщения (`ArgumentInvalidError`).
- Агент видит вложения только блоком `[Вложения]` (`run-input.ts` `formatAttachmentsBlock`): `id; имя; вид; размер`. Содержимое не подставляется. Открывает файлы только `transcription` (`OpenFileForProcessingUseCase`) и только для `recording`; подписчики `file.uploaded` / `file.deleted` фильтруют `kind === 'recording'`. `sheets-qa`, `price-policy-rag`, `audit-agent` файлы чата не открывают.
- Оркестратор (`orchestrator-prompt.ts`) направляет сообщение с вложением `recording` специалисту по встречам; о других видах правил нет.
- История чата (`thread-history.response.ts`) описывает `kind` как enum `['recording', 'document']`. В БД `chat_message_attachment` вида не хранит: он берётся JOIN'ом из `stored_file`.
- ui-kit: `ACCEPTED_FILE_TYPES` (только документы и записи), `kindOf(file)` (аудио/видео → `recording`, иначе `document`), `previewOf` уже делает object URL для `image/*`, `FileTile` показывает миниатюру, если есть `previewUrl`, иначе иконку `FileText` / `AudioLines`. `message-files.ts` разбирает `kind` как `z.enum(['document', 'recording'])`. Перетаскивание (`ComposerAttachments.tsx`) тип не фильтрует. control-center разбирает ответ `POST /files` по `files.schema.ts` (`FILE_KINDS`). manager-helper пользуется схемами ui-kit.

## Goals / Non-Goals

**Goals:**
- Изображение (png, jpeg, webp) прикрепляется в композере обоих клиентов, загружается, отправляется, сохраняется в истории и скачивается.
- Агент на изображение не падает и честно говорит, что содержимое не анализирует.

**Non-Goals:**
- Зрение (vision): передача изображений в LLM, анализ содержимого, OCR, извлечение таблиц со скриншотов. Отдельный change; потребует инструмента чтения изображения и выбора модели.
- Миниатюры в отправленных и сохранённых сообщениях (нужны были бы запросы подписанных ссылок на каждую картинку при каждом показе истории). Миниатюра есть только у ещё не отправленного файла в композере, из локального `File`.
- Изменения модуля `files` (сделаны в `portal-idea-form-v2`), вложений задач, Telegram-чата.
- gif, heic, svg.

## Decisions

### D1. Вид `image` во вложениях чата
`ATTACHMENT_KINDS = ['recording', 'document', 'image']`. `MessageAttachment` проверяет вид по тому же списку, `thread-history.response.ts` — enum с `image`. `FilesAttachmentLookup` не меняется: он уже копирует `kind`. Миграция не нужна.

- Альтернатива — отклонять изображения в чате (400 «вид не поддерживается»). Отклонена: пользователь хочет, чтобы картинка хранилась в истории чата, даже если агент её пока не читает.

### D2. Агент видит метаданные, правило в промпте оркестратора
Блок `[Вложения]` не меняется: изображение выглядит как `2. id=…; экран-1С.png; image; 2 МБ`. В `orchestrator-prompt.ts` добавляется правило: «Вложения вида image — изображения. Их содержимое ты не видишь и не анализируешь: прямо скажи об этом и отвечай по тексту сообщения. Если сообщение состоит только из изображения — попроси описать задачу текстом. Не передавай изображения специалистам как данные». Профили специалистов не меняются: ни один из них вложения `image` не открывает, специалист по встречам принимает только `recording`.

- Альтернатива — системная реплика без LLM («изображения не поддерживаются») при сообщении только из картинки. Отклонена: отдельная ветка в `StartAgentRunUseCase` ради временного поведения; правило промпта даёт тот же результат и уйдёт вместе с появлением vision.
- Альтернатива — убирать изображения из блока `[Вложения]`. Отклонена: агент не смог бы сослаться на файл, а после появления vision блок всё равно понадобится.

Проверка: юнит-тест `run-input` / `agent-runner` на блок `[Вложения]` с `image`; тест `AttachmentRef.of` и `MessageAttachment` на `image`; тест профиля оркестратора, что правило есть в промпте. Поведение LLM в сценариях `chat-attachments` проверяется вручную (как остальные правила промпта).

### D3. Клиенты: ui-kit, control-center, manager-helper
- `use-composer-attachments.ts`: `ACCEPTED_FILE_TYPES` + `.png,.jpg,.jpeg,.webp`; `kindOf` → `image` для `image/*`; `FileKind = 'document' | 'recording' | 'image'` (`file-upload-port.ts`). Миниатюра в композере (`previewOf`, `Attachment Tile`) уже работает — добавляется тест на прикрепление png.
- `message-files.ts`: `z.enum(['document', 'recording', 'image'])` в обеих схемах.
- `FileTile.tsx`: для `image` без `previewUrl` — иконка `Image` из `lucide-react`; используется в `FileCard` сообщений, поэтому карточка изображения в истории получает иконку без отдельного кода.
- control-center `files.schema.ts`: `FILE_KINDS` + `image`.
- manager-helper: кода вида нет; тест загрузки изображения через `use-file-upload-port` и показа карточки в `ChatPane`.
- Ошибки 413 (с лимитом изображения из ответа) и 415 показываются существующей карточкой ошибки.

Макеты: плитка изображения в композере есть в UI Kit (`Attachment Tile`, `t:TICBZ`, вариант с миниатюрой — проверить), карточка изображения в сообщении (`FileCard` с иконкой изображения) — добавить в ui-design этого change.

## Risks / Trade-offs

- [Пользователь ждёт, что агент «прочитает» скриншот] → агент прямо говорит, что не анализирует изображения, и просит текст; vision — отдельный change.
- [LLM может проигнорировать правило промпта] → правило короткое и в начале раздела о вложениях; при регрессии — системная реплика (альтернатива в D2).
- [Клиент со старой схемой получит `kind: 'image'` в истории] → бэкенд и оба клиента выкатываются одним релизом; ui-kit поставляется исходниками.
- [Промежуточный период после `portal-idea-form-v2` и до этого change] → выбрать картинку в композере нельзя; перетаскивание картинки даёт ошибку загрузки в control-center (схема ответа) или отклонение запуска (`AttachmentRef`), файл удаляется по сроку хранения. Допускается (см. proposal).
- [Изображения увеличивают объём S3] → лимит 20 МБ и обычный срок хранения 30 дней; в чате изображения не закрепляются.

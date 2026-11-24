## Why

В `backend/src/shared/config/env.schema.ts` около 130 переменных окружения. Секреты и адреса инфраструктуры — примерно треть, остальное — подобранные значения модулей: ретраи, бэкоффы, лимиты, TTL, cron, имена моделей, переключатели. Их приходится заполнять при каждом деплое, а чтобы понять, как настроен модуль, нужно лезть в общий файл, `.env.example` и окружение сервера. При этом часть модулей (`tasks-agent.config.ts`, `meetings-agent.config.ts`) уже держит настройки константами в коде, а соседние (`essay-check.config.ts`) читают такие же значения из env — единого правила нет.

## What Changes

- Новое правило конфигурации backend: в env остаются только `NODE_ENV`, секреты, все URL и адреса, и переменные, которые читают сторонние библиотеки напрямую (`LANGSMITH_*`). Всё остальное — в конфиге модуля. У каждого модуля один файл конфига `<moduleName>.config.ts` в корне модуля; существующие файлы с другими именами (`tasks-agent.config.ts`, `meetings-agent.config.ts`, `meeting-tasks-extraction.config.ts`) переименовываются и сливаются в файл модуля.
- Конфиг модуля состоит из общей части (`base`) и двух профилей — `development` и `production`. Профиль выбирается по `NODE_ENV`; `NODE_ENV=test` использует профиль `development`. Отдельных профилей для staging и тестов нет.
- Общий хелпер `defineModuleConfig` в `shared/config`: склеивает `base` и профиль, требует одинаковый набор ключей в обоих профилях.
- Профиль выбирается в DI-фабрике модуля (не при импорте файла), секреты добавляются туда же; сервисы получают готовый объект настроек.
- Переносятся в модули: `TELEGRAM_*` (кроме токена, секрета и URL вебхука), `VOCAL_AI_*` (кроме логина и пароля), `ESSAY_CHECK_*`, `MEETING_*`, `TRANSCRIPTION_MODEL`, `VOICE_TRANSCRIPTION_*`, `FILES_*` (кроме секрета ссылок), `VISION_*`, `AGENT_WORKSPACE_MAX_*`, `AUTH_*` TTL и лимиты логина, `TASKS_*`, `DEAL_SYNC_*`, `AUDIT_*`, `NOTIFICATION_*`, `OUTBOX_*`, `NOTIFICATIONS_WS_PING_INTERVAL_MS`, `CHAT_*`, `OPENAI_MODEL/TIMEOUT_MS/MAX_RETRIES`, `CATALOG_*_MODEL`, `LOG_LEVEL`, `LOKI_LABELS_APP`. Все URL (в том числе внешних API — `TELEGRAM_API_BASE_URL`, `VOCAL_AI_BASE_URL`) остаются в env: их часто направляют через прокси.
- Переключатели, которые различаются по окружениям, задаются профилями: `TELEGRAM_UPDATES_MODE`, `CHAT_SPEC_WIDGETS`, `LOG_LEVEL`. `TELEGRAM_BOT_USERNAME`, `VOCAL_AI_PROJECT_IDS` и `VISION_MODEL` одинаковы для обоих окружений и лежат в общей части конфига модуля.
- Удаляются неиспользуемые `CRM_DRIVER` и `METRICS_ENABLED`.
- Проверки из zod-схемы, относящиеся к перенесённым значениям (например, таймаут STT не больше дедлайна job'а), переезжают в типы и unit-тесты конфигов модулей.
- CLI-скрипты (`catalog-load`, `catalog-search-eval`, `essay-check-eval`) берут модели из конфигов модулей, а не из env.
- **BREAKING** (для деплоя): перенесённые переменные больше не читаются. Значение, заданное в окружении, молча игнорируется; изменить настройку можно только коммитом и деплоем. Из `.env.example`, `docker-compose.yml` и prod-окружения их нужно удалить.
- Объём укладывается в один change (~10 групп по модулям), разбиение не требуется.

## Capabilities

### New Capabilities
- `backend-configuration`: контракт конфигурации backend — состав env, конфиг модуля с профилями `development`/`production`, выбор профиля по `NODE_ENV`, проверка при старте.

### Modified Capabilities
- `essay-check`: лимиты (размер файла, лимит запросов, срок «зависания», срок хранения) задаются конфигом модуля, а не переменными `ESSAY_CHECK_*`; значения по умолчанию не меняются.
- `programs-catalog-embeddings`: модель эмбеддингов задаётся конфигом модуля `price-policy-rag`, а не переменной `CATALOG_EMBEDDING_MODEL`.

## Impact

- **Код backend:** `shared/config/env.schema.ts` (сокращается до ~33 переменных), новый `shared/config/define-module-config.ts`; адаптеры настроек модулей (`telegram-settings.ts`, `env-auth-settings.ts`, `env-auth-http-settings.ts`, `env-tasks-settings.ts`, `files-settings.ts`, `outbox-settings.ts`, `realtime-settings.ts`, `essay-check.config.ts`, `agent-files.config.ts`, `meeting-tasks-extraction.config.ts`) и места прямого `config.get(...)` в модулях `vocal-ai`, `audit-agent`, `transcription`, `assistant`, `price-policy-rag`, `shared/llm`, `shared/logger`.
- **Тесты:** `env.schema.spec.ts` сокращается; тесты сервисов подменяют объект настроек модуля вместо мока `ConfigService`.
- **Скрипты:** `backend/scripts/catalog-load`, `catalog-search-eval`, `essay-check-eval`.
- **Деплой и документация:** `.env.example`, `docker-compose.yml`, prod-окружение, `backend/CLAUDE.md` и README модулей, правило «Конфигурация и секреты» в `.claude/rules/code-style.md`.
- API, БД и клиенты не меняются; поведение при значениях по умолчанию остаётся прежним.

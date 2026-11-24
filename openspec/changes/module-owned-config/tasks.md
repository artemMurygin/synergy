## 1. shared/config: `defineModuleConfig` и `configProfile`
> track: backend
> depends: —
> specs: backend-configuration → «Профили окружения»; backend-configuration → «Проверка конфигурации при старте»
> arch: Value Objects/ConfigProfile; Value Objects/ModuleConfig; Services/defineModuleConfig; Services/configProfile
> files: backend/src/shared/config/define-module-config.ts, backend/src/shared/config/define-module-config.spec.ts, backend/src/shared/config/config-profile.ts, backend/src/shared/config/config-profile.spec.ts, backend/src/shared/config/index.ts

- [ ] 1.1 TDD: `defineModuleConfig({ base, development, production })` возвращает замороженный `ModuleConfig` с `.base` и `.forProfile(profile)` (= `base` + профиль); ключ только в одном профиле или одновременно в `base` и профиле — ошибка типов (проверить `// @ts-expect-error` в спеке), литералы не расширяются до `string`. Тесты: backend/src/shared/config/define-module-config.spec.ts. Реализация: define-module-config.ts (design D1). Готово, когда тесты green и `npm run typecheck` проходит
- [ ] 1.2 TDD: `configProfile` принимает `ConfigService<Env, true>` или `Pick<Env, 'NODE_ENV'>`: `production` → `'production'`, `development` и `test` → `'development'`. Тесты: backend/src/shared/config/config-profile.spec.ts. Реализация: config-profile.ts (design D2). Готово, когда тесты green и typecheck проходит

## 2. shared: конфиги `llm`, `outbox`, `realtime`, `logger`
> track: backend
> depends: 1
> specs: backend-configuration → «Состав переменных окружения»; backend-configuration → «Профили окружения»; backend-configuration → «Сохранение текущих значений»
> arch: Services/LLM_CONFIG; Services/OUTBOX_CONFIG; Services/REALTIME_CONFIG; Services/LOGGER_CONFIG
> files: backend/src/shared/llm/llm.config.ts, backend/src/shared/llm/create-chat-model.ts, backend/src/shared/outbox/outbox.config.ts, backend/src/shared/outbox/infrastructure/outbox-settings.ts, backend/src/shared/realtime/realtime.config.ts, backend/src/shared/realtime/realtime-settings.ts, backend/src/shared/logger/logger.config.ts, backend/src/shared/logger/app-logger.module.ts, соответствующие *.spec.ts

- [ ] 2.1 TDD: `create-chat-model.ts` берёт таймаут (60 000) и ретраи (1) из `LLM_CONFIG`, ключи и `OPENAI_BASE_URL`/`OPENROUTER_BASE_URL` — из env. Тесты: существующий spec `create-chat-model` (или новый рядом). Реализация: shared/llm/llm.config.ts. Готово, когда тесты green
- [ ] 2.2 TDD: `OutboxSettings.fromConfig` берёт интервал 1000, батч 50, попытки 10, хранение 7 дней из `OUTBOX_CONFIG`. Тесты: spec outbox-settings. Реализация: shared/outbox/outbox.config.ts. Готово, когда тесты green
- [ ] 2.3 TDD: `RealtimeSettings` берёт WS ping 20 000 из `REALTIME_CONFIG`, Redis и `AUTH_ALLOWED_ORIGINS` — из env; тест конфига проверяет ping ≤ 25 000 в обоих профилях (design D4). Тесты: shared/realtime/realtime.config.spec.ts и spec realtime-settings. Реализация: realtime.config.ts, realtime-settings.ts. Готово, когда тесты green
- [ ] 2.4 TDD: логгер берёт уровень из профиля (`development` → `debug`, `production` → `info`) и `lokiLabelsApp` `audit-agent` из `LOGGER_CONFIG`, `LOKI_URL` — из env. Тесты: shared/logger/logger.config.spec.ts. Реализация: logger.config.ts, app-logger.module.ts. Готово, когда тесты green и typecheck проходит

## 3. telegram: `telegram.config.ts`
> track: backend
> depends: 1
> specs: backend-configuration → «Профили окружения»; backend-configuration → «Проверка конфигурации при старте»; backend-configuration → «Сохранение текущих значений»
> arch: Services/TELEGRAM_CONFIG; Method Signatures/TelegramSettings.fromConfig
> files: backend/src/modules/telegram/telegram.config.ts, backend/src/modules/telegram/telegram.config.spec.ts, backend/src/modules/telegram/infrastructure/config/telegram-settings.ts, backend/src/modules/telegram/infrastructure/config/telegram-settings.spec.ts, backend/src/modules/telegram/telegram.module.ts

- [ ] 3.1 TDD: `TELEGRAM_CONFIG`: `base` — `botUsername` `Synergy_kd_assistant_bot`, `linkTokenTtlSeconds` 600, `deliveryReservationMs` 120 000; профиль — `updatesMode` (dev `off`, prod `webhook`); тип `TelegramEnv = Pick<Env, …>` со списком нужных переменных (D5); тест конфига: резерв доставки > таймаута обработчика outbox в обоих профилях. Тесты: telegram.config.spec.ts. Реализация: telegram.config.ts. Готово, когда тесты green
- [ ] 3.2 TDD: `TelegramSettings.fromConfig` собирает значения из `TELEGRAM_CONFIG.forProfile(configProfile(config))` и env (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_API_BASE_URL`, `PORTAL_PUBLIC_URL`); при `NODE_ENV=production` без URL или секрета вебхука создание бросает ошибку с именем переменной (D3). Тесты: telegram-settings.spec.ts. Реализация: telegram-settings.ts. Готово, когда тесты green и typecheck проходит

## 4. vocal-ai: `vocal-ai.config.ts` и `VocalAiSettings`
> track: backend
> depends: 1
> specs: backend-configuration → «Профили окружения»; backend-configuration → «Сохранение текущих значений»
> arch: Services/VOCAL_AI_CONFIG; Method Signatures/VocalAiSettings.fromConfig
> files: backend/src/modules/vocal-ai/vocal-ai.config.ts, backend/src/modules/vocal-ai/infrastructure/config/vocal-ai-settings.ts, backend/src/modules/vocal-ai/vocal-ai.module.ts, backend/src/modules/vocal-ai/infrastructure/queue/**, backend/src/modules/vocal-ai/interface/queue/**, backend/src/modules/vocal-ai/interface/agent/vocal-ai-tools.ts, backend/src/modules/vocal-ai/application/use-cases/sync-project-calls.use-case.ts, backend/src/modules/vocal-ai/infrastructure/persistence/analytics/slonik-call-analytics.repository.ts

- [ ] 4.1 TDD: `VOCAL_AI_CONFIG` (`base` — все прежние дефолты `VOCAL_AI_*` кроме URL, логина и пароля, и `projectIds: []` — общий для обоих профилей) и `VocalAiSettings.fromConfig` (+ `VOCAL_AI_BASE_URL`, логин и пароль из env). Тесты: vocal-ai.config.spec.ts, vocal-ai-settings.spec.ts. Реализация: vocal-ai.config.ts, infrastructure/config/vocal-ai-settings.ts. Готово, когда тесты green
- [ ] 4.2 TDD: модуль, планировщики синка и справочников, use case синка, репозиторий аналитики и тулы получают значения из `VocalAiSettings` вместо `config.get`; при пустом `projectIds` планировщик не регистрирует ни одного job. Тесты: существующие spec планировщиков, use case и тулов (обновить моки). Реализация: перечисленные в files. Готово, когда `npx vitest run src/modules/vocal-ai` green
- [ ] 4.3 TDD: лимитер `vocal-ai-call-detail.processor.ts` передаётся в `@Processor` статически из `VOCAL_AI_CONFIG.base` (D6), обходной код установки после старта удалён. Тесты: spec процессора детализации. Реализация: vocal-ai-call-detail.processor.ts, bullmq-call-detail-queue.ts. Готово, когда тесты green и typecheck проходит

## 5. auth, files, tasks: конфиги модулей
> track: backend
> depends: 1
> specs: backend-configuration → «Состав переменных окружения»; backend-configuration → «Сохранение текущих значений»
> arch: Services/AUTH_CONFIG; Services/FILES_CONFIG; Services/TASKS_CONFIG
> files: backend/src/modules/auth/auth.config.ts, backend/src/modules/auth/auth.module.ts, backend/src/modules/auth/infrastructure/env-auth-settings.ts, backend/src/modules/auth/infrastructure/env-auth-http-settings.ts, backend/src/modules/files/files.config.ts, backend/src/modules/files/files.module.ts, backend/src/modules/files/infrastructure/files-settings.ts, backend/src/modules/files/infrastructure/queue/files-purge.scheduler.ts, backend/src/modules/tasks/tasks.config.ts, backend/src/modules/tasks/tasks-agent.config.ts, backend/src/modules/tasks/infrastructure/env-tasks-settings.ts

- [ ] 5.1 TDD: `AUTH_CONFIG` (access 15m, refresh 14d, grace 10 с, 5 попыток за 15 минут); `auth.module.ts`, `EnvAuthSettings`, `EnvAuthHttpSettings` берут их из конфига, `JWT_SECRET`, `AUTH_ALLOWED_ORIGINS` — из env. Тесты: spec env-auth-settings, env-auth-http-settings. Реализация: auth.config.ts и адаптеры. Готово, когда тесты green
- [ ] 5.2 TDD: `FILES_CONFIG` (лимиты 1024/50/20 МБ, хранение 30/1 день, hold 7 дней, cron `0 3 * * *`, TTL ссылок 300 с); `FilesSettings`, `files.module.ts`, планировщик очистки берут их из конфига, S3 и `FILES_DOWNLOAD_TOKEN_SECRET` — из env. Тесты: spec files-settings и планировщика. Реализация: files.config.ts и потребители. Готово, когда тесты green
- [ ] 5.3 TDD: `tasks.config.ts` содержит лимиты вложений (20 МБ, 10 файлов) и `TASKS_AGENT_CONFIG`, перенесённый из `tasks-agent.config.ts` (старый файл удалён, импорты обновлены во всём backend, включая `agent-files.config.ts`); `EnvTasksSettings` берёт TTL ссылок из `FILES_CONFIG`. Тесты: spec env-tasks-settings. Реализация: tasks.config.ts. Готово, когда тесты green и typecheck проходит

## 6. agent-files, assistant, essay-check, price-policy-rag и CLI-скрипты
> track: backend
> depends: 1, 5
> specs: essay-check → «Приём сочинения на проверку»; essay-check → «Лимит запросов»; essay-check → «Сбой проверки»; essay-check → «Срок хранения и приватность»; programs-catalog-embeddings → «Модель и размерность эмбеддингов»; backend-configuration → «Профили окружения»
> arch: Services/AGENT_FILES_CONFIG; Services/ASSISTANT_CONFIG; Services/ESSAY_CHECK_CONFIG; Services/PRICE_POLICY_RAG_CONFIG
> files: backend/src/modules/agent-files/agent-files.config.ts, backend/src/modules/agent-files/agent-files.module.ts, backend/src/modules/assistant/assistant.config.ts, backend/src/modules/assistant/assistant.module.ts, backend/src/modules/assistant/infrastructure/queue/system-message-queue.module.ts, backend/src/modules/assistant/infrastructure/queue/system-message.processor.ts, backend/src/modules/essay-check/**, backend/src/modules/price-policy-rag/price-policy-rag.config.ts, backend/src/modules/price-policy-rag/price-policy-rag.module.ts, backend/scripts/catalog-load/cli.ts, backend/scripts/catalog-search-eval/cli.ts, backend/scripts/essay-check-eval/cli.ts

- [ ] 6.1 TDD: `AGENT_FILES_CONFIG`: `base` — `visionModel: null` (модель ещё не выбрана; `null` → `view_image` не регистрируется), 2000 px, 100 МБ, 20 файлов; `AGENT_WORKSPACE_ROOT` из env. Тесты: spec agent-files.config. Реализация: agent-files.config.ts, agent-files.module.ts. Готово, когда тесты green
- [ ] 6.2 TDD: `assistant.config.ts`: профиль `specWidgets` (false в обоих), `base` — ретрай 5000 мс и дедлайн 600 000 мс системных сообщений; модуль, queue-модуль и процессор берут их из конфига. Тесты: spec системных сообщений. Реализация: assistant.config.ts и потребители. Готово, когда тесты green
- [ ] 6.3 TDD: `essay-check.config.ts` — константы всех прежних `ESSAY_CHECK_*` (модель, таймаут 90 с, 10 МБ, 5 за 60 мин, 3 дня, 10 мин, concurrency 4, cron `30 3 * * *`); `essayCheckSettingsFromConfig` заменён, concurrency передаётся в `@Processor` статически (D6), cron и контроллер берут значения из конфига. Тесты: существующие spec essay-check (лимит 413, rate limit 429, stale, retention). Реализация: essay-check.config.ts и потребители. Готово, когда `npx vitest run src/modules/essay-check` green
- [ ] 6.4 TDD: модели эмбеддингов и реранка — в `price-policy-rag.config.ts`; модуль и CLI `catalog-load`, `catalog-search-eval`, `essay-check-eval` берут модели из `*_CONFIG.base` (D9), а не из env. Тесты: scripts/catalog-load/cli.spec.ts и spec модуля. Реализация: price-policy-rag.config.ts, cli-скрипты. Готово, когда тесты green и typecheck проходит

## 7. transcription: `transcription.config.ts`
> track: backend
> depends: 1
> specs: backend-configuration → «Проверка конфигурации при старте»; backend-configuration → «Сохранение текущих значений»
> arch: Services/TRANSCRIPTION_CONFIG
> files: backend/src/modules/transcription/transcription.config.ts, backend/src/modules/transcription/transcription.config.spec.ts, backend/src/modules/transcription/transcription.module.ts, backend/src/modules/transcription/infrastructure/openrouter/transcriber.ts, backend/src/modules/transcription/interface/http/voice-transcriptions.controller.ts, backend/src/modules/transcription/meeting/**

- [ ] 7.1 TDD: `transcription.config.ts`: `TRANSCRIPTION_MODEL`, лимит голоса 20/мин, все `MEETING_TRANSCRIPTION_*`, `MEETING_TASKS_*`, модель агента встреч; `meeting-tasks-extraction.config.ts` и `meetings-agent.config.ts` слиты сюда и удалены, импорты обновлены; тест конфига: STT-таймаут ≤ дедлайна job'а и ≤ 290 000 мс в обоих профилях (D4). Тесты: transcription.config.spec.ts. Реализация: transcription.config.ts. Готово, когда тесты green
- [ ] 7.2 TDD: `whole-file-stt.ts`, `transcriber.ts`, `meeting-audio-preparer.ts`, `meeting-chat.module.ts`, queue-модуль и процессор встреч, контроллер голоса, `transcription.module.ts` берут значения из конфига; concurrency процессора встреч — статически в `@Processor` (D6); ключ и `OPENROUTER_BASE_URL` — из env. Тесты: существующие spec модуля (обновить моки). Реализация: перечисленные файлы. Готово, когда `npx vitest run src/modules/transcription` green и typecheck проходит

## 8. audit-agent: `audit-agent.config.ts`
> track: backend
> depends: 1
> specs: backend-configuration → «Сохранение текущих значений»
> arch: Services/AUDIT_AGENT_CONFIG
> files: backend/src/modules/audit-agent/audit-agent.config.ts, backend/src/modules/audit-agent/audit-agent.module.ts, backend/src/modules/audit-agent/infrastructure/agent/agent.module.ts, backend/src/modules/audit-agent/infrastructure/queue/queue.module.ts, backend/src/modules/audit-agent/infrastructure/queue/deal-sync-scheduler.ts

- [ ] 8.1 TDD: `audit-agent.config.ts`: модель `gpt-4o-mini`, интервал синка 60 мин, окно 60 мин, ретраи deal-sync 3/5000, audit 3/10000, notification 5/5000; модуль, agent-модуль, queue-модуль и планировщик берут их из конфига. Тесты: spec deal-sync-scheduler (обновить моки) и audit-agent.config.spec.ts. Реализация: audit-agent.config.ts и потребители. Готово, когда `npx vitest run src/modules/audit-agent` green и typecheck проходит

## 9. env.schema: сокращение до секретов, URL и `NODE_ENV`
> track: backend
> depends: 2, 3, 4, 5, 6, 7, 8
> specs: backend-configuration → «Состав переменных окружения»; backend-configuration → «Проверка конфигурации при старте»; backend-configuration → «Неиспользуемые переменные»
> arch: Services/envSchema
> files: backend/src/shared/config/env.schema.ts, backend/src/shared/config/env.schema.spec.ts, backend/.env.example, backend/docker-compose.yml

- [ ] 9.1 TDD: `envSchema` содержит только переменные из design D7 (раздел «Остаются в env»); удалены перенесённые, `CRM_DRIVER`, `METRICS_ENABLED`, `superRefine` вебхука Telegram и `refine` STT-таймаута; проверка ключей S3 в production и пары Google остаются; заданная в окружении перенесённая переменная не ломает старт. Тесты: env.schema.spec.ts. Реализация: env.schema.ts. Готово, когда тесты green, `npm run typecheck` проходит (нигде не осталось `config.get` удалённых ключей) и `npm run lint` чистый
- [ ] 9.2 Обновить `.env.example` и `docker-compose.yml`: только оставшиеся переменные, с комментариями, какие обязательны в production; без тестов: конфигурационные файлы, проверка — `grep` по удалённым именам пуст

## 10. Интеграционная проверка и документация
> track: integration
> depends: 9
> specs: backend-configuration → «Состав переменных окружения»; backend-configuration → «Профили окружения»
> arch: —
> files: backend/CLAUDE.md, backend/src/modules/*/README.md, .claude/rules/code-style.md

- [ ] 10.1 Сквозная проверка: backend стартует с минимальным env при `NODE_ENV=development` (Telegram `off`) и при `NODE_ENV=production` с секретами вебхука; без `TELEGRAM_WEBHOOK_SECRET` в production старт падает с её именем. Полный `npm test`, `npm run typecheck`, `npm run lint` в backend. Готово, когда всё green и оба старта прошли
- [ ] 10.2 Документация, без тестов: обновить раздел «Конфигурация и секреты» в `.claude/rules/code-style.md` (env — только секреты, URL и `NODE_ENV`; остальное — `<moduleName>.config.ts` с профилями), `backend/CLAUDE.md` (строки про `env.schema.ts` и таблицу essay-check) и README модулей, где перечислены перенесённые переменные (essay-check, files, transcription, agent-files, assistant, tasks, sheets-qa)
- [ ] 10.3 Перед деплоем (вручную, пользователь): сверить prod-окружение — отличия перенесённых переменных от дефолтов перенести в профили `production`; после стабилизации удалить перенесённые переменные из prod-окружения (design, Migration Plan)

## 11. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10

- [ ] 11.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 11.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

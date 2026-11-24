## Context

Мотивация — в proposal.md. Текущее состояние:

- Все переменные описаны в `src/shared/config/env.schema.ts` (zod), читаются через `ConfigService<Env, true>`; правило `.claude/rules/code-style.md` запрещает `process.env` напрямую.
- В большинстве модулей уже есть адаптер настроек, который собирает значения из `ConfigService` в типизированный объект за портом: `TelegramSettings.fromConfig` (за `TelegramSettingsPort`), `EnvAuthSettings`, `EnvAuthHttpSettings`, `EnvTasksSettings`, `FilesSettings`, `OutboxSettings.fromConfig`, `RealtimeSettings`, `essayCheckSettingsFromConfig`, `resolveAgentFilesSettings`, `meeting-tasks-extraction.config.ts`. В `vocal-ai`, `audit-agent`, `transcription`, `assistant`, `price-policy-rag`, `shared/llm`, `shared/logger` значения читаются прямым `config.get(...)` в модулях, планировщиках и процессорах.
- Константы в коде уже используются для моделей агентов: `TASKS_AGENT_CONFIG`, `meetings-agent.config.ts`, `price-policy-rag.config.ts`.
- Условные проверки сейчас живут в env-схеме: вебхук Telegram требует URL и секрет, STT-таймаут не больше дедлайна job'а, ключи S3 обязательны в production.
- `@Processor` в BullMQ принимает только статические опции, поэтому concurrency и лимитер сейчас ставятся после старта (`essay-check.worker.ts`, `meeting-transcription.processor.ts`, `vocal-ai-call-detail.processor.ts`).
- `LANGSMITH_*` код не читает — их берёт из `process.env` сам LangChain. `CRM_DRIVER` и `METRICS_ENABLED` не читаются нигде.

## Goals / Non-Goals

**Goals:**
- Один файл `<module>.config.ts` в модуле, где видны все его настройки и профили.
- Env-схема содержит только переменные из требования «Состав переменных окружения» (spec `backend-configuration`).
- Порты настроек и их потребители не меняются: меняется только то, откуда адаптер берёт значения.

**Non-Goals:**
- Горячая перенастройка без деплоя, настройки в БД или админке.
- Локальные переопределения разработчика (`*.local.ts`) — добавим отдельно, если понадобятся.
- Конфигурация клиентов (portal, control-center, manager-helper) и их env.
- Разбиение env-схемы по модулям: секреты остаются в одной схеме.

## Decisions

### D1. Конфиг модуля — `base` плюс два профиля, хелпер `defineModuleConfig`

```ts
// shared/config/define-module-config.ts
export type ConfigProfile = 'development' | 'production';

export function defineModuleConfig<B extends object, P extends object>(spec: {
    base: B;
    development: P & NoOverlap<B, P>;
    production: P & NoOverlap<B, P>;
}): ModuleConfig<B & P>;   // .forProfile(profile) → Readonly<B & P>, .base → Readonly<B>
```

- `P` выводится из обоих профилей, поэтому ключ, заданный в одном профиле и забытый в другом, — ошибка типов. Ключ не может быть одновременно в `base` и в профиле (`NoOverlap`).
- Значения объявляются `as const` / с явным типом настроек модуля, чтобы литералы (`'webhook' | 'off'`) не расширялись до `string`.
- Один файл на модуль, имя — `<moduleName>.config.ts`, в корне модуля: `modules/telegram/telegram.config.ts`; для общих частей — `shared/outbox/outbox.config.ts`, `shared/realtime/realtime.config.ts`, `shared/logger/logger.config.ts`, `shared/llm/llm.config.ts`.
- Существующие файлы с другими именами переименовываются и сливаются в файл модуля: `tasks/tasks-agent.config.ts` → `tasks/tasks.config.ts`; `transcription/meeting/meeting-tasks-extraction.config.ts` и `transcription/meeting/interface/agent/meetings-agent.config.ts` → `transcription/transcription.config.ts`. Файлы, уже названные по модулю (`essay-check`, `agent-files`, `assistant`, `price-policy-rag`, `sheets-qa`), остаются на месте. Экспортируемые константы (`TASKS_AGENT_CONFIG` и др.) сохраняют имена, меняются только пути импорта.

Альтернативы: плоские константы без профилей — не покрывают переключатели; `if (isProd)` в адаптерах — окружение расползается по коду; JSON/YAML-файлы — теряем типы и проверку при сборке.

### D2. Профиль выбирается в DI-фабрике по `NODE_ENV`

`configProfile(env: Pick<Env, 'NODE_ENV'>): ConfigProfile` в `shared/config`: `production` → `production`, иначе `development`. Адаптер настроек модуля получает `ConfigService`, берёт профиль и секреты из него, а значения — из `MODULE_CONFIG.forProfile(profile)`:

```ts
static fromConfig(config: ConfigService<Env, true>, outbox: OutboxSettings): TelegramSettings {
    const values = TELEGRAM_CONFIG.forProfile(configProfile(config));
    return new TelegramSettings({
        ...values,
        botToken: config.get('TELEGRAM_BOT_TOKEN', { infer: true }),
        webhookUrl: config.get('TELEGRAM_WEBHOOK_URL', { infer: true }),
        webhookSecret: config.get('TELEGRAM_WEBHOOK_SECRET', { infer: true }),
        portalUrl: config.get('PORTAL_PUBLIC_URL', { infer: true }),
        outboxHandlerTimeoutMs: outbox.handlerTimeoutMs,
    });
}
```

Профиль не читается при импорте файла: `ConfigModule.forRoot()` загружает `.env` позже, чем импортируются модули, и тесты не смогли бы выбрать профиль. Значения из `base` профиля не требуют, поэтому их можно использовать при импорте — например, в статических опциях `@Processor` (D6).

Альтернатива — `registerAs('telegram', …)` из `@nestjs/config`: тот же результат, но добавляет второй способ доступа к конфигу и не даёт проверки типов профилей.

### D3. Условно обязательные секреты проверяет адаптер модуля

Env-схема знает только `NODE_ENV`; модули из `shared` она не импортирует. Поэтому проверки вида «в этом профиле нужен секрет» переезжают в адаптер настроек модуля и выбрасывают ошибку с именем переменной при создании провайдера — Nest не стартует. `TelegramSettings` уже так проверяет вебхук (`resolveWebhook`); `.superRefine` с `TELEGRAM_UPDATES_MODE` из env-схемы удаляется. Проверка ключей S3 по `NODE_ENV` остаётся в env-схеме — она не зависит от модулей.

### D4. Инварианты значений — в типах и unit-тестах конфига

Проверки между перенесёнными значениями (STT-таймаут ≤ дедлайн job'а и ≤ 290 000 мс; WS ping ≤ 25 000 мс; резерв доставки Telegram > таймаута обработчика outbox) становятся тестами `<module>.config.spec.ts`, которые прогоняют оба профиля. Проверки в конструкторах адаптеров (как в `TelegramSettings`) остаются.

### D5. Модуль сам объявляет, какие секреты ему нужны

В конфиге модуля — тип `TelegramEnv = Pick<Env, 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_WEBHOOK_URL' | …>` и комментарий со списком. Так модуль остаётся единственным местом, где видно всё, что на него влияет, хотя схема секретов общая.

### D6. Статические значения в декораторах процессоров

Значения из `base` (concurrency, лимитер детализации VocalAI) передаются в `@Processor({ concurrency, limiter })` напрямую, обходной код «выставить после старта» удаляется. Если значение зависит от профиля, остаётся установка после старта.

### D7. Раскладка переменных

| Модуль / файл | Профили (различаются) | `base` |
|---|---|---|
| `telegram/telegram.config.ts` | `updatesMode` (dev `off`, prod `webhook`) | `botUsername` `Synergy_kd_assistant_bot`, `linkTokenTtlSeconds` 600, `deliveryReservationMs` 120 000 |
| `vocal-ai/vocal-ai.config.ts` | — | `projectIds` `[]` (один список для обоих окружений; пустой → синк не запускается), sync interval/attempts/backoff, `backfillFromDate`, detail rate/attempts/backoff/sweep, reference cron, analytics timeout, tool max chars |
| `essay-check/essay-check.config.ts` | — | все `ESSAY_CHECK_*` |
| `transcription/transcription.config.ts` | — | `TRANSCRIPTION_MODEL`, `VOICE_TRANSCRIPTION_MAX_PER_MINUTE`, все `MEETING_TRANSCRIPTION_*`, `MEETING_TASKS_*`, модель агента встреч |
| `files/files.config.ts` | — | `FILES_*` (кроме секрета ссылок) |
| `agent-files/agent-files.config.ts` | — | `visionModel` `null` (модель ещё не выбрана → `view_image` не регистрируется), `VISION_MAX_SIDE_PX`, `AGENT_WORKSPACE_MAX_*` |
| `auth/auth.config.ts` | — | access/refresh TTL, grace, login max attempts/window |
| `tasks/tasks.config.ts` | — | `TASKS_MAX_*`, `TASKS_AGENT_CONFIG` (из `tasks-agent.config.ts`) |
| `audit-agent/audit-agent.config.ts` | — | `OPENAI_MODEL`, `DEAL_SYNC_*`, `AUDIT_*`, `NOTIFICATION_*` |
| `assistant/assistant.config.ts` | `specWidgets` | `CHAT_SYSTEM_MESSAGE_*` |
| `price-policy-rag/price-policy-rag.config.ts` | — | `CATALOG_EMBEDDING_MODEL`, `CATALOG_RERANK_MODEL` |
| `shared/llm/llm.config.ts` | — | `OPENAI_TIMEOUT_MS`, `OPENAI_MAX_RETRIES` |
| `shared/outbox/outbox.config.ts` | — | `OUTBOX_*` |
| `shared/realtime/realtime.config.ts` | — | WS ping interval |
| `shared/logger/logger.config.ts` | `level` (dev `debug`, prod `info`) | `lokiLabelsApp` |

Значения `base` и не указанные явно значения профилей — прежние значения по умолчанию из env-схемы (requirement «Сохранение текущих значений»).

Остаются в env: `NODE_ENV`, `PORT`, `POSTGRES_URL`, `REDIS_*`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `VOCAL_AI_BASE_URL`, `VOCAL_AI_SYNERGY_LOGIN/PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_API_BASE_URL`, `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_WEBHOOK_SECRET`, `PORTAL_PUBLIC_URL`, `GOOGLE_SERVICE_ACCOUNT_*`, `LANGSMITH_*`, `JWT_SECRET`, `AUTH_ALLOWED_ORIGINS`, `TRUST_PROXY`, `AUTH_SEED_FILE/USERS`, `S3_*`, `FILES_DOWNLOAD_TOKEN_SECRET`, `AGENT_WORKSPACE_ROOT`, `LOKI_URL`. Удаляются: `CRM_DRIVER`, `METRICS_ENABLED`.

### D8. `LANGSMITH_*` остаются в env

LangChain читает их из `process.env` сам; перенос в профиль потребовал бы писать в `process.env` при старте, что нарушает правило и скрывает поведение. `LANGSMITH_TRACING` включается в окружении явно.

### D11. Все URL остаются в env

Адреса, включая публичные адреса внешних API (`TELEGRAM_API_BASE_URL`, `VOCAL_AI_BASE_URL`, `OPENROUTER_BASE_URL`), часто направляются через прокси и различаются по развёртываниям; их немного. Значения по умолчанию в env-схеме сохраняются, поэтому заполнять их при деплое нужно только при работе через прокси.

### D9. CLI-скрипты используют `base`

`catalog-load`, `catalog-search-eval`, `essay-check-eval` берут модели из `<module>_CONFIG.base`, не выбирая профиль: модели в `base`, а у скриптов нет Nest-контекста. Если скрипту понадобится профильное значение, он выберет профиль через тот же `configProfile` из своего env.

### D10. Тесты

Тесты адаптеров передают значения напрямую в конструктор настроек или собирают `ConfigService` только с секретами. Профильная логика проверяется тестом конфига модуля (оба профиля). `env.schema.spec.ts` проверяет только оставшиеся переменные и удаление перенесённых.

## Risks / Trade-offs

- [В prod-окружении часть перенесённых переменных переопределена значением, отличным от дефолта; после деплоя оно молча потеряется] → до реализации снять список переменных prod-окружения, отличных от дефолтов, и перенести их в профиль `production` (первая группа задач).
- [Срочно поменять лимит на проде без деплоя нельзя] → принято сознательно; для лимитов и ретраев деплой — приемлемая цена.
- [Разработчик правит dev-профиль под себя и случайно коммитит] → ревью; механизм локальных переопределений — отдельным change по необходимости.
- [Широкий, механический рефакторинг в 51 файле] → группы по модулям, каждая проверяется своими тестами; порты не меняются, потребители почти не трогаются.
- [`NODE_ENV=test` получает dev-профиль, где может быть включено что-то тяжёлое] → в dev-профиле внешние интеграции по умолчанию выключены (`updatesMode: 'off'`); список проектов VocalAI общий для обоих профилей и сейчас пуст.

## Migration Plan

1. Снять фактические значения перенесённых переменных в prod и dev, перенести отличия от дефолтов в профили.
2. Реализовать по группам; env-схема сокращается последней группой.
3. Задеплоить. Старые переменные в окружении не мешают (игнорируются) — откат = откат коммита, окружение не трогаем.
4. После стабилизации удалить перенесённые переменные из prod-окружения, `.env.example`, `docker-compose.yml`.

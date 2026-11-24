# Architecture: module-owned-config

## Scope
Только backend, инфраструктурный слой конфигурации: `shared/config`, конфиги и адаптеры настроек модулей, CLI-скрипты, `.env.example`/compose. Домен, API, БД и клиенты не меняются.

---

## Backend — Domain Model

### Entities
Не затрагиваются — изменение не вводит и не меняет доменных сущностей.

### Aggregates
Не затрагиваются.

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `ConfigProfile` (new, тип) — `shared/config/define-module-config.ts` | `'development' \| 'production'` | закрытый набор профилей; других значений нет |
| `ModuleConfig<T>` (new) — `shared/config/define-module-config.ts` | `base`, `forProfile(profile)` | неизменяемый (`Readonly`, `Object.freeze`), согласованность профилей проверяется типами |
| `WorkspaceLimits` (existing) — `agent-files/domain/workspace-limits.ts` | `maxFiles`, `maxBytes` | без изменений, значения берутся из конфига модуля |

### Services
| Service | Слой | Ответственность |
|---|---|---|
| `defineModuleConfig` (new) — `shared/config/define-module-config.ts` | infrastructure (shared) | объявить конфиг модуля: `base` + профили, проверка ключей типами |
| `configProfile` (new) — `shared/config/config-profile.ts` | infrastructure (shared) | выбрать профиль по `NODE_ENV` (`production` → `production`, иначе `development`) |
| `envSchema` / `validateEnv` (existing) — `shared/config/env.schema.ts` | infrastructure (shared) | сокращается до переменных из D7; убираются `superRefine` вебхука и `refine` STT-таймаута |
| `TELEGRAM_CONFIG` (new) — `telegram/telegram.config.ts`; `TelegramSettings.fromConfig` (existing) — `telegram/infrastructure/config/telegram-settings.ts` | infrastructure | профиль + секреты → `TelegramSettingsPort` |
| `VOCAL_AI_CONFIG` (new) — `vocal-ai/vocal-ai.config.ts`; `VocalAiSettings` (new) — `vocal-ai/infrastructure/config/vocal-ai-settings.ts` | infrastructure | собрать настройки VocalAI вместо прямых `config.get` в модуле, планировщиках, процессорах, use case и репозитории аналитики |
| `ESSAY_CHECK_CONFIG` (existing файл, переделка) — `essay-check/essay-check.config.ts` | infrastructure | константы вместо `essayCheckSettingsFromConfig`; concurrency и cron — из `base` |
| `TRANSCRIPTION_CONFIG` (new) — `transcription/transcription.config.ts`, сюда же переезжают `meeting-tasks-extraction.config.ts` и `meetings-agent.config.ts` | infrastructure | STT, голос, расшифровка встреч, извлечение задач, модель агента встреч; используется `whole-file-stt.ts`, `transcriber.ts`, `meeting-audio-preparer.ts`, процессор и queue-модуль встреч, контроллер голоса |
| `FILES_CONFIG` (new) — `files/files.config.ts`; `FilesSettings` (existing) — `files/infrastructure/files-settings.ts` | infrastructure | лимиты, сроки хранения, cron очистки, TTL ссылок |
| `AGENT_FILES_CONFIG` (existing файл) — `agent-files/agent-files.config.ts` | infrastructure | `visionModel` (пока `null`) и лимиты в `base` + `AGENT_WORKSPACE_ROOT` из env |
| `AUTH_CONFIG` (new) — `auth/auth.config.ts`; `EnvAuthSettings`, `EnvAuthHttpSettings` (existing) — `auth/infrastructure/` | infrastructure | TTL, grace, лимиты логина; `JWT_SECRET` и `AUTH_ALLOWED_ORIGINS` из env |
| `TASKS_CONFIG` (new) — `tasks/tasks.config.ts` (сюда же переезжает `TASKS_AGENT_CONFIG` из `tasks-agent.config.ts`); `EnvTasksSettings` (existing) — `tasks/infrastructure/env-tasks-settings.ts` | infrastructure | лимиты вложений; TTL ссылок — из `FILES_CONFIG` |
| `AUDIT_AGENT_CONFIG` (new) — `audit-agent/audit-agent.config.ts` | infrastructure | модель, ретраи очередей deal-sync/audit/notification, интервал и окно синка |
| `ASSISTANT_CONFIG` (new) — `assistant/assistant.config.ts` | infrastructure | профиль `specWidgets`, ретрай и дедлайн системных сообщений |
| `PRICE_POLICY_RAG_CONFIG` (existing файл) — `price-policy-rag/price-policy-rag.config.ts` | infrastructure | модели эмбеддингов и реранка |
| `LLM_CONFIG` (new) — `shared/llm/llm.config.ts` | infrastructure (shared) | таймаут и ретраи `create-chat-model.ts` |
| `OUTBOX_CONFIG` (new) — `shared/outbox/outbox.config.ts`; `OutboxSettings.fromConfig` (existing) | infrastructure (shared) | интервал, батч, попытки, хранение |
| `REALTIME_CONFIG` (new) — `shared/realtime/realtime.config.ts`; `RealtimeSettings` (existing) | infrastructure (shared) | WS ping; Redis и origins из env |
| `LOGGER_CONFIG` (new) — `shared/logger/logger.config.ts` | infrastructure (shared) | профиль `level`, `lokiLabelsApp`; `LOKI_URL` из env |

### Method Signatures (ключевые)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `defineModuleConfig` | `{ base: B; development: P; production: P }` | `ModuleConfig<B & P>` | объявляет конфиг модуля; ключ в одном профиле без другого или в `base` и профиле — ошибка типов |
| `ModuleConfig.forProfile` | `profile: ConfigProfile` | `Readonly<B & P>` | значения выбранного профиля вместе с `base` |
| `ModuleConfig.base` | — | `Readonly<B>` | значения без профиля: для декораторов (`@Processor`) и CLI-скриптов |
| `configProfile` | `config: ConfigService<Env, true>` или `Pick<Env, 'NODE_ENV'>` | `ConfigProfile` | `production` → `production`, `development`/`test` → `development` |
| `TelegramSettings.fromConfig` | `config: ConfigService<Env, true>, outbox: OutboxSettings` | `TelegramSettings` | `TELEGRAM_CONFIG.forProfile(...)` + секреты; бросает ошибку с именем переменной, если в профиле `webhook`, а URL/секрета нет |
| `VocalAiSettings.fromConfig` | `config: ConfigService<Env, true>` | `VocalAiSettings` | профиль + `VOCAL_AI_BASE_URL`, логин и пароль из env; используется вместо `config.get` во всех потребителях модуля |

---

## Frontend — UI Model

Не затрагивается: изменение только в backend.

### Паттерны, которые нужно учесть при проектировании
Неприменимо (нет фронтенда).

---

## Diagrams

Не нужны — по решению пользователя: доменная модель, связи модулей и путь запроса не меняются.

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы (новые только `ConfigProfile`, `ModuleConfig`)
- [x] Названия и сигнатуры ключевых методов согласованы (`defineModuleConfig`, `forProfile`, `base`, `configProfile`, `*Settings.fromConfig`)
- [x] Слои фронта — неприменимо
- [x] Диаграммы — не нужны (решение пользователя)
- [x] Пользователь подтвердил переход к tasks.md

# Architecture: site-monitor-agent-sql-analytics

## Scope
Backend, модуль `site-monitor`: аналитический SQL-запрос специалиста «Монитор сайта» к представлениям `sm_*` (миграция, проверка запроса парсером, выполнение в отдельном пуле, use case, инструмент `site_monitor_query`), новый промпт и модель специалиста. Фронтенда нет.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | Новых сущностей нет: запрос только читает представления, состояние не хранится |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | — |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `AnalyticsSql` (new) — `application/analytics/analytics-sql.ts` | `text` | Текст запроса после trim, длина 10..8000; неизменяем, проверяется при создании (`ArgumentInvalidError`) |
| `AnalyticsQueryLimits` (new) — `application/analytics/analytics-query-limits.ts` | `maxRows`, `timeoutMs`, `workMemMb`, `cellMaxChars` | Пределы из настроек, все положительные целые; передаются адаптеру одним объектом |
| `AnalyticsQueryResult` (new) — `application/analytics/analytics-query-result.ts` | `columns: string[]`, `rows: AnalyticsCell[][]`, `rowCount`, `truncated` | Результат запроса, значения уже приведены к JSON-типам (`string \| number \| boolean \| null`); строки обрезаны до `cellMaxChars` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `RunAnalyticsQueryUseCase` (new) — `application/run-analytics-query.use-case.ts` | application | Право `site_monitor.read` (`loadReadableActor`) → проверка запроса → выполнение → результат; логирование итога и отказа |
| `SiteMonitorSqlGuardPort` (new) — `application/ports/site-monitor-sql-guard.port.ts` | application (порт) | Контракт проверки: один оператор чтения, только `sm_*`, только разрешённые функции |
| `SqlQueryGuard` (new) — `infrastructure/analytics/sql-query-guard.ts` | infrastructure | Разбор `libpg-query`, обход дерева, белые списки, отказ по умолчанию (D3) |
| `SiteMonitorAnalyticsQueryPort` (new) — `application/ports/site-monitor-analytics-query.port.ts` | application (порт) | Контракт выполнения проверенного запроса с пределами |
| `SiteMonitorAnalyticsQuery` (new) — `infrastructure/persistence/site-monitor-analytics.query.ts` | infrastructure | Отдельный пул Slonik, `READ ONLY` транзакция, `SET LOCAL`, курсор, `FETCH maxRows+1`, перевод ошибок PostgreSQL (D4) |
| `AnalyticsQueryError` (new) — `domain/errors.ts` | domain | Ошибка запроса с кодом (`rejected`, `timeout`, `invalid`) и текстом для агента |
| `createSiteMonitorTools` (existing) — `interface/agent/site-monitor-tools.ts` | interface | + инструмент `site_monitor_query` (схема `{ sql }`, ответ через `ToolResponseBudget`, `query_error` / `access_denied`) |
| `site-monitor-tool-schemas` (existing) — `interface/agent/site-monitor-tool-schemas.ts` | interface | + Zod-схема `siteMonitorQuerySchema` |
| `SITE_MONITOR_SQL_REFERENCE` (new) — `interface/agent/site-monitor-sql-reference.ts` | interface | Справочник `sm_*` и рецепты запросов для промпта (D6) |
| `buildSiteMonitorAgentPrompt` (existing) — `interface/agent/site-monitor-agent.capability.ts` | interface | Новые правила ответа, выбор инструментов, вставка справочника |
| `SiteMonitorReadModule` (existing) — `site-monitor-read.module.ts` | module | Провайдеры use case, guard, адаптера и пула; модель `claude-sonnet-5.5` |
| `site-monitor.config.ts` (existing) | config | + блок `analytics` (D7) |
| Миграция `064_site_monitor_analytics_views.sql` (new) — `backend/db/migrations/` | БД | Представления `sm_*` (D2) |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `RunAnalyticsQueryUseCase.execute` | `{ userId: string; sql: string }` | `Promise<AnalyticsQueryResult>` | Бросает `SiteMonitorAccessDeniedError`, `AnalyticsQueryError`, `ArgumentInvalidError` |
| `SiteMonitorSqlGuardPort.check` | `sql: AnalyticsSql` | `Promise<void>` | Бросает `AnalyticsQueryError('rejected', причина)`; асинхронный из-за загрузки WASM при первом вызове |
| `SiteMonitorAnalyticsQueryPort.run` | `sql: AnalyticsSql, limits: AnalyticsQueryLimits` | `Promise<AnalyticsQueryResult>` | Бросает `AnalyticsQueryError('timeout' \| 'invalid', текст сервера)` |
| `AnalyticsSql.of` | `text: string` | `AnalyticsSql` | Trim и длина 10..8000 |
| `AnalyticsQueryLimits.of` | `{ maxRows, timeoutMs, workMemMb, cellMaxChars }` | `AnalyticsQueryLimits` | Положительные целые |

---

## Frontend — UI Model

Не затрагивается: агент отвечает в существующем чате, новых страниц, фич и компонентов нет.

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
Не применимо (нет фронтенда).

---

## Diagrams

Miro в этой сессии недоступен (нужна авторизация коннектора), поэтому диаграммы приведены текстом; ссылки на Miro добавить после авторизации.

### 1. Domain Entity Interaction
Miro link: `— (не создано, см. схему ниже)`

```
AnalyticsSql ──┐
               ├──▶ RunAnalyticsQueryUseCase ──▶ AnalyticsQueryResult
AnalyticsQueryLimits ┘        │                    columns, rows, rowCount, truncated
                              └── ошибки: SiteMonitorAccessDeniedError,
                                          AnalyticsQueryError(rejected | timeout | invalid)
```

### 2. External Modules Interaction
Miro link: `— (не создано, см. схему ниже)`

```
assistant (профиль «приложение»)
   │ fork, sync
   ▼
site-monitor: специалист site-monitor (claude-sonnet-5.5)
   │ site_monitor_query, 7 существующих инструментов
   ├──▶ auth: право site_monitor.read (SiteMonitorAccessPort, существующий)
   ├──▶ libpg-query (WASM, в процессе): разбор SQL
   └──▶ PostgreSQL: отдельный пул (2) → представления sm_* → таблицы site_monitor_*
        OpenRouter: модель специалиста (существующий createChatModel)
```

### 3. Layer Interaction — от Controller до Response
Miro link: `— (не создано, см. схему ниже)`

```
LLM вызывает site_monitor_query { sql }
  │ interface: Zod-схема; userId из AgentRunContext
  ▼
RunAnalyticsQueryUseCase.execute
  ├─ loadReadableActor ── нет права ──▶ { status: 'access_denied' }
  ├─ AnalyticsSql.of ──── длина ─────▶ { status: 'invalid_input', message }
  ├─ SqlQueryGuard.check ─ отказ ─────▶ { status: 'query_error', message: причина }
  └─ SiteMonitorAnalyticsQuery.run
        START TRANSACTION READ ONLY; SET LOCAL ...; DECLARE CURSOR; FETCH n+1; ROLLBACK
        ├─ 57014 таймаут / 42xxx / 22xxx ──▶ { status: 'query_error', message: текст сервера }
        └─ строки ──▶ AnalyticsQueryResult
  ▼
interface: ToolResponseBudget (agentResponseMaxChars) → JSON агенту
```

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — не применимо, фронтенда нет
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md

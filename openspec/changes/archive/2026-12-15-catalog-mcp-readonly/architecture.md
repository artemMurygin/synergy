# Architecture: catalog-mcp-readonly

## Scope
Только backend, модуль `price-policy-rag`: новый входной адаптер `interface/mcp/` (MCP-сервер поверх существующих инструментов агента каталога) и необязательная переменная окружения `CATALOG_MCP_TOKEN`. Домен, БД и клиенты не меняются.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | Новых сущностей нет: чтение идёт через существующие use case'ы каталога |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | — |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| — | — | — |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| SearchCatalogUseCase (existing) | application | поиск записей каталога — `application/use-cases/search-catalog.use-case.ts` |
| GetCatalogDetailsUseCase (existing) | application | подробности и разделы записи, включая цены — `application/use-cases/get-catalog-details.use-case.ts` |
| createCatalogTools (existing) / createCatalogToolHandlers (new) | interface (agent) | обработчики `search_catalog`, `get_details` (описание, JSON Schema, `run` с проверкой аргументов и текстами ответов); `createCatalogTools` оборачивает их в LangChain `tool()` — `interface/agent/catalog-tools.ts` |
| CatalogMcpTokenGuard (new) | interface (http) | доступ по `CATALOG_MCP_TOKEN`: не задан → 404, нет/чужой токен → 401 — `interface/mcp/catalog-mcp-token.guard.ts` |
| buildCatalogMcpServer (new) | interface (mcp) | MCP-сервер с обработчиками `tools/list` и `tools/call` поверх набора инструментов — `interface/mcp/catalog-mcp-server.ts` |
| CatalogMcpController (new) | interface (http) | `POST /mcp` → транспорт Streamable HTTP без сессий; `GET`/`DELETE` → 405 — `interface/mcp/catalog-mcp.controller.ts` |
| Env `CATALOG_MCP_TOKEN` (new) | shared config | необязательный секрет, ≥ 32 символов — `backend/src/shared/config/env.schema.ts`, `backend/.env.example` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| CatalogMcpTokenGuard.canActivate | `context: ExecutionContext` | `boolean` (или исключение 404/401) | сравнение Bearer-токена с секретом за постоянное время |
| buildCatalogMcpServer | `handlers: readonly CatalogToolHandler[]` (из `createCatalogToolHandlers`), `logger: PinoLogger` | MCP `Server` | `tools/list` — список; `tools/call` — `run` → один текстовый блок; неизвестное имя — ошибка протокола |
| CatalogMcpController.handlePost | `req: Request`, `res: Response` | `Promise<void>` | собирает инструменты (`userId: 'mcp'`), сервер и транспорт на запрос, `handleRequest(req, res, req.body)`, закрытие после ответа |
| CatalogMcpController.rejectMethod | `res: Response` | `void` | `GET`/`DELETE` → 405 с JSON-RPC ошибкой |

---

## Frontend — UI Model

Не затрагивается: страниц, фич и компонентов нет.

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | — |

---

## Diagrams

Схема потока запроса — в design.md (Context). Отдельные диаграммы не создавались: новых сущностей и связей между модулями нет, путь запроса — один контроллер.

### 1. Domain Entity Interaction
Miro link: `не создана`

### 2. External Modules Interaction
Miro link: `не создана`

### 3. Layer Interaction — от Controller до Response
Miro link: `не создана`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы (новых нет)
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои фронта — не затрагиваются
- [x] Диаграммы взаимодействия — схема в design.md
- [x] Пользователь подтвердил переход к tasks.md (2026-12-08: «напиши change и запускай реализацию»)

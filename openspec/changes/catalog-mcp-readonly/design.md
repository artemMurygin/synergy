## Context

Инструменты агента каталога собираются функцией `createCatalogTools(deps, ctx)` (`price-policy-rag/interface/agent/catalog-tools.ts`): у каждого есть `description`, JSON Schema аргументов (`toModelJsonSchema`), а `invoke(args)` сам проверяет аргументы Zod-схемой и возвращает строку для модели, в том числе текст ошибки аргументов или предметной ошибки и обрезку по бюджету символов. Зависимости — только `SearchCatalogUseCase` и `GetCatalogDetailsUseCase`, обе уже провайдеры `PricePolicyRagModule`.

Все маршруты закрыты глобальными `JwtAuthGuard`, `PasswordChangeGuard`, `RolesGuard`; `@Public()` снимает проверку JWT. Готовый образец статичного Bearer-токена — `site-monitor/interface/http/site-monitor-ingest.guard.ts` (`timingSafeEqual`). JSON-тело уже разобрано глобальным body parser. CORS пропускает запросы без `Origin`; `OriginGuard` стоит только на маршрутах `auth`.

Мотивация и границы — proposal.md; требования — specs/programs-catalog-mcp/spec.md.

```
Claude Code ── POST /mcp, Authorization: Bearer <CATALOG_MCP_TOKEN> ──┐
                                                                      ▼
  CatalogMcpController  (@Public, @UseGuards(CatalogMcpTokenGuard))
     │ guard: секрет не задан → 404; нет/чужой токен → 401
     ▼
  buildCatalogMcpServer(tools)  ← новый на каждый запрос
     │  tools/list → [{ name, description, inputSchema }] из createCatalogTools
     │  tools/call → tools[name].invoke(args) → { content: [{ type: 'text', text }] }
     ▼
  NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined })
     .handleRequest(req, res, req.body)
  GET / DELETE /mcp → 405
```

## Goals / Non-Goals

**Goals:**
- Полное совпадение того, что видит Claude, с тем, что видит модель агента каталога: одни и те же описания, схемы, проверка аргументов и тексты ответов.
- Точка замены авторизации — один guard: следующий change (личные токены или OAuth) не трогает MCP-сервер и инструменты.

**Non-Goals:**
- Сессии, серверный поток событий, уведомления, ресурсы и промпты MCP.
- Ограничение частоты запросов (доступ один, по секрету; при необходимости — следующим шагом).
- Изменение REST `catalog/tools` (незакоммиченная работа для стенда OpenUI).

## Decisions

### D1. Место кода — `price-policy-rag/interface/mcp/`
Контроллер, guard и сборка сервера — новый входной адаптер того же модуля, рядом с `interface/agent` и `interface/http`; нужные use case'ы уже провайдеры модуля. Альтернатива — отдельный модуль `mcp`: оправдан, когда инструменты нескольких модулей; сейчас модуль один, отдельный модуль даст только лишний экспорт use case'ов.

### D2. SDK v2: `@modelcontextprotocol/server` + `@modelcontextprotocol/node`
Актуальная линия SDK (server 2.4.x, node 2.1.x на момент дизайна), есть CJS-сборка (backend собирается в CJS, `module: nodenext`), своя зависимость `zod ^4.2` совпадает с backend. Режим без сессий — новые `McpServer` и `NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined })` на каждый запрос, `handleRequest(req, res, req.body)` с уже разобранным телом; после ответа сервер и транспорт закрываются (событие `close` ответа). Альтернатива — `@modelcontextprotocol/sdk` 1.x: рабочий, но документация и примеры ушли в v2. Перед реализацией исполнитель сверяет точные имена API по документации SDK (Context7 `/modelcontextprotocol/typescript-sdk`) — имена ниже ориентировочные.

### D3. Инструменты регистрируются низкоуровневыми обработчиками `tools/list` и `tools/call`
Схема каждого инструмента уже JSON Schema, а проверку аргументов и тексты ошибок делает `invoke`. Высокоуровневый `registerTool` требует Zod-схему и проверяет аргументы до вызова своими сообщениями — тексты ошибок разошлись бы с агентом (требование «Ответы инструментов»). Поэтому обработчики инструментов вынесены из `createCatalogTools` в `createCatalogToolHandlers(deps)` (`name`, `description`, `schema`, `run`): агент оборачивает их в LangChain `tool()`, MCP вызывает `run` напрямую. `tools/list` отдаёт `name`, `description`, `inputSchema`; `tools/call` вызывает `run(arguments ?? {})` и кладёт строку в один текстовый блок. Причина не звать `tool().invoke`: LangChain до `run` проверяет аргументы по JSON Schema и при неверном типе поля бросает `ToolInputParsingException` с безликим английским текстом, а агенту `ToolNode` отдаёт её со стеком. MCP вместо этого получает подробный русский текст `formatValidationError` — осознанное отличие от агента только для неверных аргументов. Неизвестное имя — ошибка протокола (`McpError`/`ProtocolError` с кодом invalid params, по API SDK). Исключение внутри `invoke` (сбой БД) — ошибка протокола и `error` в лог, без деталей наружу.

### D4. Guard статичного токена
`CatalogMcpTokenGuard` по образцу `SiteMonitorIngestGuard`: секрет из `CATALOG_MCP_TOKEN` (`ConfigService<Pick<Env,'CATALOG_MCP_TOKEN'>>`), не задан → `NotFoundException` (404: endpoint не раскрывается); нет `Bearer` или не совпал → `UnauthorizedException` (401). Сравнение — `timingSafeEqual` по SHA-256 обоих значений (одинаковая длина буферов без раннего выхода по длине). В `env.schema.ts` переменная необязательная, при наличии — не короче 32 символов (ошибка старта иначе). Альтернатива — общий guard с site-monitor с параметром: разные секреты и разное поведение «не задан», общий код в три строки не окупается.

### D5. Контроллер
`@Public()` на классе, `@UseGuards(CatalogMcpTokenGuard)`, `@ApiExcludeController()` (протокол не описывается Swagger). `POST /mcp` — `@Req()`/`@Res()` и передача в транспорт; `GET`/`DELETE` `/mcp` — 405 с JSON-RPC ошибкой `{"jsonrpc":"2.0","error":{"code":-32000,"message":"Method not allowed."},"id":null}`. Контекст инструментов — `AgentRunContext.create({ userId: 'mcp', threadId: randomUUID() })`: личности нет, `ctx` инструментам каталога не нужен для прав.

### D6. Логи
`info` на каждый `tools/call`: `toolName`, `durationMs`, `isError`. Аргументы и ответ не логируются (размер, правило logging.md). Токен не логируется; заголовок `authorization` уже в `redact`.

## Risks / Trade-offs

- [Один общий секрет: утечка даёт чтение каталога любому] → только чтение публичных по сути данных каталога; ротация — смена env и перезапуск; следующий change вводит личные токены.
- [Нет ограничения частоты: клиент может гонять поиск, а поиск тратит эмбеддинги OpenRouter] → доступ только по секрету; при росте — rate limit отдельным шагом.
- [API SDK v2 мог измениться относительно дизайна] → D2: сверка по документации перед кодом; поведение фиксируют e2e-тесты, а не имена API.
- [`PasswordChangeGuard`/`RolesGuard` на `@Public()`-маршруте] → e2e проверяет, что запрос с токеном проходит без JWT.

## Migration Plan

1. Деплой кода: без `CATALOG_MCP_TOKEN` endpoint выключен (404), поведение приложения не меняется.
2. Сгенерировать секрет (`openssl rand -hex 32`), задать `CATALOG_MCP_TOKEN` в секретах стенда (Helm), перезапустить.
3. Подключить в Claude Code: `claude mcp add --transport http catalog https://<стенд>/mcp --header "Authorization: Bearer <секрет>"`, проверить `/mcp`.
4. Откат: убрать переменную (endpoint снова 404) или откатить релиз. Миграций нет.

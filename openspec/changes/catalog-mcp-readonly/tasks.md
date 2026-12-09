## 1. price-policy-rag, доступ: `CATALOG_MCP_TOKEN` и guard
> track: backend
> depends: —
> specs: programs-catalog-mcp → «Доступ по статичному токену»; programs-catalog-mcp → «Выключение без токена»
> arch: Services/Env `CATALOG_MCP_TOKEN`; Services/CatalogMcpTokenGuard
> files: backend/src/shared/config/env.schema.ts; backend/src/shared/config/env.schema.spec.ts; backend/.env.example; backend/src/modules/price-policy-rag/interface/mcp/catalog-mcp-token.guard.ts; backend/src/modules/price-policy-rag/spec/interface/mcp/catalog-mcp-token.guard.spec.ts
> frames: —

- [x] 1.1 TDD: `CATALOG_MCP_TOKEN` в `env.schema.ts` — необязательная строка не короче 32 символов (как `SITE_MONITOR_INGEST_TOKEN`): отсутствие допустимо, короткое значение — ошибка валидации; пустая строка из `.env` считается отсутствием, если так уже устроены другие необязательные секреты схемы (сверить с соседними полями). Строка `CATALOG_MCP_TOKEN=` с комментарием в `.env.example`. Тесты: backend/src/shared/config/env.schema.spec.ts. Реализация: backend/src/shared/config/env.schema.ts. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `CatalogMcpTokenGuard` по образцу `site-monitor/interface/http/site-monitor-ingest.guard.ts`: секрет из `ConfigService<Pick<Env, 'CATALOG_MCP_TOKEN'>, true>`; не задан → `NotFoundException` для любого запроса; нет заголовка, не `Bearer`, чужой токен (в том числе JWT сотрудника) → `UnauthorizedException`; совпал → `true`. Сравнение `timingSafeEqual` по SHA-256 обоих значений. Токен не логируется. Тесты: backend/src/modules/price-policy-rag/spec/interface/mcp/catalog-mcp-token.guard.spec.ts. Реализация: backend/src/modules/price-policy-rag/interface/mcp/catalog-mcp-token.guard.ts. Готово, когда тесты green и typecheck проходит

## 2. price-policy-rag, MCP-сервер: зависимость, `buildCatalogMcpServer`, контроллер
> track: backend
> depends: 1
> specs: programs-catalog-mcp → «Транспорт без сессий»; programs-catalog-mcp → «Набор инструментов»; programs-catalog-mcp → «Ответы инструментов»
> arch: Services/buildCatalogMcpServer; Services/CatalogMcpController; Services/createCatalogTools; Services/SearchCatalogUseCase; Services/GetCatalogDetailsUseCase
> files: backend/package.json; backend/package-lock.json; backend/src/modules/price-policy-rag/interface/mcp/catalog-mcp-server.ts; backend/src/modules/price-policy-rag/interface/mcp/catalog-mcp.controller.ts; backend/src/modules/price-policy-rag/price-policy-rag.module.ts; backend/src/modules/price-policy-rag/spec/interface/mcp/**
> frames: —

- [x] 2.1 Зависимости `@modelcontextprotocol/server` (^2.4) и `@modelcontextprotocol/node` (^2.1) в backend (`npm install` в папке backend, она вне workspaces). Перед кодом сверить API v2 по Context7 `/modelcontextprotocol/typescript-sdk`: низкоуровневый сервер и регистрация обработчиков `tools/list` / `tools/call`, класс ошибки протокола, `NodeStreamableHTTPServerTransport` без сессий и `handleRequest(req, res, parsedBody)`; проверить, что импорт из CJS-сборки работает (`npm run typecheck`). Без тестов: установка зависимостей, проверяется typecheck и тестами 2.2–2.3
- [x] 2.2 TDD: `buildCatalogMcpServer(tools, logger)` (design D3): `tools/list` отдаёт ровно `search_catalog` и `get_details` с `description` и `inputSchema`, совпадающими с `createCatalogTools`; `tools/call` вызывает `invoke(arguments ?? {})` и возвращает один текстовый блок с той же строкой (не-строку — `JSON.stringify`), ошибка аргументов — текст объяснения в результате, не ошибка протокола; неизвестное имя (`update_price`) — ошибка протокола; исключение внутри `invoke` — ошибка протокола без деталей и `error` в лог; `info` на вызов с `toolName`, `durationMs`, `isError`. Тест через клиент SDK на in-memory транспорте (если есть в v2) или прямым вызовом обработчиков, инструменты — `createCatalogTools` с фейковыми use case'ами. Тесты: backend/src/modules/price-policy-rag/spec/interface/mcp/catalog-mcp-server.spec.ts. Реализация: backend/src/modules/price-policy-rag/interface/mcp/catalog-mcp-server.ts. Готово, когда тесты green и typecheck проходит
- [x] 2.3 TDD: `CatalogMcpController` (design D5): `@Public()`, `@UseGuards(CatalogMcpTokenGuard)`, `@ApiExcludeController()`; `POST /mcp` — на каждый запрос `createCatalogTools(deps, AgentRunContext.create({ userId: 'mcp', threadId: randomUUID() }))` с бюджетами из `PRICE_POLICY_RAG_CONFIG.base`, новый сервер и `NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined })`, `handleRequest(req, res, req.body)`, закрытие сервера и транспорта по `close` ответа; `GET` и `DELETE` `/mcp` → 405 с JSON-RPC ошибкой `-32000 "Method not allowed."`. Регистрация в `controllers` `PricePolicyRagModule`. Тесты (supertest на Nest-приложении модуля с фейковыми use case'ами и заданным секретом): `initialize` → 200 и `capabilities.tools`; `tools/list` отдельным запросом без заголовка сессии; `tools/call search_catalog`; `GET` → 405. Тесты: backend/src/modules/price-policy-rag/spec/interface/mcp/catalog-mcp.controller.spec.ts. Реализация: backend/src/modules/price-policy-rag/interface/mcp/catalog-mcp.controller.ts, price-policy-rag.module.ts. Готово, когда тесты green и typecheck проходит

## 3. Интеграционная проверка и документация
> track: integration
> depends: 2
> specs: programs-catalog-mcp → «Доступ по статичному токену»; programs-catalog-mcp → «Выключение без токена»; programs-catalog-mcp → «Транспорт без сессий»; programs-catalog-mcp → «Набор инструментов»; programs-catalog-mcp → «Ответы инструментов»
> arch: Services/CatalogMcpController; Services/CatalogMcpTokenGuard
> files: backend/src/modules/price-policy-rag/spec/e2e/catalog-mcp.e2e.spec.ts; backend/src/modules/price-policy-rag/README.md; backend/CLAUDE.md
> frames: —

- [x] 3.1 TDD: сквозной тест с глобальными guard'ами приложения (`JwtAuthGuard`, `PasswordChangeGuard`, `RolesGuard`, как в других e2e с заглушкой `AuthModule`) и фейковыми use case'ами поиска и деталей: без заголовка → 401; чужой токен и валидный JWT сотрудника вместо секрета → 401; секрет не задан → 404 даже с токеном; с секретом и без JWT: `initialize` → `tools/list` (два инструмента) → `tools/call get_details` с `fields: ["prices"]` → текст как у `createCatalogTools`; `tools/call` без `query` и фильтров → 200 и текст ошибки в результате; `DELETE` → 405. Тесты: backend/src/modules/price-policy-rag/spec/e2e/catalog-mcp.e2e.spec.ts. Готово, когда тесты green
- [x] 3.2 Документация, без тестов: раздел «MCP-доступ (только чтение)» в `backend/src/modules/price-policy-rag/README.md` (инструменты, `CATALOG_MCP_TOKEN` и как сгенерировать, команда `claude mcp add --transport http catalog https://<стенд>/mcp --header "Authorization: Bearer <секрет>"`, 404/401/405, ротация и откат) и пункт в разделе «Поиск и агент каталога» `backend/CLAUDE.md`. Готово, когда полный `npm test`, `npm run typecheck` и `npm run lint` в backend зелёные

## 4. Code review
> track: review
> depends: 1, 2, 3

- [x] 4.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 4.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

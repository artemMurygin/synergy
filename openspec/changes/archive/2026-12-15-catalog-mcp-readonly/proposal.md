## Why

Каталог программ и курсов с ценами доступен только агенту `catalog` внутри веб-чата и CC. Чтобы личный Claude (Claude Code) мог искать программы и смотреть их подробности и цены, нужен стандартный вход, который он понимает без доработок клиента: удалённый MCP-сервер. Первый шаг — только чтение и простой доступ по статичному токену; полноценная авторизация по пользователю — следующим change.

## What Changes

- Новый endpoint `POST /mcp` в backend: MCP-сервер (Streamable HTTP, без сессий) с двумя инструментами — `search_catalog` и `get_details`. Описания, схемы аргументов, проверка аргументов и ответы те же, что у агента `catalog` (`createCatalogTools`), чтобы Claude получал ровно то, что получает модель агента.
- Доступ по статичному Bearer-токену из новой переменной окружения `CATALOG_MCP_TOKEN`. Пока переменная не задана, endpoint выключен. JWT для `/mcp` не требуется.
- `GET` и `DELETE` `/mcp` отвечают 405: без сессий и серверного потока событий.
- Документация: как подключить сервер в Claude Code (`claude mcp add --transport http … --header "Authorization: Bearer …"`).
- Не входит: редактирование каталога, отдельный инструмент цен (цены отдаёт раздел `prices` в `get_details`), личные токены и OAuth, изменение незакоммиченного REST `catalog/tools` для стенда OpenUI.

## Capabilities

### New Capabilities
- `programs-catalog-mcp`: MCP-доступ к каталогу программ и курсов только на чтение — инструменты, доступ по статичному токену, выключение без токена, поведение транспорта.

### Modified Capabilities

## Impact

- Код: `backend/src/modules/price-policy-rag/interface/mcp/` (контроллер, guard токена, сборка MCP-сервера), регистрация в `PricePolicyRagModule`.
- Зависимости backend: `@modelcontextprotocol/server`, `@modelcontextprotocol/node` (v2, есть CJS-сборка, zod 4).
- Конфигурация: `CATALOG_MCP_TOKEN` в `env.schema.ts` и `.env.example`; на стендах — секрет в Helm.
- Ingress: путь `/mcp` должен быть доступен снаружи (обычно уже покрыт общим правилом приложения).
- Миграций БД, изменений портала и клиентов нет.

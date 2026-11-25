## 1. Стек

**Backend**

| Что | Технология |
|---|---|
| Среда выполнения | Node.js 26 (образ `node:26-alpine`) |
| Фреймворк | NestJS 12 (Express), TypeScript |
| База данных | PostgreSQL 17 + расширения `pg_search` (BM25, ParadeDB) и `vector` (pgvector); доступ через Slonik |
| Очереди и кэш | Redis 7, BullMQ; адаптер socket.io для WebSocket |
| Файлы | S3-совместимое хранилище (MinIO в стенде или внешний S3) |
| AI | LangChain / LangGraph, модели через OpenRouter (OpenAI-совместимый API) |
| Медиа | ffmpeg / ffprobe (нарезка аудио для транскрибации) |
| Документация API | OpenAPI: `/openapi.json`, интерактивная — `/docs` |
| Наблюдаемость | Логи pino (JSON в stdout, опционально Loki), метрики Prometheus `/metrics`, healthcheck `/health` |


## 2. Архитектура стенда

```
                 Интернет (HTTPS)
                        │
        ┌───────────────┴───────────────┐
        │  reverse proxy / балансировщик│  TLS, домен
        └───────────────┬───────────────┘
                        │ http://127.0.0.1:3000
   ┌────────────────────┼─────── docker network ─────────────────┐
   │              ┌─────┴─────┐                                  │
   │              │  backend  │──────► OpenRouter, Telegram, ... │
   │              └─┬───┬───┬─┘                                  │
   │       ┌────────┘   │   └────────┐                           │
   │  ┌────┴─────┐ ┌────┴───┐ ┌──────┴──┐   profile monitoring:  │
   │  │ postgres │ │ redis  │ │  minio  │   prometheus, loki,    │
   │  │(ParadeDB)│ │        │ │  (S3)   │   grafana              │
   │  └──────────┘ └────────┘ └─────────┘                        │
   └─────────────────────────────────────────────────────────────┘
```

- Снаружи доступен только backend, и только через reverse proxy: порт публикуется на `127.0.0.1`.
- PostgreSQL, Redis, MinIO наружу не публикуются. Консоль MinIO и Grafana — на `127.0.0.1` хоста (доступ по SSH-туннелю).
- Backend — один процесс: HTTP API, WebSocket и воркеры BullMQ. Миграции защищены advisory lock, поэтому несколько реплик допустимы.

## 4. Файлы развёртывания

| Файл | Назначение |
|---|---|
| `backend/Dockerfile` | Production-образ backend (multi-stage: сборка → runtime под пользователем `node`) |
| `backend/deploy/docker-compose.yml` | Стенд: backend, postgres, redis, minio; профиль `monitoring` |
| `backend/deploy/.env.example` | Шаблон переменных окружения |
| `backend/deploy/monitoring/prometheus.yml` | Конфигурация Prometheus |
| `backend/infra/grafana/` | Источники данных и дашборд Grafana |

## 5. Развёртывание

### 5.1. Подготовка

```bash
git clone <репозиторий> synergy && cd synergy/backend/deploy
cp .env.example .env
chmod 600 .env
```

Заполнить `.env`. Обязательные переменные:

| Переменная | Как получить |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `REDIS_PASSWORD` | `openssl rand -hex 24` |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | для MinIO — придумать (`openssl rand -hex 16` / `-hex 32`); для внешнего S3 — ключи от провайдера |
| `JWT_SECRET` | `openssl rand -hex 32` (≥ 32 символов) |
| `FILES_DOWNLOAD_TOKEN_SECRET` | `openssl rand -hex 32` |
| `AUTH_ALLOWED_ORIGINS` | публичный адрес портала, `chrome-extension://*`, домены сайтов-потребителей публичного API |
| `OPENROUTER_API_KEY` | ключ OpenRouter |
| `PORTAL_PUBLIC_URL` | публичный адрес портала |

Остальные — по комментариям в `.env.example`.


### 5.2. Сборка и запуск

```bash
docker compose build
docker compose up -d
docker compose ps            # все сервисы — healthy
docker compose logs -f backend
```

При старте backend:
1. применяет SQL-миграции из `backend/db/migrations` (таблица `schema_migrations`, каждая миграция один раз);
2. создаёт бакет S3, если его нет;
3. заливает снимок каталога программ (`db/seeds/catalog-snapshot.json.gz`), если таблицы каталога пусты.

Проверка:

```bash
curl -fsS http://127.0.0.1:3000/health     # {"status":"ok",...}
```

### 5.3. Reverse proxy и TLS

Backend слушает `127.0.0.1:${BACKEND_PORT}`. Внешний nginx (или балансировщик) должен:
- терминировать TLS;
- проксировать HTTP и WebSocket (`/socket.io/`: заголовки `Upgrade`, `Connection`);
- передавать `X-Forwarded-For` и `X-Forwarded-Proto` (от них зависят rate limit и флаг `Secure` у refresh-cookie);

Число прокси перед backend задаётся в `TRUST_PROXY`.

Пример для внешнего nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name api.example.com;
    ssl_certificate     /etc/ssl/example/fullchain.pem;
    ssl_certificate_key /etc/ssl/example/privkey.pem;

    client_max_body_size 1100m;
    proxy_request_buffering off;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        "upgrade";
        proxy_read_timeout 300s;   # стриминг ответов агентов
        proxy_buffering off;
    }
}
```

### 5.4. Первичная загрузка сотрудников

Один раз после первого старта: заводит отделы и учётные записи из `backend/db/seeds/employees.json`.

```bash
docker compose exec backend node scripts/seed-users.mjs --file db/seeds/employees.json
```

### 5.5. Мониторинг
```bash
# в .env: LOKI_URL=http://loki:3100, GRAFANA_ADMIN_PASSWORD=<пароль>
docker compose --profile monitoring up -d
```

Grafana — `http://127.0.0.1:3002` (с хоста или через SSH-туннель), дашборд и источники данных подключаются автоматически.


